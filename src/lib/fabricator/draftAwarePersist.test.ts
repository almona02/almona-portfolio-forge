import { describe, expect, it, vi } from 'vitest';
import type { DraftingSaveSnapshot } from '@/components/fabricator/drafting/utils/extractDraftingSaveSnapshot';
import type { WindowGrid } from '@/types/fabricator';
import {
  persistDraftAwareDesign,
  resolveCtrlSPersistMode,
} from './draftAwarePersist';

const GRID_B: WindowGrid = {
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

function snapshot(overrides: Partial<DraftingSaveSnapshot> = {}): DraftingSaveSnapshot {
  return {
    positionId: 'pose-a',
    grid: GRID_B,
    systemPackId: 'rock60',
    presetId: null,
    overallWidth: 1800,
    overallHeight: 1400,
    ...overrides,
  };
}

describe('draftAwarePersist', () => {
  it('Ctrl+S in drafting is persist-only (no navigate / advance)', () => {
    expect(resolveCtrlSPersistMode('drafting')).toBe('persist-only');
    expect(resolveCtrlSPersistMode('smartdraw')).toBe('save-and-next');
  });

  it('drafting mode persists snapshot grid B via persistDraftAsync, not validateAsync', async () => {
    const persistDraftAsync = vi.fn().mockResolvedValue(true);
    const validateAsync = vi.fn().mockResolvedValue(true);
    const ok = await persistDraftAwareDesign({
      designMode: 'drafting',
      expectedPoseId: 'pose-a',
      getCurrentPoseId: () => 'pose-a',
      getSnapshot: async () => snapshot(),
      persistDraftAsync,
      validateAsync,
    });

    expect(ok).toBe(true);
    expect(persistDraftAsync).toHaveBeenCalledWith(snapshot(), { persistOnly: true });
    expect(validateAsync).not.toHaveBeenCalled();
  });

  it('smartdraw mode uses validateAsync only', async () => {
    const persistDraftAsync = vi.fn().mockResolvedValue(true);
    const validateAsync = vi.fn().mockResolvedValue(true);
    const ok = await persistDraftAwareDesign({
      designMode: 'smartdraw',
      expectedPoseId: 'pose-a',
      getCurrentPoseId: () => 'pose-a',
      getSnapshot: async () => snapshot(),
      persistDraftAsync,
      validateAsync,
    });
    expect(ok).toBe(true);
    expect(validateAsync).toHaveBeenCalledWith({ persistOnly: true });
    expect(persistDraftAsync).not.toHaveBeenCalled();
  });

  it('fails closed when pose changes during async snapshot extraction', async () => {
    let livePose = 'pose-a';
    const persistDraftAsync = vi.fn().mockResolvedValue(true);
    const ok = await persistDraftAwareDesign({
      designMode: 'drafting',
      expectedPoseId: 'pose-a',
      getCurrentPoseId: () => livePose,
      getSnapshot: async () => {
        livePose = 'pose-b';
        return snapshot({ positionId: 'pose-a' });
      },
      persistDraftAsync,
      validateAsync: vi.fn(),
    });
    expect(ok).toBe(false);
    expect(persistDraftAsync).not.toHaveBeenCalled();
  });

  it('fails closed when snapshot pose does not match expected pose', async () => {
    const persistDraftAsync = vi.fn().mockResolvedValue(true);
    const ok = await persistDraftAwareDesign({
      designMode: 'drafting',
      expectedPoseId: 'pose-a',
      getCurrentPoseId: () => 'pose-a',
      getSnapshot: async () => snapshot({ positionId: 'pose-other' }),
      persistDraftAsync,
      validateAsync: vi.fn(),
    });
    expect(ok).toBe(false);
    expect(persistDraftAsync).not.toHaveBeenCalled();
  });

  it('fails closed when snapshot provider is unregistered', async () => {
    const ok = await persistDraftAwareDesign({
      designMode: 'drafting',
      expectedPoseId: 'pose-a',
      getCurrentPoseId: () => 'pose-a',
      getSnapshot: null,
      persistDraftAsync: vi.fn(),
      validateAsync: vi.fn(),
    });
    expect(ok).toBe(false);
  });
});
