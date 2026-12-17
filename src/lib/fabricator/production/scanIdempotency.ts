/**
 * FP-029 W2-A — Deterministic scan idempotency keys.
 *
 * A duplicate scan with the same stage + barcode + target status must collapse
 * onto one transition receipt and must not double-consume stock.
 */

export type ScanCompletionTarget = 'in_progress' | 'completed' | 'failed' | 'skipped';

/**
 * Build a stable idempotency key for a shop-floor barcode scan.
 * Format: scan:{stageId}:{normalizedCode}:{toStatus}
 */
export function buildScanIdempotencyKey(
  stageId: string,
  barcode: string,
  toStatus: ScanCompletionTarget,
): string {
  const stage = String(stageId ?? '').trim();
  const code = String(barcode ?? '').trim().toUpperCase().replace(/\s+/g, '');
  const status = String(toStatus ?? '').trim().toLowerCase();
  if (!stage) throw new Error('stageId is required for scan idempotency');
  if (!code) throw new Error('barcode is required for scan idempotency');
  if (!status) throw new Error('toStatus is required for scan idempotency');
  return `scan:${stage}:${code}:${status}`;
}

/** Parse ALMONA_{positionId}_R{revision} product QR / barcode. */
export function parseAlmonaProductBarcode(raw: string): {
  positionId: string;
  revision: number;
} | null {
  const text = String(raw ?? '').trim();
  const match = /^ALMONA_([0-9a-fA-F-]{36})_R(\d+)$/.exec(text);
  if (!match) return null;
  const revision = Number(match[2]);
  if (!Number.isInteger(revision) || revision < 1) return null;
  return { positionId: match[1], revision };
}
