/**
 * G1 DesignStateBridge converter tests.
 * Independently declared geometry oracles — round-trip alone is insufficient.
 */
import { describe, expect, it } from 'vitest';
import type { WindowGrid } from '@/types/fabricator';
import type { Geometry2D, Rectangle } from '../drafting/types/drafting';
import {
  convertDraftingToGrid,
  convertGridToDrafting,
} from './DesignStateBridge';
import { distributeSpanByWeights } from '@/lib/fabricator/geometry/distributeSpanByWeights';

/** F1 — ROCK 60 sliding 1210×1550, 1×2, equal halves (fixture-declared). */
const F1_WIDTH = 1210;
const F1_HEIGHT = 1550;
const F1_GRID: WindowGrid = {
  rows: 1,
  cols: 2,
  cells: [
    { id: 'cell-slide-L', row: 0, col: 0, type: 'sliding', openingDirection: 'right' },
    { id: 'cell-slide-R', row: 0, col: 1, type: 'sliding', openingDirection: 'left' },
  ],
  colWidths: [1, 1],
  rowHeights: [1],
};
// Hand calc: equal halves → 605 + 605
const F1_EXPECTED_COL_SIZES = [605, 605] as const;
const F1_EXPECTED_ROW_SIZES = [1550] as const;

/** F2 — Unequal 1500×1400, weights 3:2 → 900 / 600. */
const F2_WIDTH = 1500;
const F2_HEIGHT = 1400;
const F2_GRID: WindowGrid = {
  rows: 1,
  cols: 2,
  cells: [
    { id: 'cell-casement', row: 0, col: 0, type: 'sash', openingDirection: 'right' },
    { id: 'cell-fixed', row: 0, col: 1, type: 'fixed' },
  ],
  colWidths: [3, 2],
  rowHeights: [1],
};
const F2_EXPECTED_COL_SIZES = [900, 600] as const;

/** F3-like 2×2 panel/empty mix on 2000×2000 equal. */
const F3_WIDTH = 2000;
const F3_HEIGHT = 2000;
const F3_GRID: WindowGrid = {
  rows: 2,
  cols: 2,
  cells: [
    { id: 'c00', row: 0, col: 0, type: 'panel' },
    { id: 'c01', row: 0, col: 1, type: 'empty' },
    { id: 'c10', row: 1, col: 0, type: 'fixed' },
    { id: 'c11', row: 1, col: 1, type: 'sash', openingDirection: 'bottom' },
  ],
  colWidths: [1, 1],
  rowHeights: [1, 1],
};

function emptyGeometry(rectangles: Rectangle[]): Geometry2D {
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

describe('DesignStateBridge converters (G1)', () => {
  it('F1 forward: fixture-declared equal halves and full source metadata', () => {
    const geo = convertGridToDrafting(F1_GRID, F1_WIDTH, F1_HEIGHT);
    expect(geo).not.toBeNull();
    expect(geo!.rectangles).toHaveLength(2);

    const left = geo!.rectangles.find((r) => r.id === 'cell-slide-L')!;
    const right = geo!.rectangles.find((r) => r.id === 'cell-slide-R')!;
    expect(left).toMatchObject({
      x: 0,
      y: 0,
      width: F1_EXPECTED_COL_SIZES[0],
      height: F1_EXPECTED_ROW_SIZES[0],
      type: 'sliding',
      sourceCellId: 'cell-slide-L',
      sourceRow: 0,
      sourceCol: 0,
      sourceRowSpan: 1,
      sourceColSpan: 1,
      sourceCellType: 'sliding',
      sourceOpeningDirection: 'right',
    });
    expect(right).toMatchObject({
      x: F1_EXPECTED_COL_SIZES[0],
      y: 0,
      width: F1_EXPECTED_COL_SIZES[1],
      height: F1_EXPECTED_ROW_SIZES[0],
      sourceCellId: 'cell-slide-R',
      sourceCol: 1,
      sourceOpeningDirection: 'left',
    });
  });

  it('F2 forward: unequal 3:2 weights → 900/600 (oracle, not round-trip)', () => {
    const geo = convertGridToDrafting(F2_GRID, F2_WIDTH, F2_HEIGHT);
    expect(geo).not.toBeNull();
    const left = geo!.rectangles.find((r) => r.sourceCol === 0)!;
    const right = geo!.rectangles.find((r) => r.sourceCol === 1)!;
    // Max-normalization leaves IEEE residual on interior sizes; assign-last pins endpoint.
    expect(left.width).toBeCloseTo(F2_EXPECTED_COL_SIZES[0], 10);
    expect(right.width).toBeCloseTo(F2_EXPECTED_COL_SIZES[1], 10);
    expect(left.x).toBe(0);
    expect(right.x).toBeCloseTo(900, 10);
    expect(right.x + right.width).toBe(F2_WIDTH);
  });

  it('F3 forward: empty→fixed rectangle type; preserves sourceCellType empty', () => {
    const geo = convertGridToDrafting(F3_GRID, F3_WIDTH, F3_HEIGHT);
    expect(geo).not.toBeNull();
    const emptyCell = geo!.rectangles.find((r) => r.sourceCellId === 'c01')!;
    expect(emptyCell.type).toBe('fixed');
    expect(emptyCell.sourceCellType).toBe('empty');
  });

  it('shuffled cell order follows row/col, not array order', () => {
    const shuffled: WindowGrid = {
      ...F2_GRID,
      cells: [F2_GRID.cells[1]!, F2_GRID.cells[0]!],
    };
    const geo = convertGridToDrafting(shuffled, F2_WIDTH, F2_HEIGHT)!;
    const sash = geo.rectangles.find((r) => r.sourceCellId === 'cell-casement')!;
    expect(sash.x).toBe(0);
    expect(sash.width).toBeCloseTo(900, 10);
  });

  it('round-trip F1 preserves ids, types, directions, and weight ratios', () => {
    const geo = convertGridToDrafting(F1_GRID, F1_WIDTH, F1_HEIGHT)!;
    const back = convertDraftingToGrid(geo, F1_WIDTH, F1_HEIGHT);
    expect(back).not.toBeNull();
    expect(back!.cols).toBe(2);
    expect(back!.rows).toBe(1);
    expect(back!.colWidths![0]! / back!.colWidths![1]!).toBeCloseTo(1, 10);
    const byId = Object.fromEntries(back!.cells.map((c) => [c.id, c]));
    expect(byId['cell-slide-L']!.type).toBe('sliding');
    expect(byId['cell-slide-L']!.openingDirection).toBe('right');
    expect(byId['cell-slide-R']!.openingDirection).toBe('left');
  });

  it('decimal span assign-last round trip with independent oracle', () => {
    const span = 999.99;
    const grid: WindowGrid = {
      rows: 1,
      cols: 3,
      colWidths: [1, 1, 1],
      rowHeights: [1],
      cells: [
        { id: 'a', row: 0, col: 0, type: 'fixed' },
        { id: 'b', row: 0, col: 1, type: 'fixed' },
        { id: 'c', row: 0, col: 2, type: 'fixed' },
      ],
    };
    const expected = distributeSpanByWeights(span, 3, [1, 1, 1]);
    const geo = convertGridToDrafting(grid, span, 100)!;
    expect(geo.rectangles.map((r) => r.width)).toEqual(expected.sizes);
    const back = convertDraftingToGrid(geo, span, 100);
    expect(back).not.toBeNull();
    expect(back!.colWidths).toEqual(expected.sizes);
  });

  it('rejects merged topology as unsupported (null), not corrupt rewrite', () => {
    const merged: WindowGrid = {
      rows: 2,
      cols: 2,
      cells: [
        { id: 'm', row: 0, col: 0, rowSpan: 2, colSpan: 1, type: 'fixed' },
        { id: 'a', row: 0, col: 1, type: 'fixed' },
        { id: 'b', row: 1, col: 1, type: 'fixed' },
      ],
      colWidths: [1, 1],
      rowHeights: [1, 1],
    };
    expect(convertGridToDrafting(merged, 1000, 1000)).toBeNull();
  });

  it('rejects duplicate / missing cells and fractional counts', () => {
    const dup: WindowGrid = {
      rows: 1,
      cols: 2,
      cells: [
        { id: 'a', row: 0, col: 0, type: 'fixed' },
        { id: 'b', row: 0, col: 0, type: 'fixed' },
      ],
      colWidths: [1, 1],
      rowHeights: [1],
    };
    expect(convertGridToDrafting(dup, 1000, 1000)).toBeNull();

    const missing: WindowGrid = {
      rows: 1,
      cols: 2,
      cells: [{ id: 'a', row: 0, col: 0, type: 'fixed' }],
      colWidths: [1, 1],
      rowHeights: [1],
    };
    expect(convertGridToDrafting(missing, 1000, 1000)).toBeNull();

    const fractional: WindowGrid = {
      rows: 1.5 as unknown as number,
      cols: 2,
      cells: [
        { id: 'a', row: 0, col: 0, type: 'fixed' },
        { id: 'b', row: 0, col: 1, type: 'fixed' },
      ],
      colWidths: [1, 1],
      rowHeights: [1],
    };
    expect(convertGridToDrafting(fractional, 1000, 1000)).toBeNull();
  });

  it('rejects contradictory source metadata', () => {
    const geo = convertGridToDrafting(F2_GRID, F2_WIDTH, F2_HEIGHT)!;
    const bad = emptyGeometry(
      geo.rectangles.map((r) =>
        r.sourceCol === 0 ? { ...r, sourceCol: 1 } : r
      )
    );
    expect(convertDraftingToGrid(bad, F2_WIDTH, F2_HEIGHT)).toBeNull();
  });

  it('rejects ambiguous / gapped geometry', () => {
    // Gap: two rects that do not cover full span
    const gapped = emptyGeometry([
      { x: 0, y: 0, width: 400, height: 1000, type: 'fixed', id: 'a' },
      { x: 600, y: 0, width: 400, height: 1000, type: 'fixed', id: 'b' },
    ]);
    expect(convertDraftingToGrid(gapped, 1000, 1000)).toBeNull();

    // Overlap / ambiguous shared edge noise with wrong count
    const overlap = emptyGeometry([
      { x: 0, y: 0, width: 600, height: 1000, type: 'fixed', id: 'a' },
      { x: 500, y: 0, width: 500, height: 1000, type: 'fixed', id: 'b' },
    ]);
    expect(convertDraftingToGrid(overlap, 1000, 1000)).toBeNull();
  });

  it('reverse without metadata uses centre assignment when unambiguous', () => {
    const geo = convertGridToDrafting(F2_GRID, F2_WIDTH, F2_HEIGHT)!;
    const stripped = emptyGeometry(
      geo.rectangles.map(
        ({
          sourceCellId: _id,
          sourceRow: _r,
          sourceCol: _c,
          sourceRowSpan: _rs,
          sourceColSpan: _cs,
          sourceCellType: _t,
          sourceOpeningDirection: _d,
          ...rest
        }) => rest
      )
    );
    const back = convertDraftingToGrid(stripped, F2_WIDTH, F2_HEIGHT);
    expect(back).not.toBeNull();
    expect(back!.cols).toBe(2);
    expect(back!.colWidths![0]).toBeCloseTo(900, 10);
    expect(back!.colWidths![1]).toBeCloseTo(600, 10);
    expect(back!.colWidths![0]! + back!.colWidths![1]!).toBe(F2_WIDTH);
  });

  it('casement rectangle type maps to sash on reverse', () => {
    const geo = emptyGeometry([
      {
        x: 0,
        y: 0,
        width: 500,
        height: 1000,
        type: 'casement',
        id: 'c0',
        sourceRow: 0,
        sourceCol: 0,
        sourceCellId: 'c0',
        sourceRowSpan: 1,
        sourceColSpan: 1,
        sourceCellType: 'sash',
      },
      {
        x: 500,
        y: 0,
        width: 500,
        height: 1000,
        type: 'fixed',
        id: 'c1',
        sourceRow: 0,
        sourceCol: 1,
        sourceCellId: 'c1',
        sourceRowSpan: 1,
        sourceColSpan: 1,
        sourceCellType: 'fixed',
      },
    ]);
    const back = convertDraftingToGrid(geo, 1000, 1000);
    expect(back).not.toBeNull();
    expect(back!.cells.find((c) => c.id === 'c0')!.type).toBe('sash');
  });
});
