import { describe, expect, it } from 'vitest';
import {
  buildScanIdempotencyKey,
  parseAlmonaProductBarcode,
} from './scanIdempotency';

describe('scanIdempotency (FP-029 W2-A)', () => {
  it('builds a stable key so duplicate scans collapse', () => {
    const a = buildScanIdempotencyKey('stage-1', ' almona_abc ', 'completed');
    const b = buildScanIdempotencyKey('stage-1', 'ALMONA_ABC', 'completed');
    expect(a).toBe(b);
    expect(a).toBe('scan:stage-1:ALMONA_ABC:completed');
  });

  it('differs when barcode or status differs', () => {
    const base = buildScanIdempotencyKey('stage-1', 'CODE-1', 'completed');
    expect(buildScanIdempotencyKey('stage-1', 'CODE-2', 'completed')).not.toBe(base);
    expect(buildScanIdempotencyKey('stage-1', 'CODE-1', 'failed')).not.toBe(base);
  });

  it('parses ALMONA product barcodes', () => {
    const parsed = parseAlmonaProductBarcode(
      'ALMONA_31000000-0000-4000-8000-000000000001_R7',
    );
    expect(parsed).toEqual({
      positionId: '31000000-0000-4000-8000-000000000001',
      revision: 7,
    });
  });

  it('rejects malformed barcodes', () => {
    expect(parseAlmonaProductBarcode('PANDA-50')).toBeNull();
    expect(parseAlmonaProductBarcode('ALMONA_not-a-uuid_R1')).toBeNull();
  });
});
