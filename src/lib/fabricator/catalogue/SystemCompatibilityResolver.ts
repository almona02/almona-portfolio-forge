/**
 * FP-029 W1-A — Fail-closed system compatibility / pack completeness resolver.
 *
 * Incomplete packs and unsupported frame/sash/bead/hardware/glazing combinations
 * block. Never invent a generic fallback (preserves FP-028 A2).
 *
 * Wave 1 rework: catalogue identity can resolve, but manufacturing release stays
 * blocked while cutting evidence is pending_external_fixture / authority unavailable.
 */

import {
  assertWave1ManufacturingReleaseAllowed,
  getWave1ApprovedSystem,
  isWave1ApprovedSystemPack,
  type Wave1NominatedSystem,
} from './approvedWave1Systems';

export type CompatibilityCombination = {
  systemPackId: string;
  frameProfileId: string;
  sashProfileId: string;
  beadProfileId?: string | null;
  hardwareKitId?: string | null;
  glazingType?: string | null;
  packRevision?: number | null;
  priceRevision?: number | null;
  /** When true, require manufacturing authority (W1-E BLOCK if unavailable). */
  requireManufacturingAuthority?: boolean;
};

export type CompatibilityErrorCode =
  | 'INCOMPLETE_SYSTEM_PACK'
  | 'UNSUPPORTED_COMBINATION'
  | 'UNAPPROVED_SYSTEM'
  | 'MISSING_PRICE_REVISION'
  | 'MISSING_CATALOGUE_REVISION'
  | 'MANUFACTURING_AUTHORITY_UNAVAILABLE';

export class SystemCompatibilityError extends Error {
  readonly code: CompatibilityErrorCode;
  readonly systemPackId: string;

  constructor(code: CompatibilityErrorCode, systemPackId: string, message: string) {
    super(message);
    this.name = 'SystemCompatibilityError';
    this.code = code;
    this.systemPackId = systemPackId;
  }
}

export type CompatibilityOk = {
  ok: true;
  system: Wave1NominatedSystem;
  catalogueRevision: number;
  priceRevision: number | null;
  /** Always false for Wave 1 until genuine authority approval exists. */
  manufacturingReleaseAllowed: false;
  manufacturingBlockReason: string;
};

export type CompatibilityBlocked = {
  ok: false;
  code: CompatibilityErrorCode;
  reason: string;
  systemPackId: string;
};

export type CompatibilityResult = CompatibilityOk | CompatibilityBlocked;

/**
 * Resolve whether a frame/sash/bead/hardware/glazing combination matches the
 * nominated Wave 1 pack identity. Manufacturing release remains blocked.
 */
export function resolveSystemCompatibility(
  input: CompatibilityCombination,
): CompatibilityResult {
  const systemPackId = String(input.systemPackId ?? '').trim();
  if (!systemPackId) {
    return {
      ok: false,
      code: 'INCOMPLETE_SYSTEM_PACK',
      reason: 'systemPackId is required — incomplete packs fail closed.',
      systemPackId: '',
    };
  }

  if (!isWave1ApprovedSystemPack(systemPackId)) {
    return {
      ok: false,
      code: 'UNAPPROVED_SYSTEM',
      reason: `System pack "${systemPackId}" is not among the Wave 1 nominated systems — blocked.`,
      systemPackId,
    };
  }

  const system = getWave1ApprovedSystem(systemPackId)!;

  if (!input.frameProfileId || !input.sashProfileId) {
    return {
      ok: false,
      code: 'INCOMPLETE_SYSTEM_PACK',
      reason: `Pack "${systemPackId}" is incomplete — frame and sash profile ids are required.`,
      systemPackId,
    };
  }

  if (
    input.frameProfileId !== system.frameProfileId ||
    input.sashProfileId !== system.sashProfileId
  ) {
    return {
      ok: false,
      code: 'UNSUPPORTED_COMBINATION',
      reason:
        `Frame/sash (${input.frameProfileId}/${input.sashProfileId}) is not documented for ${systemPackId}.`,
      systemPackId,
    };
  }

  if (input.beadProfileId && input.beadProfileId !== system.beadProfileId) {
    return {
      ok: false,
      code: 'UNSUPPORTED_COMBINATION',
      reason: `Bead "${input.beadProfileId}" is not documented for ${systemPackId}.`,
      systemPackId,
    };
  }

  if (
    input.glazingType &&
    !system.documentedGlazingTypes.includes(input.glazingType)
  ) {
    return {
      ok: false,
      code: 'UNSUPPORTED_COMBINATION',
      reason: `Glazing "${input.glazingType}" is not documented for ${systemPackId}.`,
      systemPackId,
    };
  }

  if (
    input.hardwareKitId &&
    system.documentedHardwareKits.length > 0 &&
    !system.documentedHardwareKits.includes(input.hardwareKitId)
  ) {
    return {
      ok: false,
      code: 'UNSUPPORTED_COMBINATION',
      reason: `Hardware kit "${input.hardwareKitId}" is not documented for ${systemPackId}.`,
      systemPackId,
    };
  }

  const catalogueRevision =
    typeof input.packRevision === 'number' && input.packRevision >= 1
      ? input.packRevision
      : system.catalogueRevision;

  if (!(catalogueRevision >= 1)) {
    return {
      ok: false,
      code: 'MISSING_CATALOGUE_REVISION',
      reason: `Catalogue revision missing for ${systemPackId}.`,
      systemPackId,
    };
  }

  // Price revision: required only when the pack has dated evidence.
  let priceRevision: number | null = system.priceRevision;
  if (typeof input.priceRevision === 'number' && input.priceRevision >= 1) {
    priceRevision = input.priceRevision;
  }
  if (system.priceEvidence === 'evidence_backed' && !(priceRevision != null && priceRevision >= 1)) {
    return {
      ok: false,
      code: 'MISSING_PRICE_REVISION',
      reason: `Price revision missing for ${systemPackId}.`,
      systemPackId,
    };
  }

  const manufacturingBlockReason =
    `W1-E BLOCK: manufacturing authority unavailable for "${systemPackId}" ` +
    `(cutting evidence=${system.cuttingEvidence}).`;

  if (input.requireManufacturingAuthority) {
    return {
      ok: false,
      code: 'MANUFACTURING_AUTHORITY_UNAVAILABLE',
      reason: manufacturingBlockReason,
      systemPackId,
    };
  }

  return {
    ok: true,
    system,
    catalogueRevision,
    priceRevision,
    manufacturingReleaseAllowed: false,
    manufacturingBlockReason,
  };
}

/** Throw on blocked combinations — for production callers that must fail closed. */
export function assertSystemCompatibility(input: CompatibilityCombination): CompatibilityOk {
  const result = resolveSystemCompatibility({
    ...input,
    requireManufacturingAuthority: input.requireManufacturingAuthority ?? false,
  });
  if (!result.ok) {
    throw new SystemCompatibilityError(result.code, result.systemPackId, result.reason);
  }
  return result;
}

/** Explicit manufacturing release gate (always blocks Wave 1 until genuine approval). */
export function assertManufacturingRelease(systemPackId: string): never {
  assertWave1ManufacturingReleaseAllowed(systemPackId);
}
