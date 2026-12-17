/**
 * W2-D code scaffolding unit tests — NOT operator evidence.
 * Exit gate remains OPEN until a live AR+EN operator run is recorded.
 */

import { describe, expect, it } from 'vitest';
import { buildScanIdempotencyKey, parseAlmonaProductBarcode } from './scanIdempotency';
import {
  enqueueOfflineScan,
  machinePassportHref,
  recoverOfflineQueue,
  type OfflineScanQueue,
} from './offlineScanQueue';
import enFabricator from '../../../../locales/en/fabricator.json';
import arFabricator from '../../../../locales/ar/fabricator.json';

describe('offlineScanQueue (W2-D scaffolding — operator exercise PENDING)', () => {
  it('queues offline scans once and recovers them after reload without duplicates', () => {
    let queue: OfflineScanQueue = [];
    queue = enqueueOfflineScan(queue, 'stage-1', 'ALMONA_piece_A', 'completed', '2026-12-12T12:00:00.000Z');
    queue = enqueueOfflineScan(queue, 'stage-1', 'ALMONA_piece_A', 'completed', '2026-12-12T12:00:00.000Z');
    queue = enqueueOfflineScan(queue, 'stage-1', 'ALMONA_piece_B', 'completed', '2026-12-12T12:00:00.000Z');
    expect(queue).toHaveLength(2);

    const recovered = recoverOfflineQueue(JSON.stringify(queue));
    expect(recovered).toHaveLength(2);
    expect(recovered.map((r) => r.idempotencyKey)).toEqual([
      'scan:stage-1:ALMONA_PIECE_A:completed',
      'scan:stage-1:ALMONA_PIECE_B:completed',
    ]);
  });

  it('collapses concurrent same-key scans deterministically', () => {
    const userA = buildScanIdempotencyKey('stage-9', 'CODE-42', 'completed');
    const userB = buildScanIdempotencyKey('stage-9', 'CODE-42', 'completed');
    expect(userA).toBe(userB);
    expect(buildScanIdempotencyKey('stage-8', 'CODE-42', 'completed')).not.toBe(userA);
  });

  it('builds locale-stable machine passport hrefs and parses product barcodes', () => {
    expect(parseAlmonaProductBarcode('ALMONA_aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee_R2')).toEqual({
      positionId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
      revision: 2,
    });
    expect(machinePassportHref('YILMAZ-DC421-01', 'ar')).toBe(
      '/fabricator/machines/YILMAZ-DC421-01/passport?lang=ar',
    );
  });

  it('references AR/EN operator copy from the locale layer (not inline literals)', () => {
    const en = enFabricator.kiosk.operator;
    const ar = arFabricator.kiosk.operator;
    expect(en.scan_success).toBeTruthy();
    expect(ar.scan_success).toBeTruthy();
    expect(en.scan_success).not.toEqual(ar.scan_success);
    expect(en.last_piece).toBeTruthy();
    expect(ar.last_piece).toBeTruthy();
    expect(en.offline_banner).toBeTruthy();
    expect(ar.offline_banner).toBeTruthy();
    expect(en.passport_link).toBeTruthy();
    expect(ar.passport_link).toBeTruthy();
  });
});
