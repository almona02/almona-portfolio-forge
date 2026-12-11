/**
 * Shared save-then-navigate contract for Fabricator Pro position switching.
 * Awaits persistence before changing pose; failures keep the operator on the current pose.
 */

export type SaveThenNavigateTarget =
  | { kind: 'pose'; poseId: string }
  | { kind: 'next' }
  | { kind: 'prev' }
  | { kind: 'add' };

export interface SaveThenNavigateOptions {
  /** Persist current design before navigating. Return false to abort. */
  save: () => Promise<boolean>;
  /** Resolve the destination pose id (or null when unavailable). */
  resolveTarget: (target: SaveThenNavigateTarget) => string | null | undefined;
  /** Perform navigation after a successful save (or when save was skipped). */
  navigate: (poseId: string) => void | Promise<void>;
  /** Optional: create a new pose instead of selecting an existing one. */
  addPose?: () => void | Promise<void>;
  /** When true, skip save and navigate immediately (explicit discard). */
  skipSave?: boolean;
}

let inFlight = false;

export function isSaveThenNavigateInFlight(): boolean {
  return inFlight;
}

/**
 * Await save (unless skipSave), then navigate. Concurrent calls are rejected.
 */
export async function saveThenNavigate(
  target: SaveThenNavigateTarget,
  options: SaveThenNavigateOptions,
): Promise<boolean> {
  if (inFlight) return false;
  inFlight = true;
  try {
    if (target.kind === 'add') {
      if (!options.skipSave) {
        const saved = await options.save();
        if (!saved) return false;
      }
      if (!options.addPose) return false;
      await options.addPose();
      return true;
    }

    const poseId = options.resolveTarget(target);
    if (!poseId) return false;

    if (!options.skipSave) {
      const saved = await options.save();
      if (!saved) return false;
    }

    await options.navigate(poseId);
    return true;
  } finally {
    inFlight = false;
  }
}
