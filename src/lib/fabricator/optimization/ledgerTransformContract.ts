/**
 * P1 design-ledger physical-occurrence transform (client twin of SQL derive).
 *
 * Authority-bound fields only. Silent drop of border/calibration is forbidden —
 * policies must be explicit ('excluded' | 'included').
 */

export type BorderPolicy = 'excluded' | 'included';
export type CalibrationPolicy = 'excluded' | 'included';
export type MiterPolicy = 'none' | 'profile_spec_45';

export interface LedgerTransformPolicy {
  readonly borderPolicy: BorderPolicy;
  readonly calibrationPolicy: CalibrationPolicy;
  /** Applied only when saved angle is missing/null/non-finite — never when explicit 0. */
  readonly missingAngleDefaultDeg: number;
  readonly miterPolicy: MiterPolicy;
}

export interface PhysicalOccurrenceInput {
  readonly rawLengthMm: number;
  readonly occurrenceAllowanceMm: number;
  /** Required when policy.borderPolicy === 'included'; omit/undefined when excluded. */
  readonly borderExtraMm?: number;
  /** Required when policy.calibrationPolicy === 'included'; omit/undefined when excluded. */
  readonly calibrationDeltaMm?: number;
  readonly savedAngleDeg: number | null | undefined;
  readonly profileRequestsMiter45: boolean;
  readonly policy: LedgerTransformPolicy;
}

export interface PhysicalOccurrenceResult {
  readonly lengthMm: number;
  readonly angleDeg: number;
}

export class LedgerTransformError extends Error {
  constructor(
    readonly code:
      | 'INVALID_RAW_LENGTH'
      | 'INVALID_ALLOWANCE'
      | 'BORDER_REQUIRED'
      | 'CALIBRATION_REQUIRED'
      | 'INVALID_ANGLE_DEFAULT'
      | 'INVALID_POLICY'
      | 'COMPONENT_QUANTITY_AMBIGUOUS',
    message: string,
  ) {
    super(message);
    this.name = 'LedgerTransformError';
  }
}

/**
 * physicalLength = raw + occurrenceAllowance + borderExtra + calibrationDelta
 * with policies gating border/calibration terms (fail closed if included but missing).
 */
export function applyPhysicalOccurrenceTransform(
  input: PhysicalOccurrenceInput,
): PhysicalOccurrenceResult {
  const { policy } = input;
  if (!Number.isFinite(input.rawLengthMm) || input.rawLengthMm <= 0) {
    throw new LedgerTransformError('INVALID_RAW_LENGTH', 'raw length must be a positive finite mm value');
  }
  if (!Number.isFinite(input.occurrenceAllowanceMm) || input.occurrenceAllowanceMm < 0) {
    throw new LedgerTransformError('INVALID_ALLOWANCE', 'occurrenceAllowanceMm must be a finite non-negative mm value');
  }
  if (!Number.isFinite(policy.missingAngleDefaultDeg)) {
    throw new LedgerTransformError('INVALID_ANGLE_DEFAULT', 'missingAngleDefaultDeg must be finite');
  }

  // P1 interim: included policies are fail-closed (match SQL derive) until M-BORDER / M-CAL.
  if (policy.borderPolicy === 'included') {
    throw new LedgerTransformError(
      'BORDER_REQUIRED',
      'ledgerTransform borderPolicy=included is not implemented in P1',
    );
  }
  if (policy.calibrationPolicy === 'included') {
    throw new LedgerTransformError(
      'CALIBRATION_REQUIRED',
      'ledgerTransform calibrationPolicy=included is not implemented in P1',
    );
  }
  if (policy.borderPolicy !== 'excluded') {
    throw new LedgerTransformError('BORDER_REQUIRED', 'borderPolicy must be excluded or included');
  }
  if (policy.calibrationPolicy !== 'excluded') {
    throw new LedgerTransformError(
      'CALIBRATION_REQUIRED',
      'calibrationPolicy must be excluded or included',
    );
  }
  const border = 0;
  const calibration = 0;
  void input.borderExtraMm;
  void input.calibrationDeltaMm;

  const lengthMm =
    input.rawLengthMm + input.occurrenceAllowanceMm + border + calibration;

  let angleDeg: number;
  if (policy.miterPolicy === 'profile_spec_45' && input.profileRequestsMiter45) {
    angleDeg = 45;
  } else if (input.savedAngleDeg === null || input.savedAngleDeg === undefined) {
    angleDeg = policy.missingAngleDefaultDeg;
  } else if (!Number.isFinite(input.savedAngleDeg)) {
    angleDeg = policy.missingAngleDefaultDeg;
  } else {
    // Explicit 0 is valid.
    angleDeg = input.savedAngleDeg;
  }

  return { lengthMm, angleDeg };
}

/** P1 owner-authorized interim policy until M-BORDER / M-CAL docs land. */
export const P1_INTERIM_LEDGER_TRANSFORM_POLICY: LedgerTransformPolicy = Object.freeze({
  borderPolicy: 'excluded',
  calibrationPolicy: 'excluded',
  missingAngleDefaultDeg: 90,
  miterPolicy: 'profile_spec_45',
});
