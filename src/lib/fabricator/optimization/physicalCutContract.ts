import type { Cut, Profile, WindowUnit } from '@/types/fabricator';
import {
  applyPhysicalOccurrenceTransform,
  LedgerTransformError,
  P1_INTERIM_LEDGER_TRANSFORM_POLICY,
  type LedgerTransformPolicy,
} from './ledgerTransformContract';

/**
 * Pose quantity multiplies the physical cut multiset (same `componentId:index`
 * identity repeated N times), matching `derive_required_cuts_from_position` and
 * `requiredCutsFromBom(..., poseQuantity)`. AICS-001: apply quantity exactly once
 * on the demand side — never invent copy-suffixed cutIds; never derive required
 * identities from solver placements.
 *
 * F8: client may skip incomplete components locally; server raises on the same
 * defects — local-pass-then-server-reject only, never silent accept of a thin ledger.
 */
export function poseQuantityOf(unit: Pick<WindowUnit, 'quantity'> | null | undefined): number {
  const quantity = unit?.quantity ?? 1;
  if (!Number.isSafeInteger(quantity) || quantity < 1) {
    throw new Error('Pose quantity must be a positive integer.');
  }
  return quantity;
}

export interface PhysicalCutAuthorityBinding {
  /** Approved occurrence allowance from authority profiles — required. */
  readonly occurrenceAllowanceMm: number;
  readonly policy?: LedgerTransformPolicy;
  /** Only used when policy.borderPolicy === 'included'. */
  readonly borderExtraMm?: number;
  /** Only used when policy.calibrationPolicy === 'included'. */
  readonly calibrationDeltaMm?: number;
}

function profileRequestsMiter45(profile: Profile): boolean {
  const specs = profile.specifications || {};
  return specs.cuttingType === 'miter_45' || specs.optimizedFor45Degree === true;
}

function policyFromProfile(profile: Profile): LedgerTransformPolicy | undefined {
  const raw = (profile.specifications as { ledgerTransform?: LedgerTransformPolicy } | undefined)
    ?.ledgerTransform;
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'object') {
    throw new LedgerTransformError(
      'INVALID_POLICY',
      `profile ${profile.id} has a malformed ledgerTransform stamp`,
    );
  }
  if (
    (raw.borderPolicy !== 'excluded' && raw.borderPolicy !== 'included') ||
    (raw.calibrationPolicy !== 'excluded' && raw.calibrationPolicy !== 'included') ||
    (raw.miterPolicy !== 'none' && raw.miterPolicy !== 'profile_spec_45') ||
    !Number.isFinite(raw.missingAngleDefaultDeg)
  ) {
    throw new LedgerTransformError(
      'INVALID_POLICY',
      `profile ${profile.id} has an invalid stamped ledgerTransform`,
    );
  }
  return raw;
}

/**
 * Resolve authority-stamped occurrence allowance on the profile, else binding.
 * Prefer stamped authority fields; catalogue cuttingAllowance is last-resort for
 * local design/BOM preview only (production solver stamps via solverInputs).
 */
export function resolveOccurrenceAllowanceMm(
  profile: Profile,
  binding?: PhysicalCutAuthorityBinding,
): number {
  if (binding && Number.isFinite(binding.occurrenceAllowanceMm)) {
    return binding.occurrenceAllowanceMm;
  }
  const stamped = (profile as Profile & { occurrenceAllowanceMm?: number }).occurrenceAllowanceMm;
  if (Number.isFinite(stamped) && (stamped as number) >= 0) {
    return stamped as number;
  }
  if (Number.isFinite(profile.cuttingAllowance) && profile.cuttingAllowance >= 0) {
    return profile.cuttingAllowance;
  }
  throw new LedgerTransformError(
    'INVALID_ALLOWANCE',
    `occurrenceAllowanceMm missing for profile ${profile.id}`,
  );
}

/** One physical occurrence, shared by the solver and its acceptance gate. */
export function physicalCutForOccurrence(
  component: WindowUnit['components'][number],
  index: number,
  profile: Profile,
  systemPackId?: string,
  binding?: PhysicalCutAuthorityBinding,
): Cut {
  void systemPackId; // pack id retained for call-site compatibility
  const policy =
    binding?.policy ?? policyFromProfile(profile) ?? P1_INTERIM_LEDGER_TRANSFORM_POLICY;
  const occurrenceAllowanceMm = resolveOccurrenceAllowanceMm(profile, binding);
  const raw = component.cuttingLengths[index];
  const savedAngle = component.angles?.[index];

  const { lengthMm, angleDeg } = applyPhysicalOccurrenceTransform({
    rawLengthMm: raw,
    occurrenceAllowanceMm,
    borderExtraMm: binding?.borderExtraMm,
    calibrationDeltaMm: binding?.calibrationDeltaMm,
    savedAngleDeg: savedAngle,
    profileRequestsMiter45: profileRequestsMiter45(profile),
    policy,
  });

  return {
    length: lengthMm,
    angle: angleDeg,
    componentId: component.id,
    cutId: `${component.id}:${index}`,
    occurrenceIndex: index,
    componentType: profile.specifications?.profileRole || component.type,
    waste: occurrenceAllowanceMm,
  };
}

/**
 * Expand the saved design ledger by pose quantity. Copies share cut identity
 * (`componentId:index`) so evidence reconciliation stays a multiset match.
 *
 * component.quantity must be 1 (P1); otherwise ambiguous vs cuttingLengths authors.
 */
export function expandPhysicalCutsForPoseQuantity(
  components: readonly WindowUnit['components'][number][],
  poseQuantity: number,
  systemPackId?: string,
  bindingByProfileId?: ReadonlyMap<string, PhysicalCutAuthorityBinding>,
): Cut[] {
  const quantity = poseQuantityOf({ quantity: poseQuantity });
  const cuts: Cut[] = [];
  for (const component of components) {
    // F8 skip-vs-strict: local skip only; server raises on same defects.
    if (!component.profile?.id || !component.cuttingLengths?.length) continue;
    const cQty = component.quantity ?? 1;
    if (!Number.isSafeInteger(cQty) || cQty !== 1) {
      throw new LedgerTransformError(
        'COMPONENT_QUANTITY_AMBIGUOUS',
        `component ${component.id} quantity ${String(component.quantity)} is ambiguous; P1 requires quantity === 1`,
      );
    }
    const binding = bindingByProfileId?.get(component.profile.id);
    for (let copy = 0; copy < quantity; copy += 1) {
      component.cuttingLengths.forEach((_, index) => {
        cuts.push(
          physicalCutForOccurrence(component, index, component.profile, systemPackId, binding),
        );
      });
    }
  }
  return cuts;
}
