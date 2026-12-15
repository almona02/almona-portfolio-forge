/**
 * FP-STUDIO-001 — Deterministic Studio → engineering configuration binding.
 *
 * Binds a WindowUnit (or design pose) to the exact catalog/workshop pack geometry
 * and supported assembly parameters consumed by 2D/3D/BOM estimates.
 *
 * DESIGN / SIMULATION ONLY for Wave-1 UPVC. Never grants manufacturing authority.
 * Synthetic adjustments must set `synthetic: true` and must not be treated as
 * supplier-approved clearances or cutting formulas.
 */

import { findSystemPack, type SystemPackResolveResult } from '@/lib/fabricator/catalog/CatalogResolver';
import { resolveSystemPackProfiles } from '@/lib/fabricator/engineering/resolveSystemPackProfiles';
import { sha256HexSync } from '@/lib/fabricator/bom/preserveCutLedger';
import { WAVE1_UPVC } from '@/lib/fabricator/catalogue/approvedWave1Systems';
import type { Profile, SystemPack, WindowUnit } from '@/types/fabricator';
import { SYSTEM_PACKS } from '@/data/systemPacks';
import { loadCustomSystems } from '@/lib/fabricator/customSystemStorage';
import { validateSlidingTrackClearanceMm } from '@/lib/fabricator/studio/slidingTrackClearanceContract';
import { loadLocalWorkshopPackRevision } from '@/lib/fabricator/studio/workshopPackHistory';
import { contourGeometryDigest } from '@/lib/3d/profileContourGeometry';

/** UTF-16 code-unit order (deterministic; not localeCompare). */
function compareUtf16(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

export type StudioPackSource = 'catalog' | 'custom';

/**
 * Frozen engineering configuration identity for a design pose.
 * Stored under WindowUnit.positionMeta.studioEngineeringBinding (JSON-safe).
 */
export type StudioEngineeringBinding = {
  packId: string;
  packSource: StudioPackSource;
  /**
   * Historical revision identity for custom workshop packs (maps to
   * fabricator_system_pack_history.version / local workshop history).
   * When set with packSource:'custom', resolution uses the immutable snapshot —
   * not the live overlay. A fingerprint alone is not durable storage.
   */
  packVersion: string | number | null;
  /**
   * Workshop / tenant owner for history isolation. Cross-tenant history access is rejected.
   * Null = unauthenticated local workshop draft.
   */
  ownerUserId?: string | null;
  /** Deterministic hash of BOM-affecting profile geometry on the bound pack. */
  profileGeometryFingerprint: string;
  /**
   * Cut-length calibration metadata aligned with CuttingCalibration.variations.assemblyClearance.
   * EnhancedCalibrationManager adds this to adjusted cut length — it is NOT a 3D track/sash offset.
   */
  assemblyClearanceMm: number | null;
  /**
   * Geometric sliding-track Z clearance (mm) inside frame depth — FP-STUDIO-002 operational
   * assembly relationship for DESIGN/SIMULATION previews. Distinct from assemblyClearanceMm.
   */
  slidingTrackClearanceMm?: number | null;
  /** True when clearance/geometry knobs are synthetic test parameters — never manufacturing authority. */
  synthetic: boolean;
  boundAt: string;
  /** Always unavailable for Wave-1 UPVC under this authorization. Client flags cannot elevate this. */
  manufacturingAuthorityStatus: 'unavailable';
};

export type StudioEngineeringValidation =
  | { ok: true }
  | { ok: false; errors: string[] };

/** BOM-affecting profile slice — aligned with bomCacheIdentity packProfileBomSlice fields. */
export function packProfileGeometrySlice(profile: Profile): Record<string, unknown> {
  const slice: Record<string, unknown> = {
    id: profile.id ?? null,
    role: profile.profileRole ?? null,
    width: Number(profile.width) || 0,
    height: Number(profile.height) || 0,
    thickness: Number(profile.thickness) || 0,
    cuttingAllowance: Number(profile.cuttingAllowance) || 0,
    weightPerMeter: Number(profile.weightPerMeter ?? profile.unitWeight) || 0,
    costPerMeter: Number(profile.costPerMeter) || 0,
    barLength: Number(profile.barLength) || 0,
    innerGap: Number(profile.innerGap) || 0,
    material: profile.material ?? null,
  };
  // FP-3D-001: contour digest only when contour is present — preserves fingerprints
  // for previously accepted dimension-only historical bindings (no silent reinterpret).
  if (profile.contourGeometry) {
    slice.contourDigest = contourGeometryDigest(profile.contourGeometry);
  }
  return slice;
}

export function fingerprintPackProfileGeometry(pack: SystemPack): string {
  const profiles = resolveSystemPackProfiles(pack)
    .map(packProfileGeometrySlice)
    .sort((a, b) => {
      const leftId = typeof a.id === 'string' || typeof a.id === 'number' ? String(a.id) : '';
      const rightId = typeof b.id === 'string' || typeof b.id === 'number' ? String(b.id) : '';
      const byId = compareUtf16(leftId, rightId);
      if (byId !== 0) return byId;
      const leftRole = typeof a.role === 'string' ? a.role : '';
      const rightRole = typeof b.role === 'string' ? b.role : '';
      return compareUtf16(leftRole, rightRole);
    });
  const assembly = {
    slidingTrackClearanceMm: readSlidingTrackClearanceMm(pack),
    synthetic: pack.studioAssemblyGeometry?.synthetic === true,
  };
  return sha256HexSync(JSON.stringify({ profiles, assembly }));
}

/** Geometric sliding-track clearance (mm) from pack contract; null when unset. */
export function readSlidingTrackClearanceMm(pack: SystemPack): number | null {
  const mm = pack.studioAssemblyGeometry?.slidingTrackClearanceMm;
  if (typeof mm !== 'number' || !Number.isFinite(mm) || mm < 0) return null;
  return mm;
}

/** Frame depth datum (mm) for track layout — matches generateProfileCrossSection (height→depth). */
export function resolveFrameDepthMmForTrackClearance(pack: SystemPack): number {
  const depthProfile = resolveSystemPackProfiles(pack).find(
    (p) => p.profileRole === 'frame' || p.id === WAVE1_UPVC.frameProfileId,
  );
  if (typeof depthProfile?.height === 'number' && depthProfile.height > 0) return depthProfile.height;
  if (typeof depthProfile?.width === 'number' && depthProfile.width > 0) return depthProfile.width;
  return 60;
}

/**
 * Apply FP-STUDIO-002/002R geometric track clearance to a workshop pack.
 * Validates against geometry-derived feasibility limits — does not silently clamp.
 * Synthetic values must pass synthetic:true — never manufacturing authority.
 */
export function applyStudioSlidingTrackClearance(
  pack: SystemPack,
  slidingTrackClearanceMm: number,
  options: { synthetic?: boolean; frameDepthMm?: number } = {},
): SystemPack {
  const depthMm = options.frameDepthMm ?? resolveFrameDepthMmForTrackClearance(pack);
  const validated = validateSlidingTrackClearanceMm(slidingTrackClearanceMm, depthMm);
  if (!validated.ok) {
    throw new Error(
      `invalid_sliding_track_clearance:${validated.errors[0] ?? 'unknown'}`,
    );
  }

  return {
    ...pack,
    studioAssemblyGeometry: {
      ...(pack.studioAssemblyGeometry ?? {}),
      slidingTrackClearanceMm: validated.valueMm,
      synthetic: options.synthetic === true,
    },
  };
}

/**
 * BOM/estimate pack resolution aligned with binding-aware 3D.
 * Catalog-bound poses keep catalog packs even when a live overlay exists.
 */
export function resolvePackForBomEstimate(
  unit: WindowUnit,
  fallbackPack: SystemPack,
): { pack: SystemPack; unresolved: boolean; source: StudioPackSource | 'fallback' } {
  // Without a Studio binding, the caller-supplied pack is authoritative for this
  // estimate (preserves explicit pack id / workshop overlay passed into BOM).
  // Binding-aware historical/catalog resolution applies only when a binding exists.
  const binding = readStudioBinding(unit);
  if (!binding) {
    return { pack: fallbackPack, unresolved: false, source: 'fallback' };
  }
  const resolved = resolveEngineeringPackForGeometry(unit);
  if (resolved.ok) {
    return {
      pack: resolved.pack,
      unresolved: resolved.fingerprintMismatch,
      source: resolved.source,
    };
  }
  return { pack: fallbackPack, unresolved: true, source: 'fallback' };
}

export function buildStudioEngineeringBinding(
  pack: SystemPack,
  source: StudioPackSource,
  options: {
    assemblyClearanceMm?: number | null;
    slidingTrackClearanceMm?: number | null;
    synthetic?: boolean;
    boundAt?: string;
    ownerUserId?: string | null;
    /** Ignored — manufacturing authority cannot be granted by client input. */
    manufacturingAuthorityStatus?: unknown;
  } = {},
): StudioEngineeringBinding {
  const storedVersion = (pack as { version?: number | string }).version;
  const metaVersion = (pack.meta as { version?: number | string } | undefined)?.version;
  const version: string | number | null =
    storedVersion ?? metaVersion ?? null;
  const trackMm =
    typeof options.slidingTrackClearanceMm === 'number' && Number.isFinite(options.slidingTrackClearanceMm)
      ? options.slidingTrackClearanceMm
      : readSlidingTrackClearanceMm(pack);
  return {
    packId: pack.meta?.id ?? (pack as { id?: string }).id ?? '',
    packSource: source,
    packVersion: version,
    ownerUserId: options.ownerUserId ?? null,
    profileGeometryFingerprint: fingerprintPackProfileGeometry(pack),
    assemblyClearanceMm:
      typeof options.assemblyClearanceMm === 'number' && Number.isFinite(options.assemblyClearanceMm)
        ? options.assemblyClearanceMm
        : null,
    slidingTrackClearanceMm: trackMm,
    synthetic: options.synthetic === true || pack.studioAssemblyGeometry?.synthetic === true,
    boundAt: options.boundAt ?? new Date().toISOString(),
    // Never honor client-provided approval / authority elevation.
    manufacturingAuthorityStatus: 'unavailable',
  };
}

/**
 * Resolve pack for live Studio consumption: workshop/custom overlay wins when
 * present (same semantics as useEngineeringSystemPacks merge). Historical binds
 * use resolvePackForBinding instead.
 */
export function resolveLiveEngineeringPack(packId: string | null | undefined): SystemPackResolveResult {
  return findSystemPack(packId);
}

export type GeometryPackResolution =
  | {
      ok: true;
      pack: SystemPack;
      source: StudioPackSource;
      fingerprintMismatch: boolean;
    }
  | {
      ok: false;
      pack: null;
      source: null;
      unresolvedReason: string;
      fingerprintMismatch: boolean;
    };

/**
 * Resolve the engineering pack for 3D / preview geometry.
 * - Bound designs use resolvePackForBinding (catalog stays catalog; custom stays custom).
 * - Unbound editable designs use findSystemPack (workshop overlay preferred).
 * - Missing referenced custom config fails closed (no silent catalog substitute).
 * - Fingerprint mismatch is reported; geometry still uses the bound/live pack when ok.
 */
export function resolveEngineeringPackForGeometry(
  unit: WindowUnit,
): GeometryPackResolution {
  const binding = readStudioBinding(unit);
  const packId = binding?.packId ?? unit.systemPackId ?? null;

  if (binding) {
    const resolved = resolvePackForBinding(binding);
    if (!resolved.ok) {
      return {
        ok: false,
        pack: null,
        source: null,
        unresolvedReason: resolved.error.message,
        fingerprintMismatch: false,
      };
    }
    const fp = fingerprintPackProfileGeometry(resolved.pack);
    const fingerprintMismatch =
      Boolean(binding.profileGeometryFingerprint) &&
      binding.profileGeometryFingerprint !== fp;
    // Historical revision binds: fingerprint mismatch must not silently substitute another configuration.
    const pinnedRevision =
      binding.packSource === 'custom' &&
      binding.packVersion != null &&
      String(binding.packVersion).trim() !== '';
    if (fingerprintMismatch && pinnedRevision) {
      return {
        ok: false,
        pack: null,
        source: null,
        unresolvedReason: 'fingerprint_mismatch_historical_revision',
        fingerprintMismatch: true,
      };
    }
    return {
      ok: true,
      pack: resolved.pack,
      source: resolved.source,
      fingerprintMismatch,
    };
  }

  if (!packId || !String(packId).trim()) {
    return {
      ok: false,
      pack: null,
      source: null,
      unresolvedReason: 'missing_system_pack_id',
      fingerprintMismatch: false,
    };
  }

  const live = findSystemPack(packId);
  if (!live.ok) {
    return {
      ok: false,
      pack: null,
      source: null,
      unresolvedReason: live.error.message,
      fingerprintMismatch: false,
    };
  }
  return {
    ok: true,
    pack: live.pack,
    source: live.source,
    fingerprintMismatch: false,
  };
}

/**
 * Resolve pack for a frozen binding. Catalog-bound designs keep the built-in
 * approved geometry even if a later workshop draft overlays the same id.
 *
 * Custom binds with packVersion pin resolve the immutable workshop history
 * snapshot (local mirror of fabricator_system_pack_history). Missing history
 * is unresolved — live overlay must not silently substitute.
 */
export function resolvePackForBinding(
  binding: StudioEngineeringBinding,
): SystemPackResolveResult {
  const id = binding.packId?.trim();
  if (!id) {
    return {
      ok: false,
      error: {
        code: 'MISSING_PACK_ID',
        message: 'Studio engineering binding has no pack id.',
        packId: null,
      },
    };
  }

  if (binding.packSource === 'catalog') {
    const fromCatalog = SYSTEM_PACKS.find((p) => p.meta.id === id);
    if (!fromCatalog) {
      return {
        ok: false,
        error: {
          code: 'UNKNOWN_SYSTEM_PACK',
          message: `Catalog pack "${id}" missing for historical binding.`,
          packId: id,
        },
      };
    }
    return { ok: true, pack: fromCatalog, source: 'catalog' };
  }

  const versionRaw = binding.packVersion;
  const versionNum =
    typeof versionRaw === 'number'
      ? versionRaw
      : typeof versionRaw === 'string' && versionRaw.trim() !== ''
        ? Number(versionRaw)
        : null;

  if (versionNum != null && Number.isFinite(versionNum) && versionNum >= 1) {
    const hist = loadLocalWorkshopPackRevision(
      id,
      Math.trunc(versionNum),
      binding.ownerUserId ?? null,
    );
    if (hist.ok) {
      return { ok: true, pack: hist.pack, source: 'custom' };
    }
    if (hist.reason === 'cross_tenant_history_forbidden') {
      return {
        ok: false,
        error: {
          code: 'UNKNOWN_SYSTEM_PACK',
          message: `Historical workshop revision ${id}@v${versionNum} unresolved (${hist.reason}).`,
          packId: id,
        },
      };
    }
    // Compatibility: when the immutable snapshot was never recorded, allow the live
    // workshop pack only if its stamped version and geometry fingerprint still match
    // the binding — never a newer/mutated overlay.
    const live = loadCustomSystems().find((p) => p.meta.id === id && !p.isArchived);
    const liveVersion =
      typeof live?.version === 'number'
        ? live.version
        : typeof live?.meta?.version === 'number'
          ? live.meta.version
          : null;
    if (
      live &&
      liveVersion === Math.trunc(versionNum) &&
      binding.profileGeometryFingerprint &&
      fingerprintPackProfileGeometry(live) === binding.profileGeometryFingerprint
    ) {
      return { ok: true, pack: live, source: 'custom' };
    }
    return {
      ok: false,
      error: {
        code: 'UNKNOWN_SYSTEM_PACK',
        message: `Historical workshop revision ${id}@v${versionNum} unresolved (${hist.reason}).`,
        packId: id,
      },
    };
  }

  // Legacy custom bind without revision pin — live overlay (pre-003 behavior).
  const fromCustom = loadCustomSystems().find((p) => p.meta.id === id && !p.isArchived);
  if (!fromCustom) {
    return {
      ok: false,
      error: {
        code: 'UNKNOWN_SYSTEM_PACK',
        message: `Custom workshop pack "${id}" missing for binding.`,
        packId: id,
      },
    };
  }
  return { ok: true, pack: fromCustom, source: 'custom' };
}

export function validateStudioEngineeringConfig(
  pack: SystemPack,
  options: { assemblyClearanceMm?: number | null } = {},
): StudioEngineeringValidation {
  const errors: string[] = [];
  const profiles = resolveSystemPackProfiles(pack);
  if (!profiles.length) errors.push('no_resolvable_profiles');

  const frame = profiles.find(
    (p) => p.profileRole === 'frame' || /frame/i.test(p.id),
  );
  if (!frame) errors.push('missing_frame_role');
  if (frame && (!(Number(frame.width) > 0) || !(Number(frame.height) > 0))) {
    errors.push('invalid_frame_dimensions');
  }

  const clearance = options.assemblyClearanceMm;
  if (clearance != null && (!Number.isFinite(clearance) || clearance < 0)) {
    errors.push('invalid_assembly_clearance');
  }
  if (pack.studioAssemblyGeometry?.slidingTrackClearanceMm != null) {
    const depthMm = resolveFrameDepthMmForTrackClearance(pack);
    const trackCheck = validateSlidingTrackClearanceMm(
      pack.studioAssemblyGeometry.slidingTrackClearanceMm,
      depthMm,
    );
    if (!trackCheck.ok) errors.push(...trackCheck.errors);
  }

  // Sliding fixture expects a sash-capable profile; role naming varies (sash / sash_sliding / sash_casement).
  const sash = profiles.find(
    (p) =>
      p.profileRole === 'sash' ||
      p.profileRole === 'sash_sliding' ||
      p.profileRole === 'sash_casement' ||
      /sash/i.test(p.id),
  );
  if (!sash) errors.push('missing_sash_role');

  return errors.length ? { ok: false, errors } : { ok: true };
}

/**
 * Attach or refresh binding on a WindowUnit without mutating approved catalog modules.
 * Synthetic knobs must pass synthetic: true.
 */
export function bindUnitToStudioEngineering(
  unit: WindowUnit,
  pack: SystemPack,
  source: StudioPackSource,
  options: {
    assemblyClearanceMm?: number | null;
    slidingTrackClearanceMm?: number | null;
    synthetic?: boolean;
    ownerUserId?: string | null;
  } = {},
): WindowUnit {
  const binding = buildStudioEngineeringBinding(pack, source, options);
  return {
    ...unit,
    systemPackId: pack.meta?.id ?? unit.systemPackId,
    positionMeta: {
      ...(unit.positionMeta ?? {}),
      studioEngineeringBinding: binding,
    },
  };
}

/**
 * Synthetic workshop overlay for tests / DESIGN simulation only.
 * Does not mutate SYSTEM_PACKS. Caller persists via customSystemStorage if needed.
 */
export function createSyntheticWorkshopOverlay(
  basePackId: string,
  adjustments: {
    /** Synthetic frame width mm — test-only; not a manufacturer approval. */
    frameWidthMm?: number;
    /** Cut-length calibration metadata only — not a 3D geometric offset. */
    assemblyClearanceMm?: number;
    /** Geometric sliding track Z clearance (mm) — FP-STUDIO-002 operational assembly knob. */
    slidingTrackClearanceMm?: number;
  },
): { pack: SystemPack; assemblyClearanceMm: number | null; synthetic: true } | null {
  const base = SYSTEM_PACKS.find((p) => p.meta.id === basePackId);
  if (!base) return null;
  const profiles = resolveSystemPackProfiles(base).map((p) => {
    const isFrame =
      p.profileRole === 'frame' || p.id === WAVE1_UPVC.frameProfileId;
    if (isFrame && typeof adjustments.frameWidthMm === 'number') {
      return {
        ...p,
        width: adjustments.frameWidthMm,
        height: adjustments.frameWidthMm,
        // Provenance marker — never manufacturing-approved.
        specifications: {
          ...(p.specifications ?? {}),
          studio_synthetic_adjustment: true,
          geometry_provenance: 'fp-studio-001-synthetic',
        },
      };
    }
    return { ...p };
  });

  const priorMetaVersion = (base.meta as { version?: number }).version;
  const nextMetaVersion = typeof priorMetaVersion === 'number' ? priorMetaVersion + 1 : 1;
  let pack = {
    ...base,
    profiles,
    meta: {
      ...base.meta,
      // Keep same id so CatalogResolver custom overlay can shadow catalog for live resolve.
      id: base.meta.id,
      version: nextMetaVersion,
      name: `${base.meta.name ?? base.meta.id} (Studio draft — synthetic)`,
    },
    version: 1,
  } as SystemPack;

  if (typeof adjustments.slidingTrackClearanceMm === 'number') {
    pack = applyStudioSlidingTrackClearance(pack, adjustments.slidingTrackClearanceMm, {
      synthetic: true,
    });
  }

  return {
    pack,
    assemblyClearanceMm:
      typeof adjustments.assemblyClearanceMm === 'number' ? adjustments.assemblyClearanceMm : null,
    synthetic: true,
  };
}

export function readStudioBinding(unit: WindowUnit): StudioEngineeringBinding | null {
  const raw = (unit.positionMeta as { studioEngineeringBinding?: StudioEngineeringBinding } | undefined)
    ?.studioEngineeringBinding;
  return raw ?? null;
}

/** Relevant 2D/3D shared dimension from resolved frame profile (mm). */
export function resolvedFrameWidthMm(pack: SystemPack): number | null {
  const profiles = resolveSystemPackProfiles(pack);
  const frame = profiles.find(
    (p) => p.profileRole === 'frame' || p.id === WAVE1_UPVC.frameProfileId,
  );
  if (!frame) return null;
  const w = Number(frame.width);
  return Number.isFinite(w) && w > 0 ? w : null;
}
