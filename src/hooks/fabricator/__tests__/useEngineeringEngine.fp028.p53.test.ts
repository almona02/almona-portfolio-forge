/**
 * FP-028 / Phase 5 / P5.3 — persist template/grid/system identity on save.
 */
import type { WindowGrid, WindowUnit } from '@/types/fabricator';
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, defaultVal?: string) => defaultVal || key,
  }),
}));

vi.mock('@/hooks/useBOMCalculation', () => ({
  useBOMCalculation: () => ({
    calculateBOM: vi.fn(() => Promise.resolve({ profiles: [], glazing: [], hardware: [], cost: {} })),
    isCalculating: false,
  }),
}));

const smartDrawMocks = vi.hoisted(() => ({
  generateComponentsFromGrid: vi.fn((
    _project?: unknown,
    _grid?: unknown,
    _profiles?: unknown,
    _systemPackId?: unknown,
    _systemPack?: unknown,
  ) => ({
    components: [
      {
        id: 'comp-frame',
        type: 'frame',
        width: 1210,
        height: 1550,
        length: 1210,
        quantity: 1,
        profile: { id: 'p1', name: 'frame', profileRole: 'frame' },
      },
    ],
    hardware: [],
  })),
}));

vi.mock('@/algorithms/smartDraw', () => ({
  generateComponentsFromGrid: smartDrawMocks.generateComponentsFromGrid,
}));

vi.mock('@/lib/fabricator/hardwareConnector', () => ({
  connectHardwareForWindowType: () => [],
}));

vi.mock('@/components/fabricator/bom/utils/transformBOMResult', () => ({
  transformWorkerResultToBOMData: () => null,
}));

vi.mock('@/lib/fabricator/ConstraintEngine', () => ({
  validateDesign: () => ({ isValid: true, errors: [], warnings: [] }),
}));

import { applyDesignCompletion } from '@/lib/fabricator/engineering/designCompletion';
import { useEngineeringEngine } from '../useEngineeringEngine';

const F1_GRID: WindowGrid = {
  rows: 1,
  cols: 2,
  cells: [
    { id: 'cell-slide-L', row: 0, col: 0, type: 'sliding', openingDirection: 'right' },
    { id: 'cell-slide-R', row: 0, col: 1, type: 'sliding', openingDirection: 'left' },
  ],
  colWidths: [605, 605],
  rowHeights: [1550],
};

const EDITED_GRID: WindowGrid = {
  ...F1_GRID,
  colWidths: [700, 510],
};

function makeProject(overrides: Partial<WindowUnit> = {}): WindowUnit {
  return {
    id: 'fp028-p53-position',
    orderNumber: 'ORD-FP028',
    posNumber: 'L01',
    type: 'window',
    components: [],
    overallWidth: 1210,
    overallHeight: 1550,
    color: 'white',
    glazing: {},
    hardware: [],
    status: 'design',
    optimization: null,
    createdAt: new Date('2026-10-04T00:00:00.000Z'),
    updatedAt: new Date('2026-10-04T00:00:00.000Z'),
    systemPackId: 'rock60',
    presetId: 'prestige-sliding-2',
    revision: 1,
    quantity: 1,
    grid: F1_GRID,
    ...overrides,
  };
}

describe('FP-028 / P5.3 — save persists grid/system/template identity', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('validate() emits components + grid + systemPackId + presetId', () => {
    const onDesignComplete = vi.fn();
    const project = makeProject();
    const { result } = renderHook(() =>
      useEngineeringEngine({
        project,
        profiles: [],
        onDesignComplete,
      })
    );

    let ok = false;
    act(() => {
      ok = result.current.actions.validate();
    });

    expect(ok).toBe(true);
    expect(onDesignComplete).toHaveBeenCalledTimes(1);
    expect(onDesignComplete).toHaveBeenCalledWith({
      components: expect.arrayContaining([
        expect.objectContaining({ id: 'comp-frame' }),
      ]),
      grid: F1_GRID,
      systemPackId: 'rock60',
      presetId: 'prestige-sliding-2',
    });
  });

  it('applyGrid binds template id; updateGrid clears template on manual edit', () => {
    const project = makeProject({ presetId: undefined });
    const { result } = renderHook(() =>
      useEngineeringEngine({
        project,
        profiles: [],
        onDesignComplete: vi.fn(),
      })
    );

    act(() => {
      result.current.actions.applyGrid(F1_GRID, 'tpl-casement-unequal');
    });
    expect(result.current.activeTemplateId).toBe('tpl-casement-unequal');

    act(() => {
      result.current.actions.updateGrid(EDITED_GRID);
    });
    expect(result.current.currentGrid).toEqual(EDITED_GRID);
    expect(result.current.activeTemplateId).toBeNull();
  });

  it('applyDesignCompletion writes identity fields onto the unit', () => {
    const unit = makeProject({
      systemPackId: undefined,
      presetId: undefined,
      grid: undefined,
      components: [],
    });
    const next = applyDesignCompletion(unit, {
      components: [
        {
          id: 'c1',
          type: 'frame',
          width: 1210,
          height: 1550,
          length: 1210,
          quantity: 1,
        } as unknown as WindowUnit['components'][number],
      ],
      grid: F1_GRID,
      systemPackId: 'rock60',
      presetId: 'prestige-sliding-2',
    });

    expect(next.grid).toEqual(F1_GRID);
    expect(next.systemPackId).toBe('rock60');
    expect(next.presetId).toBe('prestige-sliding-2');
    expect(next.components).toHaveLength(1);
  });

  it('validateAsync({ persistOnly }) returns true when onDesignComplete resolves', async () => {
    const onDesignComplete = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() =>
      useEngineeringEngine({
        project: makeProject(),
        profiles: [],
        onDesignComplete,
      })
    );

    let ok = false;
    await act(async () => {
      ok = await result.current.actions.validateAsync({ persistOnly: true });
    });

    expect(ok).toBe(true);
    expect(onDesignComplete).toHaveBeenCalledWith(
      expect.objectContaining({
        persistOnly: true,
        systemPackId: 'rock60',
        presetId: 'prestige-sliding-2',
        grid: F1_GRID,
      }),
    );
    expect(result.current.error).toBeNull();
  });

  it('validateAsync({ persistOnly }) returns false when onDesignComplete rejects', async () => {
    const onDesignComplete = vi.fn().mockRejectedValue(new Error('Database unavailable'));
    const { result } = renderHook(() =>
      useEngineeringEngine({
        project: makeProject(),
        profiles: [],
        onDesignComplete,
      })
    );

    let ok = true;
    await act(async () => {
      ok = await result.current.actions.validateAsync({ persistOnly: true });
    });

    expect(ok).toBe(false);
    expect(result.current.error).toBe('Failed to save design before navigating.');
  });

  it('does not invent a 1×1 grid for a gridless pose so swipe persist stays fail-closed', async () => {
    const onDesignComplete = vi.fn().mockResolvedValue(undefined);
    const gridless = makeProject({
      grid: undefined,
      components: [],
      systemPackId: 'rock60',
      presetId: undefined,
    });
    const { result, rerender } = renderHook(
      ({ project }) =>
        useEngineeringEngine({
          project,
          profiles: [],
          onDesignComplete,
        }),
      { initialProps: { project: makeProject() } },
    );

    // Cross-pose navigation: land on a previously invalid / gridless pose.
    rerender({ project: gridless });

    expect(result.current.currentGrid.cells).toHaveLength(0);

    let ok = true;
    await act(async () => {
      ok = await result.current.actions.validateAsync({ persistOnly: true });
    });

    expect(ok).toBe(false);
    expect(onDesignComplete).not.toHaveBeenCalled();
    expect(result.current.error).toMatch(/grid has no cells/i);
  });

  it('persistDraftAsync uses candidate grid/pack even when hook still holds grid A', async () => {
    const onDesignComplete = vi.fn().mockResolvedValue(undefined);
    const project = makeProject({ systemPackId: 'rock60', presetId: 'prestige-sliding-2' });
    const { result } = renderHook(() =>
      useEngineeringEngine({
        project,
        profiles: [],
        onDesignComplete,
      }),
    );

    const draftGrid: WindowGrid = {
      rows: 1,
      cols: 3,
      cells: [
        { id: 'a', row: 0, col: 0, type: 'sliding', openingDirection: 'right' },
        { id: 'b', row: 0, col: 1, type: 'fixed' },
        { id: 'c', row: 0, col: 2, type: 'sliding', openingDirection: 'left' },
      ],
      colWidths: [1, 1, 1],
      rowHeights: [1],
    };

    expect(result.current.currentGrid).toEqual(F1_GRID);

    let ok = false;
    await act(async () => {
      ok = await result.current.actions.persistDraftAsync({
        positionId: project.id,
        grid: draftGrid,
        systemPackId: 'rock60',
        presetId: null,
        overallWidth: 1800,
        overallHeight: 1550,
      }, { persistOnly: true });
    });

    expect(ok).toBe(true);
    expect(onDesignComplete).toHaveBeenCalledWith(expect.objectContaining({
      persistOnly: true,
      grid: draftGrid,
      systemPackId: 'rock60',
      presetId: null,
    }));
    expect(result.current.currentGrid).toEqual(draftGrid);
    expect(result.current.activeTemplateId).toBeNull();
    expect(smartDrawMocks.generateComponentsFromGrid).toHaveBeenCalled();
    const calls = smartDrawMocks.generateComponentsFromGrid.mock.calls as unknown as Array<[
      unknown,
      WindowGrid,
      unknown,
      string | null,
      unknown,
    ]>;
    const call = calls[calls.length - 1];
    expect(call[1]).toEqual(draftGrid);
    expect(call[3]).toBe('rock60');
  });

  it('persistDraftAsync does not sync UI when pose identity changed during await', async () => {
    let resolveSave!: () => void;
    const onDesignComplete = vi.fn(() => new Promise<void>((done) => { resolveSave = done; }));
    const projectA = makeProject({ id: 'pose-a' });
    const projectB = makeProject({ id: 'pose-b', grid: F1_GRID, presetId: 'other' });
    const draftFromA: WindowGrid = {
      rows: 2,
      cols: 1,
      cells: [
        { id: 't', row: 0, col: 0, type: 'fixed' },
        { id: 'b', row: 1, col: 0, type: 'sliding', openingDirection: 'right' },
      ],
      colWidths: [1],
      rowHeights: [1, 1],
    };
    const { result, rerender } = renderHook(
      ({ project }) =>
        useEngineeringEngine({
          project,
          profiles: [],
          onDesignComplete,
        }),
      { initialProps: { project: projectA } },
    );

    let pending!: Promise<boolean>;
    act(() => {
      pending = result.current.actions.persistDraftAsync({
        positionId: 'pose-a',
        grid: draftFromA,
        systemPackId: 'rock60',
        presetId: 'custom-tpl',
        overallWidth: 1210,
        overallHeight: 1550,
      }, { persistOnly: true });
    });

    rerender({ project: projectB });
    resolveSave();
    let ok = false;
    await act(async () => {
      ok = await pending;
    });

    expect(ok).toBe(true);
    // Pose B's authoritative identity must remain — A's snapshot must not overwrite UI.
    expect(result.current.currentGrid).toEqual(F1_GRID);
    expect(result.current.activeTemplateId).toBe('other');
  });
});
