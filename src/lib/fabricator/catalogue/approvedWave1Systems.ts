/**
 * FP-029 W1-E — The two Wave 1 nominated systems (1 aluminium, 1 UPVC).
 *
 * Pack/price evidence is wired from real sources:
 *   - CALUMINIUM_PS_PACK + CALUMINIUM_PS_PRICING_EVIDENCE (dated EGP)
 *   - KOMPEN_60_ECO (real profile ids KOMPEN-60-*)
 *
 * Manufacturing authority (kerf/trim/cut allowances) is NOT approved —
 * supplier fixtures are pending_external_fixture. Release must BLOCK until
 * a genuine admin approval exists. Do not invent sawKerfMm / trimCutMm.
 */

export type Wave1EvidenceStatus =
  | 'evidence_backed'
  | 'pending_external_fixture'
  | 'unavailable';

export type Wave1NominatedSystem = {
  /** Canonical system_pack_id used by authority / BOM / quotes. */
  systemPackId: string;
  materialFamily: 'aluminium' | 'upvc';
  label: string;
  frameProfileId: string;
  sashProfileId: string;
  beadProfileId: string;
  /** Glazing types documented for this pack (catalogue identity). */
  documentedGlazingTypes: readonly string[];
  /** Hardware kit ids documented for this pack (may be empty). */
  documentedHardwareKits: readonly string[];
  catalogueRevision: number;
  /** Null when no dated price schedule exists in-repo. */
  priceRevision: number | null;
  currency: 'EGP';
  packEvidence: Wave1EvidenceStatus;
  priceEvidence: Wave1EvidenceStatus;
  /** Cutting kerf/trim/allowances — never 'approved' without supplier fixture. */
  cuttingEvidence: Wave1EvidenceStatus;
  /**
   * Manufacturing authority row status. Wave 1 rework: unavailable by design
   * until genuine approval (W1-E BLOCK).
   */
  manufacturingAuthorityStatus: 'unavailable';
  packSourceUri: string;
  priceSourceUri: string | null;
};

/** Aluminium Wave 1 system — CALUMINIUM PS. */
export const WAVE1_ALUMINIUM: Wave1NominatedSystem = Object.freeze({
  systemPackId: 'caluminium-ps',
  materialFamily: 'aluminium',
  label: 'CALUMINIUM PS',
  frameProfileId: 'PS-6601-FRAME',
  sashProfileId: 'PS-5600-SASH',
  beadProfileId: 'PS-6601-BEAD',
  documentedGlazingTypes: Object.freeze(['6mm Clear', '24mm IGU 6/12/6']),
  documentedHardwareKits: Object.freeze(['kit-caluminium-ps-standard']),
  catalogueRevision: 1,
  priceRevision: 1,
  currency: 'EGP',
  packEvidence: 'evidence_backed',
  priceEvidence: 'evidence_backed',
  cuttingEvidence: 'pending_external_fixture',
  manufacturingAuthorityStatus: 'unavailable',
  packSourceUri: 'src/data/profileSystems/egyptian/caluminium/ps.ts',
  priceSourceUri: 'src/data/profileSystems/egyptian/caluminium/psPricingEvidence.ts',
});

/** UPVC Wave 1 system — Kompen 60 Eco (real KOMPEN-60-* profile ids). */
export const WAVE1_UPVC: Wave1NominatedSystem = Object.freeze({
  systemPackId: 'kompen_60_eco',
  materialFamily: 'upvc',
  label: 'Kompen 60 Eco',
  frameProfileId: 'KOMPEN-60-FRAME',
  sashProfileId: 'KOMPEN-60-SASH',
  beadProfileId: 'KOMPEN-60-GLAZING-BEAD-DOUBLE',
  documentedGlazingTypes: Object.freeze(['24mm IGU 4/16/4']),
  documentedHardwareKits: Object.freeze([]),
  catalogueRevision: 1,
  priceRevision: null, // no dated supplier price schedule in-repo
  currency: 'EGP',
  packEvidence: 'evidence_backed',
  priceEvidence: 'pending_external_fixture',
  cuttingEvidence: 'pending_external_fixture',
  manufacturingAuthorityStatus: 'unavailable',
  packSourceUri: 'src/data/upvc-systems.ts',
  priceSourceUri: null,
});

/** @deprecated Use WAVE1_NOMINATED_SYSTEMS — systems are nominated, not manufacturing-approved. */
export type Wave1ApprovedSystem = Wave1NominatedSystem;

export const WAVE1_NOMINATED_SYSTEMS: readonly Wave1NominatedSystem[] = Object.freeze([
  WAVE1_ALUMINIUM,
  WAVE1_UPVC,
]);

/** @deprecated alias */
export const WAVE1_APPROVED_SYSTEMS = WAVE1_NOMINATED_SYSTEMS;

export function isWave1ApprovedSystemPack(systemPackId: string | null | undefined): boolean {
  if (!systemPackId) return false;
  return WAVE1_NOMINATED_SYSTEMS.some((s) => s.systemPackId === systemPackId);
}

export function getWave1ApprovedSystem(
  systemPackId: string | null | undefined,
): Wave1NominatedSystem | null {
  if (!systemPackId) return null;
  return WAVE1_NOMINATED_SYSTEMS.find((s) => s.systemPackId === systemPackId) ?? null;
}

/**
 * W1-E BLOCK: manufacturing release requires genuine authority approval.
 * Always throws for Wave 1 nominated systems until that approval exists.
 */
export function assertWave1ManufacturingReleaseAllowed(
  systemPackId: string | null | undefined,
): never {
  const system = getWave1ApprovedSystem(systemPackId);
  const id = system?.systemPackId ?? String(systemPackId ?? '');
  throw new Error(
    `W1-E BLOCK: manufacturing authority unavailable for "${id}" — ` +
      `cutting kerf/trim remain pending_external_fixture; no genuine approval exists.`,
  );
}
