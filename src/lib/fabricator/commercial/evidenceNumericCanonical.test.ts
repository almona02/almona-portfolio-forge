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
