/**
 * FP-DXF-002 / CLOSE — Interactive recognition session state.
 * Discovery, selection, confirmation, and manufacturing authority remain distinct.
 */

import type { Profile, SystemPack } from '@/types/fabricator';
import {
  decideContourAcceptance,
  type ContourAcceptanceDecision,
  type DxfExtractResponse,
  type DxfProfileCandidate,
} from '@/lib/fabricator/dxf/dxfContourBridge';
import {
  validateProfileContour,
  type ProfileContourGeometry,
} from '@/lib/3d/profileContourGeometry';
import { fingerprintPackProfileGeometry } from '@/lib/fabricator/studio/studioEngineeringBinding';
import { commitWorkshopEngineeringRevision } from '@/lib/fabricator/studio/workshopPackHistory';
import type { ProfileRole } from '@/components/fabricator/smartscan/RoleTagger';

export type RecognitionPhase =
  | 'empty'
  | 'needs_units'
  | 'discovered'
  | 'selected'
  | 'confirmed'
  | 'saved'
  | 'blocked';

export type DatumMm = { x: number; y: number; description: string };

export type ConfirmationBinding = {
  sourceSha256: string;
  sourceFilename: string | null;
  unitToMmFactor: number;
  unitDeclaration: string | null;
  candidateId: string;
  candidateFingerprint: string;
  datum: DatumMm;
  orientation: 'local_xy_extrude_z';
  profileRole: ProfileRole | string;
  /** Extraction scope identity at confirmation time. */
  scopeFingerprint: string;
  /** Contour digest after datum transform (not a substitute for re-validation at save). */
  contourFingerprint: string;
};

export type DxfRecognitionSession = {
  phase: RecognitionPhase;
  extract: DxfExtractResponse | null;
  selectedCandidateId: string | null;
  visibleLayers: Record<string, boolean>;
  datum: DatumMm;
  orientation: 'local_xy_extrude_z';
  profileRole: ProfileRole | string;
  confirmation: ConfirmationBinding | null;
  lastDecision: ContourAcceptanceDecision | null;
  lastValidationMessage: string | null;
  lastSaveRevision: number | null;
  lastSaveFingerprint: string | null;
};

/** Supported absolute coordinate magnitude after transform (mm). */
export const MAX_ABS_COORD_MM = 1_000_000;

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function parseDatumCoordinate(raw: unknown): { ok: true; value: number } | { ok: false; reason: string } {
  if (raw === null || raw === undefined) {
    return { ok: false, reason: 'datum_missing' };
  }
  if (typeof raw === 'boolean') {
    return { ok: false, reason: 'datum_unsupported_type_bool' };
  }
  if (typeof raw === 'string') {
    const text = raw.trim();
    if (text === '') return { ok: false, reason: 'datum_empty_string' };
    const n = Number(text);
    if (!Number.isFinite(n)) return { ok: false, reason: 'datum_non_numeric' };
    return { ok: true, value: n };
  }
  if (typeof raw !== 'number') {
    return { ok: false, reason: 'datum_unsupported_type' };
  }
  if (Number.isNaN(raw)) return { ok: false, reason: 'datum_nan' };
  if (!Number.isFinite(raw)) return { ok: false, reason: 'datum_infinity' };
  return { ok: true, value: raw };
}

export function validateDatumMm(
  datum: Partial<DatumMm> | null | undefined,
): { ok: true; datum: DatumMm } | { ok: false; reason: string } {
  if (!datum || typeof datum !== 'object') {
    return { ok: false, reason: 'datum_missing' };
  }
  const x = parseDatumCoordinate(datum.x);
  if (!x.ok) return { ok: false, reason: `datum_x_${x.reason}` };
  const y = parseDatumCoordinate(datum.y);
  if (!y.ok) return { ok: false, reason: `datum_y_${y.reason}` };
  if (Math.abs(x.value) > MAX_ABS_COORD_MM || Math.abs(y.value) > MAX_ABS_COORD_MM) {
    return { ok: false, reason: 'datum_out_of_bounds' };
  }
  return {
    ok: true,
    datum: {
      x: x.value,
      y: y.value,
      description:
        typeof datum.description === 'string' && datum.description.trim()
          ? datum.description
          : 'operator datum (mm)',
    },
  };
}

export function scopeFingerprint(extract: DxfExtractResponse | null | undefined): string {
  const scope = extract?.scope;
  return JSON.stringify({
    layers: scope?.include_layers ?? null,
    handles: scope?.include_handles ?? null,
    notes: scope?.notes ?? [],
    unit: extract?.unit_to_mm_factor ?? null,
    sha: extract?.source_sha256 ?? null,
  });
}

export function candidateFingerprint(candidate: DxfProfileCandidate): string {
  const payload = JSON.stringify({
    id: candidate.candidate_id,
    bbox: candidate.bbox_mm,
    net: candidate.net_area_mm2,
    outer: candidate.outer.points_mm,
    cavities: candidate.cavities.map((c) => c.points_mm),
  });
  let h = 2166136261;
  for (let i = 0; i < payload.length; i++) {
    h ^= payload.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `cfp_${(h >>> 0).toString(16)}`;
}

export function contourFingerprint(contour: ProfileContourGeometry): string {
  const payload = JSON.stringify({
    outer: contour.outer,
    cavities: contour.cavities,
    datum: contour.datum,
    orientation: contour.orientation,
  });
  let h = 2166136261;
  for (let i = 0; i < payload.length; i++) {
    h ^= payload.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `tfp_${(h >>> 0).toString(16)}`;
}

export function coordsFiniteAndBounded(
  points: Array<{ x: number; y: number }>,
  maxAbs = MAX_ABS_COORD_MM,
): boolean {
  return points.every(
    (p) =>
      isFiniteNumber(p.x) &&
      isFiniteNumber(p.y) &&
      Math.abs(p.x) <= maxAbs &&
      Math.abs(p.y) <= maxAbs,
  );
}

/**
 * Translate candidate rings so AABB min corner lands on datum.
 * Returns null when inputs or outputs are non-finite / out of bounds.
 */
export function translateCandidateToDatum(
  candidate: DxfProfileCandidate,
  datum: DatumMm,
): {
  ok: true;
  contour: ProfileContourGeometry;
  dx: number;
  dy: number;
} | {
  ok: false;
  reason: string;
} {
  const datumCheck = validateDatumMm(datum);
  if (!datumCheck.ok) return { ok: false, reason: datumCheck.reason };

  const xs = candidate.outer.points_mm.map((p) => p.x);
  const ys = candidate.outer.points_mm.map((p) => p.y);
  if (!xs.every(isFiniteNumber) || !ys.every(isFiniteNumber) || xs.length < 3) {
    return { ok: false, reason: 'source_contour_non_finite' };
  }
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  if (!isFiniteNumber(minX) || !isFiniteNumber(minY)) {
    return { ok: false, reason: 'source_bbox_non_finite' };
  }
  const dx = datumCheck.datum.x - minX;
  const dy = datumCheck.datum.y - minY;
  if (!isFiniteNumber(dx) || !isFiniteNumber(dy)) {
    return { ok: false, reason: 'transform_delta_non_finite' };
  }

  const outer = candidate.outer.points_mm.map((p) => ({ x: p.x + dx, y: p.y + dy }));
  const cavities = candidate.cavities.map((c) =>
    c.points_mm.map((p) => ({ x: p.x + dx, y: p.y + dy })),
  );
  if (!coordsFiniteAndBounded(outer) || cavities.some((ring) => !coordsFiniteAndBounded(ring))) {
    return { ok: false, reason: 'transformed_coords_non_finite_or_oob' };
  }

  const contour: ProfileContourGeometry = {
    units: 'mm',
    outer,
    cavities,
    datum: { ...datumCheck.datum },
    orientation: 'local_xy_extrude_z',
    revision: `dxf-${candidate.candidate_id}`,
    provenance: {
      kind: 'source_file_geometry',
      label: 'DXF extraction — design/simulation only; not manufacturing approval',
      sourceDocumentRevision: null,
      manufacturer: null,
      systemId: null,
      profileId: candidate.candidate_id,
    },
    representation: 'contour_derived',
  };
  return { ok: true, contour, dx, dy };
}

export function createEmptyRecognitionSession(): DxfRecognitionSession {
  return {
    phase: 'empty',
    extract: null,
    selectedCandidateId: null,
    visibleLayers: {},
    datum: { x: 0, y: 0, description: 'unset' },
    orientation: 'local_xy_extrude_z',
    profileRole: 'frame',
    confirmation: null,
    lastDecision: null,
    lastValidationMessage: null,
    lastSaveRevision: null,
    lastSaveFingerprint: null,
  };
}

export function sessionFromExtract(extract: DxfExtractResponse): DxfRecognitionSession {
  const layers = Object.keys(extract.inventory?.layers ?? {});
  const visibleLayers: Record<string, boolean> = {};
  for (const layer of layers) visibleLayers[layer] = true;

  let phase: RecognitionPhase = 'discovered';
  if (extract.status === 'needs_unit_confirmation') phase = 'needs_units';
  else if (extract.status !== 'success') phase = 'blocked';
  // Blocking diagnostics remain on the extract for the confirm gate; discovery stays "discovered".

  return {
    ...createEmptyRecognitionSession(),
    phase,
    extract,
    visibleLayers,
  };
}

export function getSelectedCandidate(
  session: DxfRecognitionSession,
): DxfProfileCandidate | null {
  const id = session.selectedCandidateId;
  if (!id || !session.extract?.candidates) return null;
  return session.extract.candidates.find((c) => c.candidate_id === id) ?? null;
}

/** True only when selectedCandidateId is set and present on the current extract. */
export function selectionBelongsToCurrentExtract(session: DxfRecognitionSession): boolean {
  return getSelectedCandidate(session) != null;
}

export function selectCandidate(
  session: DxfRecognitionSession,
  candidateId: string | null,
): DxfRecognitionSession {
  const next: DxfRecognitionSession = {
    ...session,
    selectedCandidateId: candidateId,
    confirmation: null,
    lastDecision: null,
    lastValidationMessage: null,
    phase: candidateId ? 'selected' : 'discovered',
  };
  const cand = getSelectedCandidate(next);
  if (cand) {
    next.datum = {
      x: Math.min(...cand.outer.points_mm.map((p) => p.x)),
      y: Math.min(...cand.outer.points_mm.map((p) => p.y)),
      description: 'DXF outer AABB minimum corner (mm)',
    };
  }
  // If id does not belong to current extract, keep discovered with clear message path.
  if (candidateId && !cand) {
    next.phase = 'discovered';
    next.selectedCandidateId = null;
    next.lastValidationMessage = 'selected_candidate_not_in_current_extract';
  }
  return next;
}

export function setSessionLayers(
  session: DxfRecognitionSession,
  visibleLayers: Record<string, boolean>,
): DxfRecognitionSession {
  return { ...session, visibleLayers };
}

export function setSessionDatum(
  session: DxfRecognitionSession,
  datum: DatumMm,
): DxfRecognitionSession {
  return {
    ...session,
    datum,
    confirmation: null,
    lastDecision: null,
    lastValidationMessage: null,
    phase: session.selectedCandidateId ? 'selected' : session.phase,
  };
}

export function setSessionRole(
  session: DxfRecognitionSession,
  profileRole: ProfileRole | string,
): DxfRecognitionSession {
  return {
    ...session,
    profileRole,
    confirmation: null,
    lastDecision: null,
    lastValidationMessage: null,
    phase: session.selectedCandidateId ? 'selected' : session.phase,
  };
}

export function isConfirmationStale(session: DxfRecognitionSession): boolean {
  if (!session.confirmation || !session.extract) return true;
  const cand = getSelectedCandidate(session);
  if (!cand) return true;
  const c = session.confirmation;
  return (
    c.sourceSha256 !== session.extract.source_sha256 ||
    c.unitToMmFactor !== Number(session.extract.unit_to_mm_factor) ||
    c.candidateId !== cand.candidate_id ||
    c.candidateFingerprint !== candidateFingerprint(cand) ||
    c.scopeFingerprint !== scopeFingerprint(session.extract) ||
    c.datum.x !== session.datum.x ||
    c.datum.y !== session.datum.y ||
    c.orientation !== session.orientation ||
    c.profileRole !== session.profileRole
  );
}

function rejectConfirm(
  session: DxfRecognitionSession,
  reason: string,
  decision?: ContourAcceptanceDecision,
): { session: DxfRecognitionSession; decision: ContourAcceptanceDecision } {
  const pending: ContourAcceptanceDecision = decision ?? {
    accepted: false,
    reason,
    profile: {
      id: 'pending',
      name: 'pending',
      material: 'aluminum',
      width: 0,
      height: 0,
      color: '#000',
      costPerMeter: 0,
      cuttingAllowance: 0,
      stockQuantity: 0,
      minStockLevel: 0,
      supplier: 'dxf',
      profileRole: 'frame',
      specifications: {
        manufacturingAuthorityStatus: 'unavailable',
        dxfCommercialQualification: 'blocked',
        dxfContourPendingOperatorReview: true,
      },
    },
    validationOk: false,
    validationCode: reason,
    pendingOperatorReview: true,
    blockingDiagnostics: [],
  };
  return {
    session: {
      ...session,
      confirmation: null,
      lastDecision: pending,
      lastValidationMessage: reason,
      phase: reason.includes('blocking') ? 'blocked' : session.selectedCandidateId ? 'selected' : 'discovered',
    },
    decision: pending,
  };
}

/**
 * Confirm the explicitly selected candidate.
 * Requires selectedCandidateId on the current extract — never auto-picks a single candidate.
 * Validates datum and re-validates the transformed contour before acceptance.
 */
export function confirmSelectedCandidate(
  session: DxfRecognitionSession,
  baseProfile: Profile,
): { session: DxfRecognitionSession; decision: ContourAcceptanceDecision } {
  if (!session.selectedCandidateId) {
    return rejectConfirm(session, 'explicit_selection_required');
  }
  if (!session.extract || session.extract.status !== 'success') {
    return rejectConfirm(session, 'extract_not_ready');
  }
  const cand = getSelectedCandidate(session);
  if (!cand) {
    return rejectConfirm(session, 'selected_candidate_not_in_current_extract');
  }

  const datumCheck = validateDatumMm(session.datum);
  if (!datumCheck.ok) {
    return rejectConfirm(session, datumCheck.reason);
  }

  // Pass explicit candidate only — no single-candidate fallthrough.
  const decision = decideContourAcceptance({
    base: { ...baseProfile, profileRole: session.profileRole as Profile['profileRole'] },
    extract: session.extract,
    candidate: cand,
    operatorConfirmed: true,
    requireExplicitCandidate: true,
  });

  if (!decision.accepted) {
    return rejectConfirm(session, decision.reason, decision);
  }

  const translated = translateCandidateToDatum(cand, datumCheck.datum);
  if (!translated.ok) {
    return rejectConfirm(session, translated.reason);
  }

  // Must validate the *transformed* contour — pre-transform validity is insufficient.
  const transformedValidation = validateProfileContour(translated.contour, {
    widthMm: cand.derived_width_mm,
    depthMm: cand.derived_depth_mm,
  });
  if (!transformedValidation.ok) {
    return rejectConfirm(session, `transformed_contour_${transformedValidation.code}`);
  }

  const profile: Profile = {
    ...decision.profile,
    contourGeometry: translated.contour,
    specifications: {
      ...(decision.profile.specifications ?? {}),
      dxfContourPendingOperatorReview: false,
      dxfOperatorConfirmed: true,
      dxfDiscoveryOnly: false,
      dxfCommercialQualification: 'blocked',
      manufacturingAuthorityStatus: 'unavailable',
      dxfValidationStatus: 'contour_valid',
      dxfNetAreaMm2: transformedValidation.netAreaMm2,
      dxfScopedExtraction: Boolean(
        session.extract.scope?.include_layers?.length || session.extract.scope?.include_handles?.length,
      ),
      dxfScopeNote:
        'Layer/handle-scoped extraction may omit cavities or geometry from excluded source layers — not a complete supplier profile reproduction.',
    },
  };

  const binding: ConfirmationBinding = {
    sourceSha256: String(session.extract.source_sha256 ?? ''),
    sourceFilename: session.extract.source_filename ?? null,
    unitToMmFactor: Number(session.extract.unit_to_mm_factor),
    unitDeclaration: session.extract.unit_declaration ?? null,
    candidateId: cand.candidate_id,
    candidateFingerprint: candidateFingerprint(cand),
    datum: { ...datumCheck.datum },
    orientation: session.orientation,
    profileRole: session.profileRole,
    scopeFingerprint: scopeFingerprint(session.extract),
    contourFingerprint: contourFingerprint(translated.contour),
  };

  return {
    session: {
      ...session,
      datum: datumCheck.datum,
      confirmation: binding,
      lastDecision: { ...decision, profile, accepted: true, validationOk: true },
      lastValidationMessage: null,
      phase: 'confirmed',
    },
    decision: { ...decision, profile, accepted: true, validationOk: true },
  };
}

export type SaveGateResult = {
  ok: boolean;
  reason?: string;
};

/**
 * Geometric + identity re-validation before workshop commit.
 * Fingerprint/staleness alone is not sufficient.
 */
export function validateConfirmedGeometryForSave(args: {
  session: DxfRecognitionSession;
  confirmedProfile: Profile;
}): SaveGateResult {
  const { session, confirmedProfile } = args;
  if (session.phase !== 'confirmed' || !session.confirmation) {
    return { ok: false, reason: 'confirmation_missing' };
  }
  if (isConfirmationStale(session)) {
    return { ok: false, reason: 'confirmation_stale' };
  }
  if (!selectionBelongsToCurrentExtract(session)) {
    return { ok: false, reason: 'selection_not_in_current_extract' };
  }
  const cand = getSelectedCandidate(session)!;
  if (cand.candidate_id !== session.confirmation.candidateId) {
    return { ok: false, reason: 'candidate_identity_mismatch' };
  }
  if (String(session.extract?.source_sha256 ?? '') !== session.confirmation.sourceSha256) {
    return { ok: false, reason: 'source_identity_mismatch' };
  }
  if (Number(session.extract?.unit_to_mm_factor) !== session.confirmation.unitToMmFactor) {
    return { ok: false, reason: 'units_mismatch' };
  }
  if (scopeFingerprint(session.extract) !== session.confirmation.scopeFingerprint) {
    return { ok: false, reason: 'scope_mismatch' };
  }
  if (
    session.datum.x !== session.confirmation.datum.x ||
    session.datum.y !== session.confirmation.datum.y ||
    session.orientation !== session.confirmation.orientation ||
    session.profileRole !== session.confirmation.profileRole
  ) {
    return { ok: false, reason: 'datum_orientation_or_role_mismatch' };
  }

  const contour = confirmedProfile.contourGeometry;
  if (!contour) return { ok: false, reason: 'contour_missing' };
  if (!coordsFiniteAndBounded(contour.outer) || contour.cavities.some((r) => !coordsFiniteAndBounded(r))) {
    return { ok: false, reason: 'confirmed_coords_non_finite_or_oob' };
  }
  const validation = validateProfileContour(contour, {
    widthMm: confirmedProfile.width,
    depthMm: confirmedProfile.height ?? confirmedProfile.width,
  });
  if (!validation.ok) {
    return { ok: false, reason: `save_contour_${validation.code}` };
  }
  if (contourFingerprint(contour) !== session.confirmation.contourFingerprint) {
    return { ok: false, reason: 'confirmed_contour_fingerprint_mismatch' };
  }

  const blocking = session.extract?.blocking_diagnostics ?? [];
  if (blocking.some((b) => b.blocking)) {
    return { ok: false, reason: 'blocking_diagnostics_present' };
  }
  return { ok: true };
}

/**
 * Save confirmed contour profile into a new workshop pack revision.
 * Does not overwrite historical referenced revisions.
 */
export async function saveConfirmedContourWorkshopRevision(args: {
  session: DxfRecognitionSession;
  confirmedProfile: Profile;
  basePack: SystemPack;
  ownerUserId?: string | null;
  changeNote?: string;
}): Promise<{
  ok: boolean;
  reason?: string;
  session: DxfRecognitionSession;
  pack?: SystemPack;
  historyVersion?: number;
  geometryFingerprint?: string;
}> {
  const { session, confirmedProfile, basePack } = args;
  const gate = validateConfirmedGeometryForSave({ session, confirmedProfile });
  if (!gate.ok) {
    return {
      ok: false,
      reason: gate.reason,
      session: {
        ...session,
        lastValidationMessage: gate.reason ?? 'save_rejected',
      },
    };
  }

  const safeProfile: Profile = {
    ...confirmedProfile,
    specifications: {
      ...(confirmedProfile.specifications ?? {}),
      manufacturingAuthorityStatus: 'unavailable',
      dxfCommercialQualification: 'blocked',
    },
  };

  const nextProfiles = [...(basePack.profiles ?? [])];
  const idx = nextProfiles.findIndex((p) => p.id === safeProfile.id);
  if (idx >= 0) nextProfiles[idx] = safeProfile;
  else nextProfiles.push(safeProfile);

  const draft: SystemPack = {
    ...basePack,
    profiles: nextProfiles,
    meta: { ...basePack.meta },
  };

  try {
    const committed = await commitWorkshopEngineeringRevision(draft, {
      ownerUserId: args.ownerUserId ?? null,
      changeNote:
        args.changeNote ??
        `FP-DXF-002 contour confirm ${session.confirmation!.candidateId} sha=${session.confirmation!.sourceSha256.slice(0, 12)}`,
      source: 'tuning_studio',
      persistRemote: false,
    });
    const fingerprint = fingerprintPackProfileGeometry(committed.pack);
    return {
      ok: true,
      session: {
        ...session,
        phase: 'saved',
        lastSaveRevision: committed.history.version,
        lastSaveFingerprint: fingerprint,
        lastValidationMessage: null,
      },
      pack: committed.pack,
      historyVersion: committed.history.version,
      geometryFingerprint: fingerprint,
    };
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? err.message : String(err),
      session,
    };
  }
}

/** Area preserved under pure datum translation. */
export function netAreaUnchangedByDatumTranslation(
  beforeMm2: number,
  afterMm2: number,
  eps = 1e-6,
): boolean {
  return Math.abs(beforeMm2 - afterMm2) <= eps;
}
