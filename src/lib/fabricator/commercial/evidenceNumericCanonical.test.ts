import { describe, expect, it } from 'vitest';
import {
  canonicalizeEvidenceAngleDeg,
  canonicalizeEvidenceLengthMm,
  evidenceCutKey,
} from './evidenceNumericCanonical';

describe('evidenceNumericCanonical', () => {
  it('rounds half away from zero to 3dp', () => {
    expect(canonicalizeEvidenceLengthMm(1503.0004)).toBe('1503.000');
    expect(canonicalizeEvidenceLengthMm(1503.0005)).toBe('1503.001');
    expect(canonicalizeEvidenceLengthMm(-1503.0005)).toBe('-1503.001');
  });

  it('diverges from raw toFixed(3) at halfway boundaries used by occurrenceKey', () => {
    // Float 1400.0145 can stringify via toFixed as 1400.014; half-away must be 1400.015.
    expect(Number(1400.0145).toFixed(3)).toBe('1400.014');
    expect(canonicalizeEvidenceLengthMm(1400.0145)).toBe('1400.015');
    expect(canonicalizeEvidenceLengthMm(1400.015)).toBe('1400.015');
  });

  it('formats integer angles without noise', () => {
    expect(canonicalizeEvidenceAngleDeg(45)).toBe('45');
    expect(canonicalizeEvidenceAngleDeg(0)).toBe('0');
  });

  it('builds multiset cut keys', () => {
    expect(
      evidenceCutKey({ cutId: 'frame_top:0', profileId: 'PS-FRAME', length: 1503, angle: 45 }),
    ).toBe('frame_top:0:PS-FRAME:1503.000:45');
  });
});
