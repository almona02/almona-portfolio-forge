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
  /** Pack meta.version or StoredSystemPack.version when available. */
  packVersion: string | number | null;
  /** Deterministic hash of BOM-affecting profile geometry on the bound pack. */
  profileGeometryFingerprint: string;
  /**
   * Declared assembly clearance (mm) aligned with CuttingCalibration.variations.assemblyClearance.
   * FP-STUDIO-001R: stored for revision binding only — NOT yet consumed by production
   * 3D/BOM/cut geometry. Do not treat as operationally effective until a future
   * System Studio assembly-propagation milestone wires EnhancedCalibrationManager.
   */
  assemblyClearanceMm: number | null;
  /** True when clearance/geometry knobs are synthetic test parameters — never manufacturing authority. */
  synthetic: boolean;
  boundAt: string;
  /** Always unavailable for Wave-1 UPVC under this authorization. */
  manufacturingAuthorityStatus: 'unavailable';
};

export type StudioEngineeringValidation =
  | { ok: true }
  | { ok: false; errors: string[] };

/** BOM-affecting profile slice — aligned with bomCacheIdentity packProfileBomSlice fields. */
export function packProfileGeometrySlice(profile: Profile): Record<string, unknown> {
  return {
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
  return sha256HexSync(JSON.stringify(profiles));
}

export function buildStudioEngineeringBinding(
  pack: SystemPack,
  source: StudioPackSource,
  options: {
    assemblyClearanceMm?: number | null;
    synthetic?: boolean;
    boundAt?: string;
  } = {},
): StudioEngineeringBinding {
  const storedVersion = (pack as { version?: number | string }).version;
  const metaVersion = (pack.meta as { version?: number | string } | undefined)?.version;
  const version: string | number | null =
    storedVersion ?? metaVersion ?? null;
  return {
    packId: pack.meta?.id ?? (pack as { id?: string }).id ?? '',
    packSource: source,
    packVersion: version,
    profileGeometryFingerprint: fingerprintPackProfileGeometry(pack),
    assemblyClearanceMm:
      typeof options.assemblyClearanceMm === 'number' && Number.isFinite(options.assemblyClearanceMm)
        ? options.assemblyClearanceMm
        : null,
    synthetic: options.synthetic === true,
    boundAt: options.boundAt ?? new Date().toISOString(),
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
    synthetic?: boolean;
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
    /** Synthetic assembly clearance mm — maps to CuttingCalibration.variations.assemblyClearance contract. */
    assemblyClearanceMm?: number;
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
  const pack = {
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
