import { describe, expect, it } from 'vitest';
import {
  applyPhysicalOccurrenceTransform,
  LedgerTransformError,
  P1_INTERIM_LEDGER_TRANSFORM_POLICY,
} from './ledgerTransformContract';

describe('ledgerTransformContract (P1)', () => {
  it('adds occurrence allowance with border/calibration excluded', () => {
    const result = applyPhysicalOccurrenceTransform({
      rawLengthMm: 1500,
      occurrenceAllowanceMm: 3,
      borderExtraMm: 5,
      calibrationDeltaMm: 1,
      savedAngleDeg: 45,
      profileRequestsMiter45: false,
      policy: P1_INTERIM_LEDGER_TRANSFORM_POLICY,
    });
    expect(result).toEqual({ lengthMm: 1503, angleDeg: 45 });
  });

  it('preserves explicit angle 0 and defaults missing angles to 90', () => {
    const zero = applyPhysicalOccurrenceTransform({
      rawLengthMm: 1000,
      occurrenceAllowanceMm: 0,
      borderExtraMm: 0,
      calibrationDeltaMm: 0,
      savedAngleDeg: 0,
      profileRequestsMiter45: false,
      policy: P1_INTERIM_LEDGER_TRANSFORM_POLICY,
    });
    expect(zero.angleDeg).toBe(0);

    const missing = applyPhysicalOccurrenceTransform({
      rawLengthMm: 1000,
      occurrenceAllowanceMm: 0,
      borderExtraMm: 0,
      calibrationDeltaMm: 0,
      savedAngleDeg: undefined,
      profileRequestsMiter45: false,
      policy: P1_INTERIM_LEDGER_TRANSFORM_POLICY,
    });
    expect(missing.angleDeg).toBe(90);
  });

  it('overrides to 45 when miter policy and profile request miter', () => {
    const result = applyPhysicalOccurrenceTransform({
      rawLengthMm: 1000,
      occurrenceAllowanceMm: 1,
      borderExtraMm: 0,
      calibrationDeltaMm: 0,
      savedAngleDeg: 30,
      profileRequestsMiter45: true,
      policy: P1_INTERIM_LEDGER_TRANSFORM_POLICY,
    });
    expect(result.angleDeg).toBe(45);
  });

  it('fails closed on included border/calibration policies in P1', () => {
    expect(() =>
      applyPhysicalOccurrenceTransform({
        rawLengthMm: 1000,
        occurrenceAllowanceMm: 1,
        borderExtraMm: 5,
        calibrationDeltaMm: 0,
        savedAngleDeg: 90,
        profileRequestsMiter45: false,
        policy: {
          ...P1_INTERIM_LEDGER_TRANSFORM_POLICY,
          borderPolicy: 'included',
        },
      }),
    ).toThrowError(LedgerTransformError);

    expect(() =>
      applyPhysicalOccurrenceTransform({
        rawLengthMm: 1000,
        occurrenceAllowanceMm: 1,
        savedAngleDeg: 90,
        profileRequestsMiter45: false,
        policy: {
          ...P1_INTERIM_LEDGER_TRANSFORM_POLICY,
          calibrationPolicy: 'included',
        },
      }),
    ).toThrowError(LedgerTransformError);
  });
});
