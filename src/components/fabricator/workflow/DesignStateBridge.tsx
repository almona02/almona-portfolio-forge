/**
 * DesignStateBridge - Bidirectional State Synchronization
 *
 * Bridges state between SmartDraw (WindowGrid) and Drafting (Geometry2D).
 * G1: ordinary unmerged rectangular grids only, via distributeSpanByWeights
 * (assign-last endpoints). Merged topology → unsupported (null), not corrupt.
 */

import { useFabricatorWorkspace } from '@/context/FabricatorWorkspaceContext';
import {
  distributeSpanByWeights,
  DistributeSpanByWeightsError,
} from '@/lib/fabricator/geometry/distributeSpanByWeights';
import { GridCell, WindowGrid } from '@/types/fabricator';
import { useEffect, useRef } from 'react';
import type { Geometry2D, Rectangle } from '../drafting/types/drafting';
import type { DesignMode } from '../panels/DesignModeSelector';

interface DesignStateBridgeProps {
  /** Current design mode */
  mode: DesignMode;
  /** SmartDraw grid state */
  smartDrawGrid?: WindowGrid | null;
  /** Drafting geometry state */
  draftingGeometry?: Geometry2D | null;
  /** Callback when SmartDraw grid changes */
  onSmartDrawGridChange?: (grid: WindowGrid) => void;
  /** Callback when Drafting geometry changes */
  onDraftingGeometryChange?: (geometry: Geometry2D) => void;
  /** Debounce delay in ms (default: 500) */
  debounceMs?: number;
}

/** Float-noise comparison only — not a manufacturing tolerance. */
const BOUNDARY_EPS_FACTOR = 1;

function boundaryEps(span: number): number {
  return Number.EPSILON * Math.max(1, Math.abs(span)) * BOUNDARY_EPS_FACTOR;
}

function nearlyEqual(a: number, b: number, span: number): boolean {
  return Math.abs(a - b) <= boundaryEps(span);
}

function isMergedCell(cell: GridCell): boolean {
  const rowSpan = cell.rowSpan ?? 1;
  const colSpan = cell.colSpan ?? 1;
  return rowSpan !== 1 || colSpan !== 1;
}

function validateOrdinaryUnmergedGrid(grid: WindowGrid): boolean {
  const { rows, cols, cells } = grid;
  if (!Number.isSafeInteger(rows) || rows <= 0) return false;
  if (!Number.isSafeInteger(cols) || cols <= 0) return false;
  if (!cells || cells.length !== rows * cols) return false;

  const seen = new Set<string>();
  for (const cell of cells) {
    if (isMergedCell(cell)) return false;
    if (!Number.isSafeInteger(cell.row) || !Number.isSafeInteger(cell.col)) return false;
    if (cell.row < 0 || cell.row >= rows || cell.col < 0 || cell.col >= cols) return false;
    const key = `${cell.row}:${cell.col}`;
    if (seen.has(key)) return false;
    seen.add(key);
  }
  return seen.size === rows * cols;
}

function mapGridTypeToRectangleType(
  type: GridCell['type']
): NonNullable<Rectangle['type']> {
  return type === 'empty' ? 'fixed' : type;
}

function mapRectangleTypeToGridType(
  type: Rectangle['type'] | undefined
): GridCell['type'] {
  if (!type) return 'fixed';
  if (type === 'fixed' || type === 'sash' || type === 'panel' || type === 'sliding') {
    return type;
  }
  // Rectangle type union has no 'empty'; specialized sash kinds → sash
  if (type === 'casement' || type === 'tilt-turn' || type === 'pivot') {
    return 'sash';
  }
  return 'fixed';
}

/**
 * Convert SmartDraw WindowGrid to Drafting Geometry2D.
 * Returns null for unsupported (merged / invalid) topology.
 */
export function convertGridToDrafting(
  grid: WindowGrid,
  overallWidth: number,
  overallHeight: number
): Geometry2D | null {
  if (!Number.isFinite(overallWidth) || overallWidth <= 0) return null;
  if (!Number.isFinite(overallHeight) || overallHeight <= 0) return null;
  if (!grid.cells || grid.cells.length === 0) {
    return {
      rectangles: [],
      points: [],
      lines: [],
      circles: [],
      arcs: [],
      polygons: [],
      splines: [],
    };
  }

  // Merged topology is unsupported here — do not rewrite or label as corrupt weights.
  if (grid.cells.some(isMergedCell)) return null;
  if (!validateOrdinaryUnmergedGrid(grid)) return null;

  let colDist;
  let rowDist;
  try {
    colDist = distributeSpanByWeights(overallWidth, grid.cols, grid.colWidths);
    rowDist = distributeSpanByWeights(overallHeight, grid.rows, grid.rowHeights);
  } catch (err) {
    if (err instanceof DistributeSpanByWeightsError) return null;
    throw err;
  }

  const rectangles: Rectangle[] = grid.cells.map((cell) => {
    const rowSpan = cell.rowSpan ?? 1;
    const colSpan = cell.colSpan ?? 1;
    return {
      x: colDist.origins[cell.col]!,
      y: rowDist.origins[cell.row]!,
      width: colDist.sizes[cell.col]!,
      height: rowDist.sizes[cell.row]!,
      type: mapGridTypeToRectangleType(cell.type),
      id: cell.id,
      layerId: 'default',
      sourceCellId: cell.id,
      sourceRow: cell.row,
      sourceCol: cell.col,
      sourceRowSpan: rowSpan,
      sourceColSpan: colSpan,
      sourceCellType: cell.type,
      ...(cell.openingDirection
        ? { sourceOpeningDirection: cell.openingDirection }
        : {}),
    };
  });

  return {
    rectangles,
    points: [],
    lines: [],
    circles: [],
    arcs: [],
    polygons: [],
    splines: [],
  };
}

function uniqueSorted(values: number[], span: number): number[] | null {
  const sorted = [...values].sort((a, b) => a - b);
  const out: number[] = [];
  for (const v of sorted) {
    if (!Number.isFinite(v)) return null;
    if (out.length === 0 || !nearlyEqual(v, out[out.length - 1]!, span)) {
      out.push(v);
    }
  }
  return out;
}

function matchingBoundaries(
  edge: number,
  boundaries: number[],
  span: number
): number[] {
  return boundaries.filter((b) => nearlyEqual(edge, b, span));
}

/**
 * Map a centre coordinate into reconstructed half-open intervals
 * [b_i, b_{i+1}) with the last cell closed at span.
 * Equidistant / multi-match → null (GRID_BOUNDARY_AMBIGUOUS).
 */
function centreInHalfOpen(
  centre: number,
  origins: number[],
  span: number
): number | null {
  const last = origins.length - 2;
  const strictMatches: number[] = [];
  for (let i = 0; i <= last; i++) {
    const lo = origins[i]!;
    const hi = origins[i + 1]!;
    if (i === last) {
      if (centre >= lo && centre <= hi) strictMatches.push(i);
    } else if (centre >= lo && centre < hi) {
      strictMatches.push(i);
    }
  }
  if (strictMatches.length === 1) return strictMatches[0]!;
  if (strictMatches.length > 1) return null;

  // Float-noise near a unique boundary: accept only when exactly one cell qualifies
  const nearMatches: number[] = [];
  const eps = boundaryEps(span);
  for (let i = 0; i <= last; i++) {
    const lo = origins[i]!;
    const hi = origins[i + 1]!;
    if (i === last) {
      if (centre >= lo - eps && centre <= hi + eps) nearMatches.push(i);
    } else if (centre >= lo - eps && centre < hi + eps) {
      nearMatches.push(i);
    }
  }
  if (nearMatches.length === 1) return nearMatches[0]!;
  return null;
}

/**
 * Convert Drafting Geometry2D to SmartDraw WindowGrid.
 * Returns null for unsupported / ambiguous / contradictory geometry.
 * Live reverse inherits null-to-skip under the existing sync pattern.
 */
export function convertDraftingToGrid(
  geometry: Geometry2D,
  overallWidth: number,
  overallHeight: number
): WindowGrid | null {
  if (!Number.isFinite(overallWidth) || overallWidth <= 0) return null;
  if (!Number.isFinite(overallHeight) || overallHeight <= 0) return null;
  if (!geometry.rectangles || geometry.rectangles.length === 0) return null;

  for (const rect of geometry.rectangles) {
    if (!Number.isFinite(rect.x) || !Number.isFinite(rect.y)) return null;
    if (!Number.isFinite(rect.width) || rect.width <= 0) return null;
    if (!Number.isFinite(rect.height) || rect.height <= 0) return null;
    if (rect.rotation && rect.rotation !== 0) return null;
  }

  const xEdgesRaw: number[] = [];
  const yEdgesRaw: number[] = [];
  for (const rect of geometry.rectangles) {
    xEdgesRaw.push(rect.x, rect.x + rect.width);
    yEdgesRaw.push(rect.y, rect.y + rect.height);
  }

  const xEdges = uniqueSorted(xEdgesRaw, overallWidth);
  const yEdges = uniqueSorted(yEdgesRaw, overallHeight);
  if (!xEdges || !yEdges) return null;
  if (xEdges.length < 2 || yEdges.length < 2) return null;

  if (!nearlyEqual(xEdges[0]!, 0, overallWidth)) return null;
  if (!nearlyEqual(xEdges[xEdges.length - 1]!, overallWidth, overallWidth)) return null;
  if (!nearlyEqual(yEdges[0]!, 0, overallHeight)) return null;
  if (!nearlyEqual(yEdges[yEdges.length - 1]!, overallHeight, overallHeight)) return null;

  const cols = xEdges.length - 1;
  const rows = yEdges.length - 1;
  if (!Number.isSafeInteger(cols) || cols <= 0) return null;
  if (!Number.isSafeInteger(rows) || rows <= 0) return null;
  if (geometry.rectangles.length !== rows * cols) return null;

  // Provisional weights from observed adjacent deltas
  const provisionalColWeights = [];
  for (let i = 0; i < cols; i++) {
    provisionalColWeights.push(xEdges[i + 1]! - xEdges[i]!);
  }
  const provisionalRowWeights = [];
  for (let i = 0; i < rows; i++) {
    provisionalRowWeights.push(yEdges[i + 1]! - yEdges[i]!);
  }
  if (provisionalColWeights.some((w) => !(w > 0))) return null;
  if (provisionalRowWeights.some((w) => !(w > 0))) return null;

  let colDist;
  let rowDist;
  try {
    colDist = distributeSpanByWeights(overallWidth, cols, provisionalColWeights);
    rowDist = distributeSpanByWeights(overallHeight, rows, provisionalRowWeights);
  } catch {
    return null;
  }

  // Every rectangle edge must match exactly one reconstructed boundary
  for (const rect of geometry.rectangles) {
    const leftHits = matchingBoundaries(rect.x, colDist.origins, overallWidth);
    const rightHits = matchingBoundaries(
      rect.x + rect.width,
      colDist.origins,
      overallWidth
    );
    const topHits = matchingBoundaries(rect.y, rowDist.origins, overallHeight);
    const bottomHits = matchingBoundaries(
      rect.y + rect.height,
      rowDist.origins,
      overallHeight
    );
    if (leftHits.length !== 1 || rightHits.length !== 1) return null;
    if (topHits.length !== 1 || bottomHits.length !== 1) return null;
  }

  const cells: GridCell[] = [];
  const occupied = new Set<string>();

  for (const rect of geometry.rectangles) {
    let row: number | null = null;
    let col: number | null = null;

    const hasMeta =
      rect.sourceRow !== undefined ||
      rect.sourceCol !== undefined ||
      rect.sourceCellId !== undefined;

    if (hasMeta) {
      if (
        rect.sourceRow === undefined ||
        rect.sourceCol === undefined ||
        !Number.isSafeInteger(rect.sourceRow) ||
        !Number.isSafeInteger(rect.sourceCol)
      ) {
        return null;
      }
      row = rect.sourceRow;
      col = rect.sourceCol;
      if (row < 0 || row >= rows || col < 0 || col >= cols) return null;

      // Geometry must agree with metadata
      if (!nearlyEqual(rect.x, colDist.origins[col]!, overallWidth)) return null;
      if (!nearlyEqual(rect.y, rowDist.origins[row]!, overallHeight)) return null;
      if (!nearlyEqual(rect.width, colDist.sizes[col]!, overallWidth)) return null;
      if (!nearlyEqual(rect.height, rowDist.sizes[row]!, overallHeight)) return null;

      if (rect.sourceRowSpan !== undefined && rect.sourceRowSpan !== 1) return null;
      if (rect.sourceColSpan !== undefined && rect.sourceColSpan !== 1) return null;
    } else {
      const cx = rect.x + rect.width / 2;
      const cy = rect.y + rect.height / 2;
      col = centreInHalfOpen(cx, colDist.origins, overallWidth);
      row = centreInHalfOpen(cy, rowDist.origins, overallHeight);
      if (row === null || col === null) return null;

      // Centre assignment must still match reconstructed cell geometry
      if (!nearlyEqual(rect.x, colDist.origins[col]!, overallWidth)) return null;
      if (!nearlyEqual(rect.y, rowDist.origins[row]!, overallHeight)) return null;
      if (!nearlyEqual(rect.width, colDist.sizes[col]!, overallWidth)) return null;
      if (!nearlyEqual(rect.height, rowDist.sizes[row]!, overallHeight)) return null;
    }

    const key = `${row}:${col}`;
    if (occupied.has(key)) return null;
    occupied.add(key);

    const cellType =
      rect.sourceCellType !== undefined
        ? rect.sourceCellType
        : mapRectangleTypeToGridType(rect.type);

    if (rect.sourceCellType !== undefined) {
      // Contradiction: mapped type vs metadata type when both present
      const mapped = mapRectangleTypeToGridType(rect.type);
      if (rect.sourceCellType === 'empty') {
        if (rect.type !== undefined && rect.type !== 'fixed') return null;
      } else if (mapped !== rect.sourceCellType && rect.type !== undefined) {
        // Allow sash specialization only when metadata says sash
        if (!(rect.sourceCellType === 'sash' && mapped === 'sash')) {
          if (rect.type !== rect.sourceCellType) return null;
        }
      }
    }

    const cell: GridCell = {
      id: rect.sourceCellId || rect.id || `cell-${row}-${col}`,
      row,
      col,
      type: cellType,
    };
    if (rect.sourceOpeningDirection) {
      cell.openingDirection = rect.sourceOpeningDirection;
    }
    cells.push(cell);
  }

  if (occupied.size !== rows * cols) return null;

  return {
    cols,
    rows,
    colWidths: colDist.sizes,
    rowHeights: rowDist.sizes,
    cells,
    manualMullions: [],
  };
}

export const DesignStateBridge: React.FC<DesignStateBridgeProps> = ({
  mode,
  smartDrawGrid,
  draftingGeometry,
  onSmartDrawGridChange,
  onDraftingGeometryChange,
  debounceMs = 500,
}) => {
  const { state, dispatch } = useFabricatorWorkspace();
  const syncTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const lastSyncedModeRef = useRef<DesignMode | null>(null);

  const overallWidth = state.currentProject?.overallWidth || 2000;
  const overallHeight = state.currentProject?.overallHeight || 1500;

  useEffect(() => {
    if (syncTimeoutRef.current) {
      clearTimeout(syncTimeoutRef.current);
    }

    if (lastSyncedModeRef.current === mode && !smartDrawGrid && !draftingGeometry) {
      return;
    }

    syncTimeoutRef.current = setTimeout(() => {
      try {
        if (mode === 'smartdraw' && smartDrawGrid) {
          const convertedGeometry = convertGridToDrafting(
            smartDrawGrid,
            overallWidth,
            overallHeight
          );

          // Unsupported forward → null → skip drafting dispatch
          if (convertedGeometry) {
            onDraftingGeometryChange?.(convertedGeometry);
          }

          dispatch({
            type: 'UPDATE_PROJECT_GRID',
            payload: smartDrawGrid as unknown as Record<string, unknown>,
          });
        } else if (mode === 'drafting' && draftingGeometry) {
          const convertedGrid = convertDraftingToGrid(
            draftingGeometry,
            overallWidth,
            overallHeight
          );

          // Unsupported / invalid reverse → null → skip grid dispatch
          if (convertedGrid) {
            onSmartDrawGridChange?.(convertedGrid);
            dispatch({
              type: 'UPDATE_PROJECT_GRID',
              payload: convertedGrid as unknown as Record<string, unknown>,
            });
          }
        }

        lastSyncedModeRef.current = mode;
      } catch (error) {
        console.error('DesignStateBridge sync error:', error);
      }
    }, debounceMs);

    return () => {
      if (syncTimeoutRef.current) {
        clearTimeout(syncTimeoutRef.current);
      }
    };
  }, [
    mode,
    smartDrawGrid,
    draftingGeometry,
    overallWidth,
    overallHeight,
    onSmartDrawGridChange,
    onDraftingGeometryChange,
    dispatch,
    debounceMs,
  ]);

  return null;
};
