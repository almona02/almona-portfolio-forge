/**
 * Pose-scoped drafting snapshot for Engineering Bay persist-before-navigate.
 * Prefer converted live geometry; overlay material-grid cell semantics when ids match.
 */

import type { WindowGrid, WindowUnit } from '@/types/fabricator';
import type { EgyptianTemplate, Geometry2D } from '../types/drafting';
import type { MaterialAwareRectangle } from '../types/materialAware';
import {
  convertDraftingToWindowGrid,
  DraftingGridConversionError,
} from './draftingToWindowGrid';

export interface DraftingSaveSnapshot {
  positionId: string;
  grid: WindowGrid;
  systemPackId: string | null;
  /** null clears the saved preset/template identity. */
  presetId: string | null;
  overallWidth: number;
  overallHeight: number;
}

export interface DraftingSnapshotSource {
  positionId: string;
  geometry: Geometry2D;
  template: EgyptianTemplate | null | undefined;
  activeTemplateId: string;
  systemPackId: string | null | undefined;
  materialWindowGrids: Record<string, WindowGrid>;
  materialAwareWindows: MaterialAwareRectangle[];
  fallbackProject?: Pick<WindowUnit, 'overallWidth' | 'overallHeight' | 'systemPackId' | 'presetId'> | null;
}

function overlayMaterialCellSemantics(converted: WindowGrid, material: WindowGrid): WindowGrid {
  if (!material.cells?.length) return converted;
  const byId = new Map(material.cells.map((cell) => [cell.id, cell]));
  return {
    ...converted,
    cells: converted.cells.map((cell) => {
      const authored = byId.get(cell.id);
      if (!authored) return cell;
      return {
        ...cell,
        type: authored.type ?? cell.type,
        openingDirection: authored.openingDirection ?? cell.openingDirection,
        colSpan: authored.colSpan ?? cell.colSpan,
        rowSpan: authored.rowSpan ?? cell.rowSpan,
      };
    }),
  };
}

function resolveOverallFromGeometry(
  geometry: Geometry2D,
  fallback?: DraftingSnapshotSource['fallbackProject'],
): { overallWidth: number; overallHeight: number } | null {
  if (geometry.rectangles.length > 0) {
    const minX = Math.min(...geometry.rectangles.map((r) => r.x));
    const maxX = Math.max(...geometry.rectangles.map((r) => r.x + r.width));
    const minY = Math.min(...geometry.rectangles.map((r) => r.y));
    const maxY = Math.max(...geometry.rectangles.map((r) => r.y + r.height));
    const overallWidth = maxX - minX;
    const overallHeight = maxY - minY;
    if (overallWidth > 0 && overallHeight > 0) {
      return { overallWidth, overallHeight };
    }
  }
  if (fallback?.overallWidth && fallback?.overallHeight) {
    return {
      overallWidth: fallback.overallWidth,
      overallHeight: fallback.overallHeight,
    };
  }
  return null;
}

/**
 * Build a persistable drafting snapshot. Returns null when geometry cannot
 * produce a valid grid (caller must fail closed — do not save Engineering Bay stale state).
 */
export function extractDraftingSaveSnapshot(
  source: DraftingSnapshotSource,
): DraftingSaveSnapshot | null {
  if (!source.positionId) return null;
  if (!source.geometry.rectangles.length) return null;

  const materialFrames = source.materialAwareWindows;
  const firstFrameId = materialFrames[0]?.id;
  const preferredGrid =
    typeof firstFrameId === 'string' && firstFrameId.length > 0
      ? source.materialWindowGrids[firstFrameId]
      : undefined;

  let grid: WindowGrid | null = null;
  if (source.template) {
    try {
      const converted = convertDraftingToWindowGrid(source.geometry, source.template);
      grid = preferredGrid?.cells?.length
        ? overlayMaterialCellSemantics(converted, preferredGrid)
        : converted;
    } catch (error) {
      if (!(error instanceof DraftingGridConversionError)) throw error;
      grid = preferredGrid?.cells?.length ? preferredGrid : null;
    }
  } else if (preferredGrid?.cells?.length) {
    grid = preferredGrid;
  }

  if (!grid?.cells?.length) return null;

  const overall = resolveOverallFromGeometry(source.geometry, source.fallbackProject);
  if (!overall) return null;

  // Prefer the live material-frame pack (Assign System Pack) over drafting
  // preference / pose fallback so per-frame pack changes survive persist.
  const framePack = materialFrames[0]?.systemPackId?.trim() || '';
  const preferencePack = source.systemPackId?.trim() || '';
  const systemPackId =
    framePack ||
    preferencePack ||
    source.fallbackProject?.systemPackId ||
    null;

  const templateId = source.activeTemplateId?.trim() || '';
  const presetId = templateId.length > 0 ? templateId : null;

  return {
    positionId: source.positionId,
    grid,
    systemPackId,
    presetId,
    overallWidth: overall.overallWidth,
    overallHeight: overall.overallHeight,
  };
}
