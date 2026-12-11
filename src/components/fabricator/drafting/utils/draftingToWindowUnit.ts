/**
 * draftingToWindowUnit - Convert drafting state to WindowUnit for 3D preview.
 *
 * Builds from the first material-aware window (defined frame) with optional grid and
 * per-cell glazing. When the saved (authoritative) position is supplied, its identity,
 * finish, system pack and saved component ledger are carried into the preview unit so
 * the 3D view can name exact parts. The preview unit is a *read model*: nothing here
 * writes back to the design, BOM or stock (AICS-001 Tier 0 drafting purity).
 */

import { SYSTEM_PACKS } from '@/data/systemPacks';
import { normalizeOpeningType } from '@/lib/fabricator/openingType';
import type {
  GlazingSpecFlat,
  HardwareItemMinimal,
  ManualMullion,
  SystemPack,
  WindowGrid,
  WindowUnit,
} from '@/types/fabricator';
import type {
  HardwarePlacement,
  MaterialAwareRectangle,
  StructuralElement,
} from '../types/materialAware';

export interface DraftingStateSnapshot {
  getGeometry: () => { rectangles: unknown[] };
  getMaterialAwareWindows: () => MaterialAwareRectangle[];
  getMaterialWindowGrids: () => Record<string, WindowGrid>;
  getMaterialWindowGlazing?: () => Record<string, Record<string, { type: 'single' | 'double' | 'triple'; color?: string; georgianBars?: boolean }>>;
  getHardware?: () => HardwarePlacement[];
  getStructuralElements?: () => StructuralElement[];
}

function mapDraftingHardware(placements: HardwarePlacement[]): HardwareItemMinimal[] {
  return placements.map((placement) => ({
    id: placement.id,
    type: placement.type,
    name: placement.specifications.model,
    supplierCode: placement.specifications.supplierCode,
    quantity: 1,
    position: `${Math.round(placement.position.x)},${Math.round(placement.position.y)}`,
    category: placement.type,
  }));
}

function mapStructuralToManualMullions(elements: StructuralElement[]): ManualMullion[] {
  return elements
    .filter((el) => el.type === 'mullion' || el.type === 'transom')
    .map((el) => ({
      id: el.id,
      type: el.type === 'transom' ? 'horizontal' as const : 'vertical' as const,
      level: 'frame' as const,
      position: el.position,
      widthMm: el.dimensions.width,
      splitType: 'absolute' as const,
    }));
}

/** Generic visual fallbacks when a pack does not declare a glazing max. */
const PREVIEW_GLAZING_FALLBACK_MM: Record<'single' | 'double' | 'triple', number> = {
  single: 6,
  double: 24,
  triple: 36,
};

/** Collect numeric max_glazing_thickness_mm values nested in pack specs. */
function collectMaxGlazingThicknessMm(value: unknown, out: number[], depth = 0): void {
  if (depth > 6 || value == null) return;
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    out.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectMaxGlazingThicknessMm(item, out, depth + 1);
    return;
  }
  if (typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (key === 'max_glazing_thickness_mm' || key === 'maxGlazingThicknessMm') {
      collectMaxGlazingThicknessMm(child, out, depth + 1);
    } else if (child && typeof child === 'object') {
      collectMaxGlazingThicknessMm(child, out, depth + 1);
    }
  }
}

/**
 * Preview-only IGU thickness (mm) from pack glassAllowances / profile limits.
 * Does not invent ledger glass SKUs — visual cross-section only.
 */
export function resolvePreviewGlazingThicknessMm(
  type: 'single' | 'double' | 'triple',
  systemPackId?: string | null,
  packs: SystemPack[] = SYSTEM_PACKS,
): number {
  const fallback = PREVIEW_GLAZING_FALLBACK_MM[type];
  if (!systemPackId) return fallback;

  const pack = packs.find((p) => p.meta?.id === systemPackId || p.id === systemPackId);
  if (!pack) return fallback;

  const candidates: number[] = [];
  collectMaxGlazingThicknessMm(pack.glassAllowances, candidates);
  collectMaxGlazingThicknessMm(pack.windowSystemSpec, candidates);
  for (const profile of pack.profiles ?? []) {
    if (typeof profile.specifications?.glazingMaxMm === 'number') {
      candidates.push(profile.specifications.glazingMaxMm);
    }
    for (const thickness of profile.compatibleGlassThicknesses ?? []) {
      if (typeof thickness === 'number' && thickness > 0) candidates.push(thickness);
    }
  }

  const packMax = candidates.reduce<number | undefined>(
    (best, value) => (best == null || value > best ? value : best),
    undefined,
  );
  if (packMax == null) return fallback;

  // Single leaf: thin pane within pack pocket; multi-pane: pack max (visual IGU depth).
  if (type === 'single') {
    return Math.max(4, Math.min(Math.round(packMax), fallback));
  }
  return Math.round(packMax);
}

function flattenPerCellGlazing(
  byCell: Record<string, { type?: 'single' | 'double' | 'triple'; color?: string; georgianBars?: boolean }> | undefined,
  systemPackId?: string | null,
): GlazingSpecFlat | Record<string, { type?: 'single' | 'double' | 'triple'; color?: string; georgianBars?: boolean }> {
  if (!byCell || Object.keys(byCell).length === 0) return {};
  const types = Object.values(byCell).map((cell) => cell.type ?? 'single');
  const hasTriple = types.includes('triple');
  const hasDouble = types.includes('double');
  const type = hasTriple ? 'triple' : hasDouble ? 'double' : 'single';
  const thickness = resolvePreviewGlazingThicknessMm(type, systemPackId);
  const tint = Object.values(byCell).find((cell) => cell.color)?.color;
  return {
    type,
    thickness,
    ...(tint ? { color: tint, tinted: true } : {}),
  };
}

/** Why the saved component ledger was or was not carried into the preview. */
export type PreviewLedgerBinding =
  | 'bound'            // saved components carried; grid + dimensions still match the saved revision
  | 'design_edited'    // drafting no longer matches the saved revision; ledger withheld
  | 'no_saved_ledger'  // saved position has no components (never generated / legacy)
  | 'no_authority';    // no saved position supplied (free drafting)

export interface PreviewWindowUnit extends WindowUnit {
  /** Preview-only provenance; never persisted. */
  previewLedgerBinding: PreviewLedgerBinding;
}

/**
 * Normalize grid so rows/cols match cell count and colWidths/rowHeights are valid proportions.
 * Prevents corrupted 3D when e.g. 2 sashes are added (grid must match cells).
 */
function normalizeGrid(grid: WindowGrid): WindowGrid {
  const rows = Math.max(1, grid.rows ?? 1);
  const cols = Math.max(1, grid.cols ?? 1);
  const cells = grid.cells?.filter(
    (c) => c.row >= 0 && c.row < rows && c.col >= 0 && c.col < cols
  ) ?? [];
  const colWidths =
    grid.colWidths?.length === cols
      ? grid.colWidths.map((v) => (typeof v === 'number' && v > 0 ? v : 1))
      : Array(cols).fill(1);
  const rowHeights =
    grid.rowHeights?.length === rows
      ? grid.rowHeights.map((v) => (typeof v === 'number' && v > 0 ? v : 1))
      : Array(rows).fill(1);
  return {
    rows,
    cols,
    cells,
    colWidths,
    rowHeights,
    manualMullions: grid.manualMullions,
  };
}

/** Structural signature used to decide whether saved components still describe this grid. */
export function gridLedgerSignature(grid: WindowGrid | undefined, width: number, height: number): string {
  if (!grid) return `none|${width}|${height}`;
  const cells = [...(grid.cells ?? [])]
    .map((cell) => `${cell.id}:${cell.row}:${cell.col}:${cell.rowSpan ?? 1}:${cell.colSpan ?? 1}:${cell.type}`)
    .sort();
  const weights = (values: number[] | undefined, count: number) =>
    values?.length === count ? values.map((v) => Number(v.toFixed(6))).join(',') : 'equal';
  return [
    grid.rows,
    grid.cols,
    weights(grid.colWidths, grid.cols),
    weights(grid.rowHeights, grid.rows),
    cells.join(';'),
    width,
    height,
  ].join('|');
}

function hasValidAuthority(unit: WindowUnit | null | undefined): unit is WindowUnit {
  return Boolean(
    unit &&
    Number.isFinite(unit.overallWidth) && unit.overallWidth > 0 &&
    Number.isFinite(unit.overallHeight) && unit.overallHeight > 0,
  );
}

/**
 * Prefer measuring/authority overall size for 3D scale; canvas frame size only for free drafting.
 * Prevents oversized canvas rects (e.g. 5280 mm) from driving preview proportions.
 */
export function resolvePreviewOverallSize(
  frame: { width?: number; height?: number } | null | undefined,
  authority: WindowUnit | null | undefined,
): { overallWidth: number; overallHeight: number; source: 'authority' | 'frame' | 'default' } {
  if (hasValidAuthority(authority)) {
    return {
      overallWidth: authority.overallWidth,
      overallHeight: authority.overallHeight,
      source: 'authority',
    };
  }
  const frameW = typeof frame?.width === 'number' && frame.width > 0 ? frame.width : null;
  const frameH = typeof frame?.height === 'number' && frame.height > 0 ? frame.height : null;
  if (frameW != null && frameH != null) {
    return { overallWidth: frameW, overallHeight: frameH, source: 'frame' };
  }
  return {
    overallWidth: frameW ?? 600,
    overallHeight: frameH ?? 1200,
    source: 'default',
  };
}

function bindAuthority(
  unit: WindowUnit,
  authoritative: WindowUnit | null | undefined,
  structuralMatch: boolean,
): PreviewWindowUnit {
  if (!authoritative) {
    return { ...unit, previewLedgerBinding: 'no_authority' };
  }
  const savedComponents = authoritative.components ?? [];
  const binding: PreviewLedgerBinding = savedComponents.length === 0
    ? 'no_saved_ledger'
    : structuralMatch ? 'bound' : 'design_edited';
  return {
    ...unit,
    // Identity and finish come from the saved position so the preview matches the
    // constitutional top bar; geometry stays whatever the drafting currently shows.
    id: authoritative.id ?? unit.id,
    projectId: authoritative.projectId,
    orderNumber: authoritative.orderNumber || unit.orderNumber,
    posNumber: authoritative.posNumber || unit.posNumber,
    revision: authoritative.revision,
    color: authoritative.color || unit.color,
    systemPackId: unit.systemPackId ?? authoritative.systemPackId,
    systemProfileSelections: authoritative.systemProfileSelections,
    // Prefer drafting placements when present; otherwise keep the saved ledger.
    hardware: (Array.isArray(unit.hardware) && unit.hardware.length > 0)
      ? unit.hardware
      : (Array.isArray(authoritative.hardware) ? authoritative.hardware : unit.hardware),
    glazing: Object.keys(unit.glazing ?? {}).length > 0 ? unit.glazing : (authoritative.glazing ?? {}),
    presetId: authoritative.presetId,
    components: binding === 'bound' ? savedComponents : [],
    previewLedgerBinding: binding,
  };
}

/**
 * Build a WindowUnit from the drafting state for Window3DGenerator.
 *
 * Priority:
 * 1. Defined material-aware frame in the drafting (operator drew/defined it).
 * 2. Saved authoritative position with a grid (hydrated pose that has not been
 *    re-defined as a frame yet) — this is the reload path for saved poses.
 * 3. null → caller falls back to the plain rectangle preview.
 */
export function draftingToWindowUnit(
  drafting: DraftingStateSnapshot,
  authoritative?: WindowUnit | null,
): PreviewWindowUnit | null {
  const materialAware = drafting.getMaterialAwareWindows?.() ?? [];
  const grids = drafting.getMaterialWindowGrids?.() ?? {};
  const glazingByFrame = drafting.getMaterialWindowGlazing?.() ?? {};
  const draftingHardware = mapDraftingHardware(drafting.getHardware?.() ?? []);
  const draftingMullions = mapStructuralToManualMullions(drafting.getStructuralElements?.() ?? []);
  const authority = hasValidAuthority(authoritative) ? authoritative : null;
  const now = new Date();

  if (materialAware.length === 0) {
    if (!authority) return null;
    // Authoritative hydration keeps the saved grid under the position id.
    const rawGrid = grids[authority.id] ?? authority.grid;
    if (!rawGrid?.cells?.length) return null;
    const grid = normalizeGrid({
      ...rawGrid,
      manualMullions: [
        ...(rawGrid.manualMullions ?? []),
        ...draftingMullions,
      ],
    });
    const { overallWidth, overallHeight } = resolvePreviewOverallSize(null, authority);
    const structuralMatch =
      gridLedgerSignature(grid, overallWidth, overallHeight) ===
      gridLedgerSignature(authority.grid ? normalizeGrid(authority.grid) : undefined, authority.overallWidth, authority.overallHeight);
    const unit: WindowUnit = {
      id: authority.id,
      orderNumber: authority.orderNumber || '1',
      posNumber: authority.posNumber || '1',
      type: normalizeOpeningType(authority.type, grid),
      components: [],
      overallWidth,
      overallHeight,
      color: authority.color || '#ffffff',
      glazing: authority.glazing ?? {},
      hardware: draftingHardware.length > 0 ? draftingHardware : [],
      status: 'design',
      optimization: null,
      createdAt: now,
      updatedAt: now,
      systemPackId: authority.systemPackId,
      grid,
    };
    return bindAuthority(unit, authority, structuralMatch);
  }

  const frame = materialAware[0];
  const rawGrid = frame.id ? grids[frame.id] : undefined;
  const glazingByCell = frame.id ? glazingByFrame[frame.id] : undefined;
  const flatGlazing = flattenPerCellGlazing(glazingByCell, frame.systemPackId ?? authority?.systemPackId);

  const { overallWidth, overallHeight } = resolvePreviewOverallSize(frame, authority);
  const baseGrid =
    rawGrid && rawGrid.cells?.length > 0 ? normalizeGrid(rawGrid) : rawGrid;
  const grid = baseGrid
    ? {
        ...baseGrid,
        manualMullions: [
          ...(baseGrid.manualMullions ?? []),
          ...draftingMullions,
        ],
      }
    : baseGrid;

  const inferredType = normalizeOpeningType(
    (frame as { openingType?: string; windowType?: string }).openingType
      ?? (frame as { windowType?: string }).windowType
      ?? authority?.type
      ?? frame.systemPackId,
    grid,
  );
  const unit: WindowUnit = {
    id: frame.id ?? `draft-${now.getTime()}`,
    orderNumber: frame.id ?? '1',
    posNumber: '1',
    type: inferredType,
    components: [],
    overallWidth,
    overallHeight,
    color: '#ffffff',
    glazing: Object.keys(flatGlazing).length > 0 ? flatGlazing : (glazingByCell ?? {}),
    hardware: draftingHardware,
    status: 'design',
    optimization: null,
    createdAt: now,
    updatedAt: now,
    systemPackId: frame.systemPackId,
    grid,
  };
  const structuralMatch = Boolean(
    authority &&
    gridLedgerSignature(grid, overallWidth, overallHeight) ===
      gridLedgerSignature(authority.grid ? normalizeGrid(authority.grid) : undefined, authority.overallWidth, authority.overallHeight) &&
    (!frame.systemPackId || !authority.systemPackId || frame.systemPackId === authority.systemPackId),
  );
  return bindAuthority(unit, authority, structuralMatch);
}
