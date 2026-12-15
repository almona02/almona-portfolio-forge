/**
 * FP-DXF-001 — Bridge DXF extraction candidates → Profile.contourGeometry
 * and the existing validateProfileContour / contour-derived extrusion path.
 *
 * Does not grant manufacturing authority. Does not create a parallel catalogue.
 * Contour attach requires validationOk + explicit operator confirmation.
 */

import type { Profile } from '@/types/fabricator';
import {
  type ProfileContourGeometry,
  validateProfileContour,
  withSyntheticLSectionContour,
} from '@/lib/3d/profileContourGeometry';
import {
  generateProfileCrossSection,
  generateModelGeometries,
} from '@/lib/3d/windowGeometry';
import type { EgyptianPattern } from '@/data/egyptian-window-patterns';
import type { WindowUnit } from '@/types/fabricator';

export type DxfExtractedPoint = { x: number; y: number };

export type DxfExtractedRing = {
  points_mm: DxfExtractedPoint[];
  area_mm2: number;
  source_entity_handles?: string[];
  source_kinds?: string[];
  normalizations?: string[];
};

export type DxfProfileCandidate = {
  candidate_id: string;
  outer: DxfExtractedRing;
  cavities: DxfExtractedRing[];
  net_area_mm2: number;
  derived_width_mm: number;
  derived_depth_mm: number;
  bbox_mm: number[];
  containment_ok?: boolean;
  warnings?: string[];
};

export type DxfWarningSummary = {
  category: string;
  count: number;
  representative_handles?: string[];
  blocking?: boolean;
  samples?: string[];
};

export type DxfSourcePreviewEntity = {
  handle: string;
  dxftype: string;
  layer: string;
  points_mm: DxfExtractedPoint[];
  representation?: string;
};

export type DxfExtractResponse = {
  status: string;
  source_sha256?: string;
  source_filename?: string | null;
  provenance?: {
    kind?: string;
    label?: string;
    ezdxf_version?: string;
    extractor?: string;
    qualified_ezdxf_runtime?: string;
  };
  unit_declaration?: string;
  unit_to_mm_factor?: number;
  tolerances?: Record<string, unknown>;
  inventory?: {
    layers?: Record<string, number>;
    entity_counts?: Record<string, number>;
    unsupported_present?: string[];
    dxf_version?: string;
    entity_total?: number;
  };
  candidates?: DxfProfileCandidate[];
  candidate_count?: number;
  selection_policy?: string;
  manufacturingAuthorityStatus?: string;
  warnings?: string[];
  warning_summary?: DxfWarningSummary[];
  blocking_diagnostics?: DxfWarningSummary[];
  scope?: {
    include_layers?: string[] | null;
    include_handles?: string[] | null;
    notes?: string[];
    classification?: string | null;
    complete_supplier_profile?: boolean | null;
    scope_warning?: string | null;
  };
  source_preview?: {
    coordinate_space?: string;
    note?: string;
    entities?: DxfSourcePreviewEntity[];
  };
  acceptance?: {
    contour_pending_operator_review?: boolean;
    auto_commercial_approval?: boolean;
    human_confirmation_distinct_from_discovery?: boolean;
  };
  error?: string;
};

export type ContourAcceptanceDecision = {
  accepted: boolean;
  reason: string;
  profile: Profile;
  validationOk: boolean;
  validationCode: string;
  pendingOperatorReview: boolean;
  blockingDiagnostics: string[];
};

/**
 * Map a selected extraction candidate to Profile.contourGeometry (mm).
 * Provenance defaults to source_file_geometry — not commercial_supplier.
 */
export function candidateToContourGeometry(
  candidate: DxfProfileCandidate,
  options: {
    revision?: string;
    provenanceKind?: ProfileContourGeometry['provenance']['kind'];
    label?: string;
    sourceDocumentRevision?: string | null;
    manufacturer?: string | null;
    profileId?: string | null;
    datum?: ProfileContourGeometry['datum'];
  } = {},
): ProfileContourGeometry {
  const minX = Math.min(...candidate.outer.points_mm.map((p) => p.x));
  const minY = Math.min(...candidate.outer.points_mm.map((p) => p.y));
  return {
    units: 'mm',
    outer: candidate.outer.points_mm.map((p) => ({ x: p.x, y: p.y })),
    cavities: (candidate.cavities ?? []).map((c) => c.points_mm.map((p) => ({ x: p.x, y: p.y }))),
    datum: options.datum ?? {
      x: minX,
      y: minY,
      description: 'DXF-derived outer AABB minimum corner (mm); extrusion centers on bbox mid',
    },
    orientation: 'local_xy_extrude_z',
    revision: options.revision ?? `dxf-${candidate.candidate_id}`,
    provenance: {
      kind: options.provenanceKind ?? 'source_file_geometry',
      label:
        options.label ??
        'DXF extraction — design/simulation only; not manufacturing approval',
      sourceDocumentRevision: options.sourceDocumentRevision ?? null,
      manufacturer: options.manufacturer ?? null,
      systemId: null,
      profileId: options.profileId ?? candidate.candidate_id,
    },
    representation: 'contour_derived',
  };
}

function collectBlockingDiagnostics(extract?: DxfExtractResponse | null): string[] {
  const fromSummary = (extract?.blocking_diagnostics ?? extract?.warning_summary ?? [])
    .filter((w) => w.blocking)
    .map((w) => `${w.category}×${w.count}`);
  const fromRaw = (extract?.warnings ?? []).filter((w) =>
    /^(insert_non_uniform_xy_scale|insert_reflection|tilted_ocs|virtual_entity_budget_exhausted|insert_depth_exceeded|non_finite_geometry)/.test(
      w,
    ),
  );
  return [...new Set([...fromSummary, ...fromRaw])];
}

/**
 * Apply a candidate to a profile draft.
 * Failed validationOk ⇒ contourGeometry is NOT attached.
 */
export function applyCandidateToProfile(
  base: Profile,
  candidate: DxfProfileCandidate,
  extractMeta?: Pick<
    DxfExtractResponse,
    'source_sha256' | 'source_filename' | 'tolerances' | 'unit_declaration' | 'warning_summary' | 'blocking_diagnostics' | 'warnings'
  >,
): { profile: Profile; validationOk: boolean; validationCode: string } {
  const contour = candidateToContourGeometry(candidate, {
    provenanceKind: 'source_file_geometry',
  });
  const validation = validateProfileContour(contour, {
    widthMm: candidate.derived_width_mm,
    depthMm: candidate.derived_depth_mm,
  });
  const blocking = collectBlockingDiagnostics(extractMeta as DxfExtractResponse | undefined);
  const profile: Profile = {
    ...base,
    width: candidate.derived_width_mm,
    height: candidate.derived_depth_mm,
    // Only attach contour when topology validates — never represent rejected geometry as accepted.
    contourGeometry: validation.ok ? contour : undefined,
    specifications: {
      ...(base.specifications ?? {}),
      dxfSourceSha256: extractMeta?.source_sha256 ?? null,
      dxfSourceFilename: extractMeta?.source_filename ?? null,
      dxfUnitDeclaration: extractMeta?.unit_declaration ?? null,
      dxfExtractionTolerances: extractMeta?.tolerances ?? null,
      dxfCandidateId: candidate.candidate_id,
      dxfNetAreaMm2: candidate.net_area_mm2,
      dxfValidationStatus: validation.ok ? 'contour_valid' : validation.code,
      dxfBlockingDiagnostics: blocking,
      manufacturingAuthorityStatus: 'unavailable',
      dxfContourPendingOperatorReview: true,
      // Discovery ≠ commercial verification
      dxfCommercialQualification: 'blocked',
    },
  };
  return {
    profile,
    validationOk: validation.ok,
    validationCode: validation.ok ? 'ok' : validation.code,
  };
}

/**
 * Profile Studio acceptance gate.
 * Human confirmation is distinct from automatic candidate discovery.
 * Single-candidate discovery alone never yields a verified commercial profile.
 */
export function decideContourAcceptance(args: {
  base: Profile;
  extract: DxfExtractResponse | null | undefined;
  candidate?: DxfProfileCandidate | null;
  /** Explicit operator confirmation (distinct from discovery). */
  operatorConfirmed: boolean;
  /**
   * When true (FP-DXF-002-CLOSE confirmation path), never fall through to
   * single-candidate auto-selection — caller must supply the selected candidate.
   */
  requireExplicitCandidate?: boolean;
}): ContourAcceptanceDecision {
  const { base, extract, operatorConfirmed, requireExplicitCandidate } = args;
  const blocking = collectBlockingDiagnostics(extract);
  const pendingBase: Profile = {
    ...base,
    specifications: {
      ...(base.specifications ?? {}),
      manufacturingAuthorityStatus: 'unavailable',
      dxfContourPendingOperatorReview: true,
      dxfCommercialQualification: 'blocked',
      dxfBlockingDiagnostics: blocking,
      dxfOperatorConfirmed: operatorConfirmed,
      dxfDiscoveryOnly: !operatorConfirmed,
    },
  };

  if (!extract) {
    return {
      accepted: false,
      reason: 'extract_missing',
      profile: pendingBase,
      validationOk: false,
      validationCode: 'extract_missing',
      pendingOperatorReview: true,
      blockingDiagnostics: blocking,
    };
  }
  if (extract.status === 'needs_unit_confirmation') {
    return {
      accepted: false,
      reason: 'units_unresolved',
      profile: {
        ...pendingBase,
        specifications: {
          ...pendingBase.specifications,
          dxfUnitDeclaration: extract.unit_declaration,
        },
      },
      validationOk: false,
      validationCode: 'units_unresolved',
      pendingOperatorReview: true,
      blockingDiagnostics: blocking,
    };
  }
  if (extract.status !== 'success') {
    return {
      accepted: false,
      reason: `extract_status_${extract.status}`,
      profile: pendingBase,
      validationOk: false,
      validationCode: extract.error ?? extract.status,
      pendingOperatorReview: true,
      blockingDiagnostics: blocking,
    };
  }
  if (!(Number(extract.unit_to_mm_factor) > 0)) {
    return {
      accepted: false,
      reason: 'units_unresolved',
      profile: pendingBase,
      validationOk: false,
      validationCode: 'units_unresolved',
      pendingOperatorReview: true,
      blockingDiagnostics: blocking,
    };
  }
  if (blocking.length > 0) {
    return {
      accepted: false,
      reason: 'blocking_transform_or_ocs',
      profile: pendingBase,
      validationOk: false,
      validationCode: 'blocking_diagnostics',
      pendingOperatorReview: true,
      blockingDiagnostics: blocking,
    };
  }

  const candidates = extract.candidates ?? [];
  // FP-DXF-002-CLOSE recognition confirm: requireExplicitCandidate disables single-candidate fallthrough.
  const candidate =
    args.candidate ??
    (!requireExplicitCandidate && candidates.length === 1 ? candidates[0] : null);
  if (!candidate) {
    const reason = requireExplicitCandidate
      ? 'explicit_selection_required'
      : candidates.length > 1
        ? 'multi_candidate_requires_selection'
        : 'no_candidate';
    return {
      accepted: false,
      reason,
      profile: {
        ...pendingBase,
        specifications: {
          ...pendingBase.specifications,
          dxfContourPendingSelection: candidates.length > 1,
          contourCandidateCount: candidates.length,
        },
      },
      validationOk: false,
      validationCode: 'candidate_unresolved',
      pendingOperatorReview: true,
      blockingDiagnostics: blocking,
    };
  }

  const applied = applyCandidateToProfile(base, candidate, extract);
  if (!applied.validationOk) {
    return {
      accepted: false,
      reason: 'contour_validation_failed',
      profile: {
        ...applied.profile,
        contourGeometry: undefined,
        specifications: {
          ...applied.profile.specifications,
          dxfContourPendingOperatorReview: true,
          dxfCommercialQualification: 'blocked',
          dxfOperatorConfirmed: operatorConfirmed,
        },
      },
      validationOk: false,
      validationCode: applied.validationCode,
      pendingOperatorReview: true,
      blockingDiagnostics: blocking,
    };
  }

  if (!operatorConfirmed) {
    // Discovery may draft geometry for review, but leave pending — not accepted.
    return {
      accepted: false,
      reason: 'pending_operator_confirmation',
      profile: {
        ...applied.profile,
        // Keep contour off until human confirmation distinguishes discovery from accept.
        contourGeometry: undefined,
        specifications: {
          ...applied.profile.specifications,
          dxfContourPendingOperatorReview: true,
          dxfCommercialQualification: 'blocked',
          dxfDiscoveryOnly: true,
          dxfOperatorConfirmed: false,
          dxfPreviewCandidateId: candidate.candidate_id,
          dxfPreviewNetAreaMm2: candidate.net_area_mm2,
        },
      },
      validationOk: true,
      validationCode: 'ok_pending_confirmation',
      pendingOperatorReview: true,
      blockingDiagnostics: blocking,
    };
  }

  return {
    accepted: true,
    reason: 'operator_confirmed_source_file_geometry',
    profile: {
      ...applied.profile,
      specifications: {
        ...applied.profile.specifications,
        dxfContourPendingOperatorReview: false,
        dxfCommercialQualification: 'blocked', // still not commercial/OEM approval
        dxfOperatorConfirmed: true,
        dxfDiscoveryOnly: false,
        manufacturingAuthorityStatus: 'unavailable',
      },
    },
    validationOk: true,
    validationCode: 'ok',
    pendingOperatorReview: false,
    blockingDiagnostics: blocking,
  };
}

/** Production path: candidate → validated contour → generateProfileCrossSection / frame geometry. */
export function extrudeCandidateThroughProductionPath(
  candidate: DxfProfileCandidate,
  windowUnit: WindowUnit,
  pattern: EgyptianPattern | null,
): {
  representation: string | undefined;
  previewAuthority: string | undefined;
  validationOk: boolean;
} {
  const base: Profile = {
    id: candidate.candidate_id,
    name: `DXF ${candidate.candidate_id}`,
    material: 'aluminum',
    width: candidate.derived_width_mm,
    height: candidate.derived_depth_mm,
    color: '#888888',
    costPerMeter: 0,
    cuttingAllowance: 0,
    stockQuantity: 0,
    minStockLevel: 0,
    supplier: 'dxf_extract',
    profileRole: 'frame',
  };
  const { profile, validationOk } = applyCandidateToProfile(base, candidate);
  if (!validationOk || !profile.contourGeometry) {
    const section = generateProfileCrossSection(profile);
    return {
      representation: section.representation,
      previewAuthority: 'invalid_contour_simplified_fallback',
      validationOk: false,
    };
  }
  const unit: WindowUnit = {
    ...windowUnit,
    components: [
      {
        ...(windowUnit.components?.[0] ?? {
          id: 'frame-1',
          type: 'frame',
          profileId: profile.id,
          width: windowUnit.overallWidth,
          height: profile.width,
          length: windowUnit.overallWidth,
          quantity: 1,
          cuttingLengths: [windowUnit.overallWidth],
          angles: [45, 45],
        }),
        profile,
      },
    ],
  } as WindowUnit;

  const section = generateProfileCrossSection(profile);
  const geom = generateModelGeometries(
    { ...unit, systemPackId: undefined } as WindowUnit,
    pattern,
    { forceRegenerate: true },
  );
  return {
    representation: geom.frame.profile.representation ?? section.representation,
    previewAuthority: geom.previewAuthority,
    validationOk: true,
  };
}

/** Re-export synthetic helper for differential tests (not DXF). */
export { withSyntheticLSectionContour };
