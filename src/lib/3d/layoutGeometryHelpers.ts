/**
 * Layout-aware helpers for Fabricator Pro 3D preview.
 * Keeps sash/track/door topology accurate across sliding 1–4, casement,
 * tilt-turn, and balcony door patterns without inventing manufacturing data.
 */

import { isGlazingSpecFlat, type GridCell, type WindowGrid, type WindowUnit } from '@/types/fabricator';
import { normalizeOpeningType } from '@/lib/fabricator/openingType';

/** Minimal pattern shape needed to fill missing authored grid fields. */
export interface PresetGridPattern {
  id?: string;
  gridSpec: {
    rows: number;
    cols: number;
    cells: Array<{
      row: number;
      col: number;
      type: GridCell['type'];
      openingDirection?: GridCell['openingDirection'];
      colSpan?: number;
      rowSpan?: number;
    }>;
    colWidths?: number[];
    rowHeights?: number[];
  };
}

export interface GlazingStack {
  totalThicknessM: number;
  paneCount: number;
  paneThicknessM: number;
  cavityThicknessM: number;
  paneOffsetsM: number[];
}

export type AutoDivideKind = 'mullion' | 'interlock' | 'transom';

export interface AutoDivideSegment {
  kind: AutoDivideKind;
  /** Axis position (x for vertical, y for horizontal) in meters. */
  axis: number;
  /** Segment centre along the orthogonal axis. */
  center: number;
  /** Segment length along the orthogonal axis. */
  length: number;
  /** Stable index for partRef (column/row boundary index, 0-based). */
  index: number;
  /** Sub-index when a boundary is split by spans. */
  subIndex: number;
}

/** Domain sizes are mm; Three.js preview space is meters. */
export function mmToM(mm: number): number {
  return mm / 1000;
}

export interface CellBounds {
  width: number;
  height: number;
  centerX: number;
  centerY: number;
  /** Left edge in window plane (meters). */
  left: number;
  /** Top edge in window plane (meters). */
  top: number;
}

/** True when the unit is a door (balcony / french / sliding door). */
export function isDoorUnit(windowUnit: WindowUnit, presetType?: string | null): boolean {
  const type = (windowUnit.type ?? '').toLowerCase();
  const preset = (windowUnit.presetId ?? '').toLowerCase();
  const packHint = (presetType ?? '').toLowerCase();
  return (
    packHint === 'door' ||
    type.includes('door') ||
    preset.includes('door') ||
    preset.includes('french') ||
    preset.includes('balcony')
  );
}

/** Glass thickness in meters from saved glazing, default 6 mm. */
export function resolveGlassThicknessM(windowUnit: WindowUnit): number {
  const glazing = windowUnit.glazing;
  if (isGlazingSpecFlat(glazing) && typeof glazing.thickness === 'number' && glazing.thickness > 0) {
    return glazing.thickness / 1000;
  }
  if (glazing && typeof glazing === 'object' && 'thicknessMm' in glazing) {
    const mm = (glazing as { thicknessMm?: number }).thicknessMm;
    if (typeof mm === 'number' && mm > 0) return mm / 1000;
  }
  return 0.006;
}

/** Pane count for visual IGU stacking (1–3). */
export function resolvePaneCount(windowUnit: WindowUnit): number {
  const glazing = windowUnit.glazing;
  if (isGlazingSpecFlat(glazing) && typeof glazing.type === 'string') {
    const t = glazing.type.toLowerCase();
    if (t.includes('triple')) return 3;
    if (t.includes('double') || t.includes('igu') || t.includes('insulat')) return 2;
  }
  return 1;
}

/**
 * Operable sliding leaf: explicit cell type, or sash cell on a sliding unit
 * (saved CALUMINIUM poses often store sliding leaves as type "sash").
 */
export function isSlidingLeaf(cell: GridCell, windowUnit: WindowUnit): boolean {
  if (cell.type === 'empty' || cell.type === 'fixed' || cell.type === 'panel') return false;
  if (cell.type === 'sliding') return true;
  if (cell.type === 'sash') {
    return normalizeOpeningType(windowUnit.type, windowUnit.grid) === 'sliding';
  }
  return false;
}

export function isOperableLeaf(cell: GridCell): boolean {
  return cell.type === 'sash' || cell.type === 'sliding';
}

/**
 * Physical cell bounds honoring rowSpan / colSpan.
 */
/** Proportional column/row sizes in meters from overall mm and grid weights. */
export function resolveGridAxisSizesM(
  overallMm: number,
  count: number,
  weights?: number[] | null,
): number[] {
  const overallM = mmToM(overallMm);
  if (count <= 0 || !(overallM > 0)) return [];
  const raw =
    weights?.length === count && weights.every((w) => typeof w === 'number' && w > 0)
      ? weights
      : Array.from({ length: count }, () => 1);
  const sum = raw.reduce((acc, w) => acc + w, 0) || count;
  return raw.map((w) => (w / sum) * overallM);
}

export function resolveCellBounds(
  cell: GridCell,
  colStarts: number[],
  rowStarts: number[],
  colSizes: number[],
  rowSizes: number[],
): CellBounds | null {
  const colSpan = Math.max(1, cell.colSpan ?? 1);
  const rowSpan = Math.max(1, cell.rowSpan ?? 1);
  if (cell.col < 0 || cell.row < 0) return null;
  if (cell.col + colSpan > colSizes.length || cell.row + rowSpan > rowSizes.length) return null;

  let width = 0;
  for (let c = cell.col; c < cell.col + colSpan; c++) {
    const w = colSizes[c];
    if (!(w > 0) || !Number.isFinite(w)) return null;
    width += w;
  }
  let height = 0;
  for (let r = cell.row; r < cell.row + rowSpan; r++) {
    const h = rowSizes[r];
    if (!(h > 0) || !Number.isFinite(h)) return null;
    height += h;
  }

  const left = colStarts[cell.col];
  const top = rowStarts[cell.row];
  if (!Number.isFinite(left) || !Number.isFinite(top)) return null;

  return {
    width,
    height,
    left,
    top,
    centerX: left + width / 2,
    centerY: top - height / 2,
  };
}

/**
 * Assign Z-track indices for sliding leaves by layout topology:
 * - 1 leaf → track 0
 * - 2 leaves → opposing tracks 0 / 1
 * - 3 with fixed centre → left 0, right 1
 * - 4 leaves → meeting-pair 0,1,1,0 (outers outer rail, inners inner rail)
 * Falls back to sequential assignment for other counts.
 */
export function assignSlidingTrackIndices(
  cells: GridCell[],
  windowUnit: WindowUnit,
  usableTrackCount: number,
): Map<string, number> {
  const usable = Math.max(1, usableTrackCount);
  const sliding = cells
    .filter((cell) => isSlidingLeaf(cell, windowUnit))
    .slice()
    .sort((a, b) => (a.row - b.row) || (a.col - b.col));

  const map = new Map<string, number>();
  if (sliding.length === 0) return map;

  if (sliding.length === 1) {
    map.set(sliding[0].id, 0);
    return map;
  }

  if (sliding.length === 2) {
    map.set(sliding[0].id, 0);
    map.set(sliding[1].id, Math.min(1, usable - 1));
    return map;
  }

  if (sliding.length === 4 && usable >= 2) {
    // Classic 4-panel: outer leaves on rail 0, inner meeting pair on rail 1.
    const order = [0, 1, 1, 0];
    sliding.forEach((cell, i) => map.set(cell.id, order[i] ?? (i % usable)));
    return map;
  }

  // 3+ mixed or odd counts: alternate, but prefer opposing rails for left/right extremes.
  sliding.forEach((cell, i) => {
    if (i === 0) map.set(cell.id, 0);
    else if (i === sliding.length - 1) map.set(cell.id, Math.min(1, usable - 1));
    else map.set(cell.id, Math.min(i % usable, usable - 1));
  });
  return map;
}

/** Whether adjacent sliding leaves should meet with an interlock (no structural mullion). */
export function slidingLayoutUsesInterlocks(windowUnit: WindowUnit, grid: WindowGrid): boolean {
  const opening = normalizeOpeningType(windowUnit.type, grid);
  if (opening !== 'sliding') return false;
  const slidingCount = grid.cells.filter((c) => isSlidingLeaf(c, windowUnit)).length;
  return slidingCount >= 2;
}

/**
 * Clear opening travel for a sliding leaf (meters) — ~85% of clear leaf width.
 */
export function slidingTravelDistanceM(cellWidthM: number): number {
  return Math.max(0.15, cellWidthM * 0.85);
}

function isPositiveWeightAxis(weights: number[] | undefined | null, length: number): weights is number[] {
  return Boolean(
    weights &&
      weights.length === length &&
      weights.every((w) => typeof w === 'number' && Number.isFinite(w) && w > 0),
  );
}

function spansCompatible(
  cell: Pick<GridCell, 'colSpan' | 'rowSpan'>,
  patternCell: { colSpan?: number; rowSpan?: number },
): boolean {
  return (
    Math.max(1, cell.colSpan ?? 1) === Math.max(1, patternCell.colSpan ?? 1) &&
    Math.max(1, cell.rowSpan ?? 1) === Math.max(1, patternCell.rowSpan ?? 1)
  );
}

/**
 * Authored-first merge: keep saved proportions/types/directions; fill only missing
 * fields from the retained preset. Never invent overrides for explicit authored values.
 */
export function mergeGridWithPresetDefaults(
  grid: WindowGrid | null | undefined,
  pattern: PresetGridPattern,
): WindowGrid {
  const spec = pattern.gridSpec;
  if (!grid?.cells?.length) {
    return {
      rows: spec.rows,
      cols: spec.cols,
      cells: spec.cells.map((cell) => ({
        id: `${cell.row}-${cell.col}`,
        row: cell.row,
        col: cell.col,
        type: cell.type,
        openingDirection: cell.openingDirection,
        colSpan: cell.colSpan,
        rowSpan: cell.rowSpan,
      })),
      colWidths: spec.colWidths,
      rowHeights: spec.rowHeights,
    };
  }

  const colWidths = isPositiveWeightAxis(grid.colWidths, grid.cols)
    ? grid.colWidths
    : isPositiveWeightAxis(spec.colWidths, grid.cols)
      ? spec.colWidths
      : grid.colWidths;
  const rowHeights = isPositiveWeightAxis(grid.rowHeights, grid.rows)
    ? grid.rowHeights
    : isPositiveWeightAxis(spec.rowHeights, grid.rows)
      ? spec.rowHeights
      : grid.rowHeights;

  const cells = grid.cells.map((cell) => {
    const patternCell = spec.cells.find(
      (candidate) =>
        candidate.row === cell.row &&
        candidate.col === cell.col &&
        spansCompatible(cell, candidate),
    );
    if (!patternCell) return cell;

    const nextType = cell.type ?? patternCell.type;
    const nextDirection =
      cell.openingDirection ??
      (nextType === 'fixed' || nextType === 'panel' || nextType === 'empty'
        ? undefined
        : patternCell.openingDirection);

    if (nextType === cell.type && nextDirection === cell.openingDirection) return cell;
    return {
      ...cell,
      type: nextType,
      openingDirection: nextDirection,
    };
  });

  return {
    ...grid,
    colWidths,
    rowHeights,
    cells,
  };
}

type ExplicitGlazingPanes = {
  paneThicknessMm?: number;
  cavityThicknessMm?: number;
  paneCount?: number;
};

function readExplicitGlazingPanes(glazing: unknown): ExplicitGlazingPanes | null {
  if (!glazing || typeof glazing !== 'object') return null;
  const g = glazing as Record<string, unknown>;
  const paneThicknessMm =
    typeof g.paneThicknessMm === 'number' && g.paneThicknessMm > 0
      ? g.paneThicknessMm
      : typeof g.paneThickness === 'number' && g.paneThickness > 0
        ? g.paneThickness
        : undefined;
  const cavityThicknessMm =
    typeof g.cavityThicknessMm === 'number' && g.cavityThicknessMm > 0
      ? g.cavityThicknessMm
      : typeof g.cavityMm === 'number' && g.cavityMm > 0
        ? g.cavityMm
        : typeof g.spacerThicknessMm === 'number' && g.spacerThicknessMm > 0
          ? g.spacerThicknessMm
          : undefined;
  const paneCount =
    typeof g.paneCount === 'number' && g.paneCount >= 1 && g.paneCount <= 3
      ? Math.floor(g.paneCount)
      : undefined;
  if (paneThicknessMm == null && cavityThicknessMm == null && paneCount == null) return null;
  return { paneThicknessMm, cavityThicknessMm, paneCount };
}

function defaultPaneAndCavityMm(paneCount: number, totalMm: number): { paneMm: number; cavityMm: number } {
  if (paneCount <= 1) {
    return { paneMm: totalMm, cavityMm: 0 };
  }
  // Preview defaults aligned with common Egyptian IGU copy (4+16+4 / 4+12+4+12+4).
  const preferredPane = 4;
  const cavities = paneCount - 1;
  const preferredCavity = paneCount === 3 ? 12 : 16;
  const preferredTotal = paneCount * preferredPane + cavities * preferredCavity;
  if (Math.abs(totalMm - preferredTotal) < 0.5) {
    return { paneMm: preferredPane, cavityMm: preferredCavity };
  }
  // Fit positive panes + cavities into the specified total IGU thickness.
  const minPane = 2;
  const minCavity = 2;
  const minTotal = paneCount * minPane + cavities * minCavity;
  if (totalMm <= minTotal) {
    const paneMm = Math.max(0.5, totalMm / (paneCount + cavities));
    return { paneMm, cavityMm: paneMm };
  }
  let paneMm = preferredPane;
  let cavityMm = (totalMm - paneCount * paneMm) / cavities;
  if (cavityMm < minCavity) {
    cavityMm = minCavity;
    paneMm = (totalMm - cavities * cavityMm) / paneCount;
  }
  if (paneMm < minPane) {
    paneMm = minPane;
    cavityMm = (totalMm - paneCount * paneMm) / cavities;
  }
  return { paneMm: Math.max(0.5, paneMm), cavityMm: Math.max(0.5, cavityMm) };
}

/**
 * Decompose total IGU thickness into individual panes + cavities for preview.
 * Preserves explicit pane/cavity fields when present; otherwise uses type-aware defaults.
 */
export function resolveGlazingStack(windowUnit: WindowUnit): GlazingStack {
  const totalThicknessM = resolveGlassThicknessM(windowUnit);
  const totalMm = totalThicknessM * 1000;
  const typeCount = resolvePaneCount(windowUnit);
  const explicit = readExplicitGlazingPanes(windowUnit.glazing);

  const paneCount = Math.min(3, Math.max(1, explicit?.paneCount ?? typeCount));
  let paneMm: number;
  let cavityMm: number;

  if (explicit?.paneThicknessMm != null && paneCount === 1) {
    paneMm = explicit.paneThicknessMm;
    cavityMm = 0;
  } else if (explicit?.paneThicknessMm != null && explicit?.cavityThicknessMm != null) {
    paneMm = explicit.paneThicknessMm;
    cavityMm = paneCount > 1 ? explicit.cavityThicknessMm : 0;
  } else if (explicit?.paneThicknessMm != null && paneCount > 1) {
    paneMm = explicit.paneThicknessMm;
    cavityMm = Math.max(0.5, (totalMm - paneCount * paneMm) / (paneCount - 1));
  } else if (explicit?.cavityThicknessMm != null && paneCount > 1) {
    cavityMm = explicit.cavityThicknessMm;
    paneMm = Math.max(0.5, (totalMm - (paneCount - 1) * cavityMm) / paneCount);
  } else {
    const defaults = defaultPaneAndCavityMm(paneCount, totalMm);
    paneMm = defaults.paneMm;
    cavityMm = defaults.cavityMm;
  }

  const paneThicknessM = paneMm / 1000;
  const cavityThicknessM = paneCount > 1 ? cavityMm / 1000 : 0;
  const resolvedTotal =
    paneCount * paneThicknessM + (paneCount - 1) * cavityThicknessM;
  const pitch = paneThicknessM + cavityThicknessM;
  const paneOffsetsM =
    paneCount <= 1
      ? [0]
      : Array.from({ length: paneCount }, (_, index) => (index - (paneCount - 1) / 2) * pitch);

  return {
    totalThicknessM: resolvedTotal > 0 ? resolvedTotal : totalThicknessM,
    paneCount,
    paneThicknessM,
    cavityThicknessM,
    paneOffsetsM,
  };
}

function cellCoversColBoundary(cell: GridCell, boundaryCol: number): boolean {
  const span = Math.max(1, cell.colSpan ?? 1);
  return cell.col < boundaryCol && cell.col + span > boundaryCol;
}

function cellCoversRowBoundary(cell: GridCell, boundaryRow: number): boolean {
  const span = Math.max(1, cell.rowSpan ?? 1);
  return cell.row < boundaryRow && cell.row + span > boundaryRow;
}

function findCellAt(cells: GridCell[], row: number, col: number): GridCell | undefined {
  return cells.find((cell) => {
    const colSpan = Math.max(1, cell.colSpan ?? 1);
    const rowSpan = Math.max(1, cell.rowSpan ?? 1);
    return (
      row >= cell.row &&
      row < cell.row + rowSpan &&
      col >= cell.col &&
      col < cell.col + colSpan
    );
  });
}

/**
 * Junction-aware automatic vertical dividers: interlock only where two sliding
 * leaves meet; structural mullion otherwise. Segments skip colSpan crossings
 * and are limited to the rows they serve.
 */
export function buildAutoVerticalDivideSegments(
  windowUnit: WindowUnit,
  grid: WindowGrid,
  colStarts: number[],
  rowStarts: number[],
  rowSizes: number[],
  options?: { usesInterlocks?: boolean },
): AutoDivideSegment[] {
  const usesInterlocks = options?.usesInterlocks ?? slidingLayoutUsesInterlocks(windowUnit, grid);
  const segments: AutoDivideSegment[] = [];
  const { cols, rows, cells } = grid;
  if (cols < 2 || colStarts.length < cols || rowStarts.length < rows) return segments;

  for (let c = 1; c < cols; c++) {
    const x = colStarts[c];
    if (x === undefined || !Number.isFinite(x)) continue;
    let runKind: 'mullion' | 'interlock' | null = null;
    let runStartRow = 0;
    let subIndex = 0;

    const flush = (endRowExclusive: number) => {
      if (runKind == null || endRowExclusive <= runStartRow) return;
      let length = 0;
      for (let r = runStartRow; r < endRowExclusive; r++) {
        const h = rowSizes[r];
        if (!(h > 0)) return;
        length += h;
      }
      const top = rowStarts[runStartRow];
      if (top === undefined || !Number.isFinite(top)) return;
      segments.push({
        kind: runKind,
        axis: x,
        center: top - length / 2,
        length,
        index: c - 1,
        subIndex: subIndex++,
      });
    };

    for (let r = 0; r < rows; r++) {
      const blocked = cells.some((cell) => {
        if (!cellCoversColBoundary(cell, c)) return false;
        const rowSpan = Math.max(1, cell.rowSpan ?? 1);
        return r >= cell.row && r < cell.row + rowSpan;
      });

      if (blocked) {
        flush(r);
        runKind = null;
        continue;
      }

      const leftCell = findCellAt(cells, r, c - 1);
      const rightCell = findCellAt(cells, r, c);
      const meetingSliding =
        usesInterlocks &&
        Boolean(leftCell && rightCell && isSlidingLeaf(leftCell, windowUnit) && isSlidingLeaf(rightCell, windowUnit));
      const kind: 'mullion' | 'interlock' = meetingSliding ? 'interlock' : 'mullion';

      if (runKind == null) {
        runKind = kind;
        runStartRow = r;
      } else if (runKind !== kind) {
        flush(r);
        runKind = kind;
        runStartRow = r;
      }
    }
    flush(rows);
  }

  return segments;
}

/**
 * Automatic horizontal dividers that skip rowSpan crossings and segment around them.
 */
export function buildAutoTransomSegments(
  grid: WindowGrid,
  colStarts: number[],
  rowStarts: number[],
  colSizes: number[],
): AutoDivideSegment[] {
  const segments: AutoDivideSegment[] = [];
  const { cols, rows, cells } = grid;
  if (rows < 2 || rowStarts.length < rows || colStarts.length < cols) return segments;

  for (let r = 1; r < rows; r++) {
    const y = rowStarts[r];
    if (y === undefined || !Number.isFinite(y)) continue;
    let runStartCol = -1;
    let subIndex = 0;

    const flush = (endColExclusive: number) => {
      if (runStartCol < 0 || endColExclusive <= runStartCol) return;
      let length = 0;
      for (let c = runStartCol; c < endColExclusive; c++) {
        const w = colSizes[c];
        if (!(w > 0)) return;
        length += w;
      }
      const left = colStarts[runStartCol];
      if (left === undefined || !Number.isFinite(left)) return;
      segments.push({
        kind: 'transom',
        axis: y,
        center: left + length / 2,
        length,
        index: r - 1,
        subIndex: subIndex++,
      });
      runStartCol = -1;
    };

    for (let c = 0; c < cols; c++) {
      const blocked = cells.some((cell) => {
        if (!cellCoversRowBoundary(cell, r)) return false;
        const colSpan = Math.max(1, cell.colSpan ?? 1);
        return c >= cell.col && c < cell.col + colSpan;
      });

      if (blocked) {
        flush(c);
        continue;
      }
      if (runStartCol < 0) runStartCol = c;
    }
    flush(cols);
  }

  return segments;
}
