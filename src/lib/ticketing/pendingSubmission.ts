/**
 * Actor-scoped pending-submission idempotency key persistence.
 *
 * One key per logical submission, retained across page reload / network
 * interruption / timeout / retry within the same browser tab, and cleared only
 * on confirmed success or explicit abandonment. sessionStorage is used so the
 * key survives reload but is dropped when the tab closes (abandonment).
 *
 * Only an opaque UUID is stored — no ticket content or PII.
 */

import { newIdempotencyKey } from './TicketGovernanceService';

const PREFIX = 'as002b1:pending_submission:';

function storageKey(userId: string): string {
  return `${PREFIX}${userId}`;
}

/** Return the actor's pending submission key, generating one if none exists. */
export function acquireSubmissionKey(userId: string): string {
  const key = storageKey(userId);
  try {
    const existing = sessionStorage.getItem(key);
    if (existing) return existing;
    const fresh = newIdempotencyKey();
    sessionStorage.setItem(key, fresh);
    return fresh;
  } catch {
    // Storage unavailable (private mode/quota): still return a unique key.
    return newIdempotencyKey();
  }
}

/** Clear the pending key after confirmed success or explicit abandonment. */
export function clearSubmissionKey(userId: string): void {
  try {
    sessionStorage.removeItem(storageKey(userId));
  } catch {
    /* ignore */
  }
}
