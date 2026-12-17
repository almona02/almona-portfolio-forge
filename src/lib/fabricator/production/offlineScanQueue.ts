/**
 * FP-029 W2-D scaffolding — offline scan queue helpers.
 *
 * Unit-tested for duplicate-key collapse on enqueue/reload.
 * Does NOT constitute operator evidence; W2-D exit gate stays OPEN until a
 * real AR+EN operator run is recorded (same class as FP-028 P6.2 live gates).
 */

import { buildScanIdempotencyKey, type ScanCompletionTarget } from './scanIdempotency';

export type OfflineScanQueueItem = {
  barcode: string;
  stageId: string;
  toStatus: ScanCompletionTarget;
  queuedAt: string;
  idempotencyKey: string;
};

export type OfflineScanQueue = OfflineScanQueueItem[];

export function enqueueOfflineScan(
  queue: OfflineScanQueue,
  stageId: string,
  barcode: string,
  toStatus: ScanCompletionTarget = 'completed',
  queuedAt: string = new Date().toISOString(),
): OfflineScanQueue {
  const key = buildScanIdempotencyKey(stageId, barcode, toStatus);
  if (queue.some((q) => q.idempotencyKey === key)) return queue;
  return [
    ...queue,
    {
      barcode,
      stageId,
      toStatus,
      queuedAt,
      idempotencyKey: key,
    },
  ];
}

/** Reload recovery: re-normalize keys so duplicates collapse. */
export function recoverOfflineQueue(serialized: string): OfflineScanQueue {
  const parsed = JSON.parse(serialized) as OfflineScanQueue;
  const byKey = new Map<string, OfflineScanQueueItem>();
  for (const item of parsed) {
    const key = buildScanIdempotencyKey(item.stageId, item.barcode, item.toStatus);
    byKey.set(key, { ...item, idempotencyKey: key });
  }
  return Array.from(byKey.values()).sort((a, b) => a.idempotencyKey.localeCompare(b.idempotencyKey));
}

export function machinePassportHref(machineId: string, locale: 'en' | 'ar'): string {
  const base = `/fabricator/machines/${encodeURIComponent(machineId)}/passport`;
  return `${base}?lang=${locale}`;
}
