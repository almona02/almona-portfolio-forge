import { describe, expect, it } from 'vitest';
import type { GridCell, WindowGrid, WindowUnit } from '@/types/fabricator';
import {
  assignSlidingTrackIndices,
  buildAutoTransomSegments,
  buildAutoVerticalDivideSegments,
  isDoorUnit,
  isSlidingLeaf,
  mergeGridWithPresetDefaults,
  mmToM,
  resolveCellBounds,
  resolveGlassThicknessM,
  resolveGlazingStack,
  resolveGridAxisSizesM,
  slidingLayoutUsesInterlocks,
} from './layoutGeometryHelpers';

function cell(partial: Partial<GridCell> & Pick<GridCell, 'id' | 'row' | 'col' | 'type'>): GridCell {
  return partial;
}

describe('layoutGeometryHelpers', () => {
  it('assigns opposing tracks for 2-sash sliding', () => {
    const unit = { type: 'sliding', grid: { rows: 1, cols: 2, cells: [] } } as unknown as WindowUnit;
    const cells = [
      cell({ id: 'L', row: 0, col: 0, type: 'sliding' }),
      cell({ id: 'R', row: 0, col: 1, type: 'sliding' }),
    ];
    const tracks = assignSlidingTrackIndices(cells, unit, 2);
    expect(tracks.get('L')).toBe(0);
    expect(tracks.get('R')).toBe(1);
  });

  it('assigns 0,1,1,0 meeting-pair tracks for 4-sash sliding', () => {
    const unit = { type: 'sliding' } as WindowUnit;
    const cells = [0, 1, 2, 3].map((col) =>
      cell({ id: `c${col}`, row: 0, col, type: 'sliding' }),
    );
    const tracks = assignSlidingTrackIndices(cells, unit, 2);
    expect([...tracks.values()]).toEqual([0, 1, 1, 0]);
  });

  it('treats saved sash cells on a sliding unit as sliding leaves', () => {
    const unit = {
      type: 'sliding_window_2sash',
      grid: {
        rows: 1,
        cols: 2,
        cells: [
          cell({ id: '0-0', row: 0, col: 0, type: 'sash' }),
          cell({ id: '0-1', row: 0, col: 1, type: 'sash' }),
        ],
      },
    } as WindowUnit;
    expect(isSlidingLeaf(unit.grid!.cells[0], unit)).toBe(true);
    expect(slidingLayoutUsesInterlocks(unit, unit.grid!)).toBe(true);
  });

  it('honours colSpan when resolving cell bounds', () => {
    const bounds = resolveCellBounds(
      cell({ id: 'span', row: 0, col: 0, type: 'fixed', colSpan: 2 }),
      [-1, 0],
      [0.5],
      [1, 1],
      [1],
    );
    expect(bounds?.width).toBeCloseTo(2, 6);
    expect(bounds?.centerX).toBeCloseTo(0, 6);
  });

  it('reads glass thickness from flat glazing spec', () => {
    const unit = { glazing: { type: 'double', thickness: 24 } } as WindowUnit;
    expect(resolveGlassThicknessM(unit)).toBeCloseTo(0.024, 6);
  });

  it('detects balcony / french door units', () => {
    expect(isDoorUnit({ type: 'sliding_door', presetId: 'sliding-door-2p' } as WindowUnit, 'door')).toBe(true);
    expect(isDoorUnit({ type: 'casement', presetId: 'casement-2sash' } as WindowUnit, 'casement')).toBe(false);
  });

  it('converts mm to meters for Three.js world space', () => {
    expect(mmToM(1800)).toBeCloseTo(1.8, 6);
    expect(mmToM(50)).toBeCloseTo(0.05, 6);
  });

  it('resolves unequal column sizes in meters from overall width', () => {
    const sizes = resolveGridAxisSizesM(2400, 3, [1, 2, 1]);
    expect(sizes).toHaveLength(3);
    expect(sizes[0]).toBeCloseTo(0.6, 6);
    expect(sizes[1]).toBeCloseTo(1.2, 6);
    expect(sizes[2]).toBeCloseTo(0.6, 6);
  });

  it('mergeGridWithPresetDefaults preserves authored proportions and fills missing only', () => {
    const pattern = {
      id: 'sliding-3s-center-fixed',
      gridSpec: {
        rows: 1,
        cols: 3,
        colWidths: [1, 1.2, 1],
        cells: [
          { row: 0, col: 0, type: 'sliding' as const, openingDirection: 'right' as const },
          { row: 0, col: 1, type: 'fixed' as const },
          { row: 0, col: 2, type: 'sliding' as const, openingDirection: 'left' as const },
        ],
      },
    };
    const authored: WindowGrid = {
      rows: 1,
      cols: 3,
      colWidths: [2, 1, 1],
      cells: [
        cell({ id: '0-0', row: 0, col: 0, type: 'sliding', openingDirection: 'left' }),
        cell({ id: '0-1', row: 0, col: 1, type: 'fixed' }),
        cell({ id: '0-2', row: 0, col: 2, type: 'fixed' }),
      ],
    };
    const merged = mergeGridWithPresetDefaults(authored, pattern);
    expect(merged.colWidths).toEqual([2, 1, 1]);
    expect(merged.cells[0].openingDirection).toBe('left');
    expect(merged.cells[2].type).toBe('fixed');

    const missingWeights = mergeGridWithPresetDefaults(
      { ...authored, colWidths: undefined },
      pattern,
    );
    expect(missingWeights.colWidths).toEqual([1, 1.2, 1]);
  });

  it('resolveGlazingStack decomposes total IGU and preserves explicit pane specs', () => {
    const doubleDefault = resolveGlazingStack({
      glazing: { type: 'double', thickness: 24 },
    } as WindowUnit);
    expect(doubleDefault.paneCount).toBe(2);
    expect(doubleDefault.paneThicknessM).toBeCloseTo(0.004, 6);
    expect(doubleDefault.cavityThicknessM).toBeCloseTo(0.016, 6);
    expect(doubleDefault.totalThicknessM).toBeCloseTo(0.024, 6);

    const explicit = resolveGlazingStack({
      glazing: {
        type: 'double',
        thickness: 28,
        paneThicknessMm: 5,
        cavityThicknessMm: 18,
      },
    } as unknown as WindowUnit);
    expect(explicit.paneThicknessM).toBeCloseTo(0.005, 6);
    expect(explicit.cavityThicknessM).toBeCloseTo(0.018, 6);
    expect(explicit.totalThicknessM).toBeCloseTo(0.028, 6);
  });

  it('buildAutoTransomSegments skips rowSpan crossings', () => {
    const grid: WindowGrid = {
      rows: 2,
      cols: 2,
      cells: [
        cell({ id: 'span', row: 0, col: 0, type: 'fixed', rowSpan: 2 }),
        cell({ id: 'top-r', row: 0, col: 1, type: 'fixed' }),
        cell({ id: 'bot-r', row: 1, col: 1, type: 'sliding' }),
      ],
    };
    const segments = buildAutoTransomSegments(grid, [-1, 0], [1, 0], [1, 1]);
    expect(segments).toHaveLength(1);
    expect(segments[0].center).toBeCloseTo(0.5, 6);
    expect(segments[0].length).toBeCloseTo(1, 6);
  });

  it('buildAutoVerticalDivideSegments skips colSpan and limits interlocks to sliding meetings', () => {
    const unit = { type: 'sliding' } as WindowUnit;
    const grid: WindowGrid = {
      rows: 2,
      cols: 2,
      cells: [
        cell({ id: 'top-span', row: 0, col: 0, type: 'fixed', colSpan: 2 }),
        cell({ id: 'bot-l', row: 1, col: 0, type: 'sliding' }),
        cell({ id: 'bot-r', row: 1, col: 1, type: 'sliding' }),
      ],
    };
    const segments = buildAutoVerticalDivideSegments(
      unit,
      grid,
      [-1, 0],
      [1, 0],
      [1, 1],
      { usesInterlocks: true },
    );
    expect(segments).toHaveLength(1);
    expect(segments[0].kind).toBe('interlock');
    expect(segments[0].center).toBeCloseTo(-0.5, 6);
    expect(segments[0].length).toBeCloseTo(1, 6);
  });
});
