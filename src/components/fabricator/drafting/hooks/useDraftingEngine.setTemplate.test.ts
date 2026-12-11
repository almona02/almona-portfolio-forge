/**
 * Muse followup: template de-select must clear sash grids so DraftingPreview3D
 * falls back to Simple preview (DraftingCanvas3D) instead of a stale Window3D grid.
 */
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { DraftingState } from '../types/drafting';
import { DEFAULT_LAYERS } from '../types/layers';
import { useDraftingEngine } from './useDraftingEngine';

function initialWithPlainRect(): DraftingState {
  return {
    geometry: {
      rectangles: [
        {
          id: 'frame-1',
          x: 0,
          y: 0,
          width: 1500,
          height: 1800,
          type: 'fixed',
        },
      ],
      points: [],
      lines: [],
      circles: [],
      arcs: [],
      polygons: [],
      splines: [],
    },
    dimensions: [],
    annotations: [],
    selectedElement: null,
    selectedElements: [],
    activeTemplate: null,
    previewPoint: null,
    hardware: [],
    structuralElements: [],
    materialAwareWindows: [],
    materialWindowGrids: {},
    materialWindowGlazing: {},
    layers: [...DEFAULT_LAYERS],
    activeLayerId: 'frame',
    blockDefinitions: [],
    blockInstances: [],
    placingBlockId: null,
  };
}

describe('useDraftingEngine setTemplate deselect clears grids', () => {
  it('select then empty template id clears activeTemplate and materialWindowGrids', () => {
    const { result } = renderHook(() =>
      useDraftingEngine({ initialState: initialWithPlainRect() }),
    );

    act(() => result.current.setTemplate('egyptian_sliding_1x2'));

    expect(result.current.state.activeTemplate?.id).toBe('egyptian_sliding_1x2');
    const gridsAfterSelect = result.current.state.materialWindowGrids ?? {};
    const cellCount = Object.values(gridsAfterSelect).reduce(
      (n, g) => n + (g.cells?.length ?? 0),
      0,
    );
    expect(cellCount).toBeGreaterThan(0);

    act(() => result.current.setTemplate(''));

    expect(result.current.state.activeTemplate).toBeNull();
    expect(result.current.state.materialWindowGrids).toEqual({});
  });

  it('unknown template id also clears grids (same deselect path)', () => {
    const { result } = renderHook(() =>
      useDraftingEngine({ initialState: initialWithPlainRect() }),
    );

    act(() => result.current.setTemplate('egyptian_sliding_1x2'));
    expect(Object.keys(result.current.state.materialWindowGrids ?? {}).length).toBeGreaterThan(0);

    act(() => result.current.setTemplate('not-a-real-template'));

    expect(result.current.state.activeTemplate).toBeNull();
    expect(result.current.state.materialWindowGrids).toEqual({});
  });
});
