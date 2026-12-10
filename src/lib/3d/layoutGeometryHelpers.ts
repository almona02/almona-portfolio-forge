/**
 * Layout-aware helpers for Fabricator Pro 3D preview.
 * Keeps sash/track/door topology accurate across sliding 1–4, casement,
 * tilt-turn, and balcony door patterns without inventing manufacturing data.
 */

import { isGlazingSpecFlat, type GridCell, type WindowGrid, type WindowUnit } from '@/types/fabricator';
import { normalizeOpeningType } from '@/lib/fabricator/openingType';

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
