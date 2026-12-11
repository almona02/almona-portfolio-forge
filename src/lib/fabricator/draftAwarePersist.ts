/**
 * Draft-aware persist orchestration for Engineering Bay.
 * Keeps pose-scoped snapshot extraction race-safe and independent of React flushes.
 */

import type { DraftingSaveSnapshot } from '@/components/fabricator/drafting/utils/extractDraftingSaveSnapshot';

export type DraftAwarePersistDeps = {
  designMode: 'smartdraw' | 'drafting';
  /** Pose id at the start of the save attempt. */
  expectedPoseId: string | null | undefined;
  /** Live pose id getter — rechecked after awaits. */
  getCurrentPoseId: () => string | null | undefined;
  getSnapshot: (() => Promise<DraftingSaveSnapshot | null>) | null | undefined;
  persistDraftAsync: (
    snapshot: DraftingSaveSnapshot,
    options?: { persistOnly?: boolean },
  ) => Promise<boolean>;
  validateAsync: (options?: { persistOnly?: boolean }) => Promise<boolean>;
};

/**
 * Ctrl+S in drafting persists only; SmartDraw keeps Save & Next.
 */
export function resolveCtrlSPersistMode(
  designMode: 'smartdraw' | 'drafting',
): 'persist-only' | 'save-and-next' {
  return designMode === 'drafting' ? 'persist-only' : 'save-and-next';
}

/**
 * Persist the active design. In drafting mode, transfer and await the drafting
 * snapshot before saving — never Engineering Bay's stale grid.
 */
export async function persistDraftAwareDesign(deps: DraftAwarePersistDeps): Promise<boolean> {
  if (deps.designMode !== 'drafting') {
    return deps.validateAsync({ persistOnly: true });
  }

  const expectedPoseId = deps.expectedPoseId ?? null;
  if (!expectedPoseId) return false;

  try {
    const provider = deps.getSnapshot;
    if (!provider) return false;
    const snapshot = await provider();
    if (!snapshot || snapshot.positionId !== expectedPoseId) return false;
    if ((deps.getCurrentPoseId() ?? null) !== expectedPoseId) return false;

    const ok = await deps.persistDraftAsync(snapshot, { persistOnly: true });
    if ((deps.getCurrentPoseId() ?? null) !== expectedPoseId) return false;
    return ok;
  } catch {
    return false;
  }
}
