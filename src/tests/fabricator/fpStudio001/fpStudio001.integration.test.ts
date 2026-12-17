/**
 * FP-STUDIO-001 — First bounded Studio → engineering integration slice.
 *
 * Fixture: sliding-2s + kompen_60_eco (UPVC) — DESIGN / SIMULATION ONLY.
 * Synthetic adjustments are explicitly labeled and never grant manufacturing authority.
 *
 * Software qualification only — not physical manufacturing certification.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { EGYPTIAN_PATTERNS } from '@/data/egyptian-window-patterns';
import { WAVE1_UPVC, WAVE1_ALUMINIUM } from '@/lib/fabricator/catalogue/approvedWave1Systems';
import { findSystemPack, findCatalogSystemPack, resolveCatalogProfiles } from '@/lib/fabricator/catalog/CatalogResolver';
import { buildBomCacheIdentity } from '@/lib/fabricator/bom/bomCacheIdentity';
import { resolveSystemPackProfiles } from '@/lib/fabricator/engineering/resolveSystemPackProfiles';
import { generateModelGeometries } from '@/lib/3d/windowGeometry';
import { mapPositionRowToWindowUnit } from '@/lib/supabase/fabricatorClientV2';
import {
  bindUnitToStudioEngineering,
  buildStudioEngineeringBinding,
  createSyntheticWorkshopOverlay,
  fingerprintPackProfileGeometry,
  readStudioBinding,
  resolvePackForBinding,
  resolvedFrameWidthMm,
  validateStudioEngineeringConfig,
} from '@/lib/fabricator/studio/studioEngineeringBinding';
import {
  useWorkflowStore,
  invalidateWorkflowEngineeringFromStudioEvent,
} from '@/store/workflowStore';
import type { EgyptianPattern } from '@/data/egyptian-window-patterns';
import type { SystemPack, WindowUnit } from '@/types/fabricator';
import type { Database } from '@/types/database';
import { addCustomSystem, loadCustomSystems, saveCustomSystems } from '@/lib/fabricator/customSystemStorage';

type PositionV2Row = Database['public']['Tables']['fabricator_positions_v2']['Row'];

const SLIDING_2S = 'sliding-2s';
const KOMPEN = 'kompen_60_eco';
/** Synthetic frame width — NOT a manufacturer-approved value. */
const SYNTHETIC_FRAME_WIDTH_MM = 62;
/** Synthetic assembly clearance — maps to CuttingCalibration.variations.assemblyClearance contract. */
const SYNTHETIC_ASSEMBLY_CLEARANCE_MM = 2;

const pattern = EGYPTIAN_PATTERNS.find((p) => p.id === SLIDING_2S) as EgyptianPattern;

function slidingPose(overrides: Record<string, unknown> = {}): WindowUnit {
  return {
    id: 'st-pose-1',
    projectId: 'st-project',
    revision: 1,
    overallWidth: 1800,
    overallHeight: 1500,
    type: 'sliding',
    presetId: SLIDING_2S,
    systemPackId: KOMPEN,
    quantity: 1,
    color: '#FFFFFF',
    status: 'design',
    components: [
      {
        id: 'frame-1',
        type: 'frame',
        profileId: WAVE1_UPVC.frameProfileId,
        width: 1800,
        height: 60,
        length: 1800,
        quantity: 1,
        cuttingLengths: [1800],
        angles: [45, 45],
      },
    ],
    hardware: [],
    grid: {
      rows: 1,
      cols: 2,
      cells: [
        { id: '0-0', row: 0, col: 0, type: 'sash' },
        { id: '0-1', row: 0, col: 1, type: 'sash' },
      ],
    },
    ...overrides,
  } as unknown as WindowUnit;
}

function fixedControlPose(): WindowUnit {
  return slidingPose({
    id: 'st-fixed-1',
    type: 'fixed',
    presetId: 'fixed-1',
    systemPackId: WAVE1_ALUMINIUM.systemPackId,
    overallWidth: 1200,
    overallHeight: 1400,
    grid: {
      rows: 1,
      cols: 1,
      cells: [{ id: '0-0', row: 0, col: 0, type: 'fixed' }],
    },
  }) as WindowUnit;
}

function positionRowFromUnit(unit: WindowUnit, revision: number): PositionV2Row {
  return {
    id: unit.id,
    project_id: unit.projectId ?? null,
    owner_user_id: 'st-user',
    order_number: 'FP-ST',
    pos_number: '1',
    type: unit.type,
    overall_width_mm: unit.overallWidth,
    overall_height_mm: unit.overallHeight,
    color: unit.color ?? '#FFFFFF',
    glazing: (unit.glazing ?? {}) as PositionV2Row['glazing'],
    system_pack_id: unit.systemPackId ?? null,
    status: unit.status ?? 'draft',
    quantity: unit.quantity ?? 1,
    position_meta: (unit.positionMeta ?? {}) as PositionV2Row['position_meta'],
    meta: {},
    optimization: null,
    grid: (unit.grid ?? {}) as PositionV2Row['grid'],
    components: unit.components as unknown as PositionV2Row['components'],
    hardware: (unit.hardware ?? {}) as unknown as PositionV2Row['hardware'],
    selected_preset: unit.presetId ?? null,
    window_unit: unit as unknown as PositionV2Row['window_unit'],
    tier: '3',
    deterministic: true,
    constitutional_hash: null,
    audit_trail: [],
    last_validated_at: null,
    created_at: '2026-12-14T00:00:00.000Z',
    updated_at: '2026-12-14T00:00:00.000Z',
    qc_revision: revision,
  } as PositionV2Row;
}

describe('FP-STUDIO-001 fixture (DESIGN/SIMULATION ONLY)', () => {
  it('locks sliding-2s + kompen_60_eco UPVC Wave-1 without manufacturing authority', () => {
    expect(WAVE1_UPVC.systemPackId).toBe(KOMPEN);
    expect(WAVE1_UPVC.materialFamily).toBe('upvc');
    expect(WAVE1_UPVC.manufacturingAuthorityStatus).toBe('unavailable');
    expect(pattern?.id).toBe(SLIDING_2S);
  });
});

describe('ST-T01 Custom profile resolution', () => {
  beforeEach(() => {
    saveCustomSystems([]);
  });

  it('synthetic frame-width Studio overlay reaches CatalogResolver → resolveCatalogProfiles', () => {
    const overlay = createSyntheticWorkshopOverlay(KOMPEN, {
      frameWidthMm: SYNTHETIC_FRAME_WIDTH_MM,
    });
    expect(overlay).not.toBeNull();
    if (!overlay) return;

    addCustomSystem(overlay.pack);

    const resolved = findSystemPack(KOMPEN);
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.source).toBe('custom');

    const profiles = resolveCatalogProfiles(KOMPEN);
    expect(profiles.ok).toBe(true);
    if (!profiles.ok) return;
    const frame = profiles.profiles.find((p) => p.id === WAVE1_UPVC.frameProfileId);
    expect(frame?.width).toBe(SYNTHETIC_FRAME_WIDTH_MM);
    expect(
      (frame?.specifications as { studio_synthetic_adjustment?: boolean } | undefined)
        ?.studio_synthetic_adjustment,
    ).toBe(true);
  });
});

describe('ST-T02 Profile revision isolation', () => {
  beforeEach(() => {
    saveCustomSystems([]);
  });

  it('draft overlay does not mutate built-in catalog geometry', () => {
    const catalogBefore = findCatalogSystemPack(KOMPEN);
    expect(catalogBefore.ok).toBe(true);
    if (!catalogBefore.ok) return;
    const catalogWidthBefore = resolvedFrameWidthMm(catalogBefore.pack);

    const overlay = createSyntheticWorkshopOverlay(KOMPEN, {
      frameWidthMm: SYNTHETIC_FRAME_WIDTH_MM,
    });
    expect(overlay).not.toBeNull();
    if (!overlay) return;
    addCustomSystem(overlay.pack);

    const catalogAfter = findCatalogSystemPack(KOMPEN);
    expect(catalogAfter.ok).toBe(true);
    if (!catalogAfter.ok) return;
    expect(resolvedFrameWidthMm(catalogAfter.pack)).toBe(catalogWidthBefore);
    expect(catalogWidthBefore).not.toBe(SYNTHETIC_FRAME_WIDTH_MM);

    const live = findSystemPack(KOMPEN);
    expect(live.ok && live.source === 'custom').toBe(true);
    if (!live.ok) return;
    expect(resolvedFrameWidthMm(live.pack)).toBe(SYNTHETIC_FRAME_WIDTH_MM);
  });
});

describe('ST-T03 System configuration propagation', () => {
  it('synthetic assemblyClearance binds onto positionMeta as declared metadata only (not yet a 3D consumer)', () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;

    const bound = bindUnitToStudioEngineering(slidingPose(), catalog.pack, 'catalog', {
      assemblyClearanceMm: SYNTHETIC_ASSEMBLY_CLEARANCE_MM,
      synthetic: true,
    });
    const binding = readStudioBinding(bound);
    expect(binding?.assemblyClearanceMm).toBe(SYNTHETIC_ASSEMBLY_CLEARANCE_MM);
    expect(binding?.synthetic).toBe(true);
    expect(binding?.packId).toBe(KOMPEN);
    // Declared for CuttingCalibration.variations.assemblyClearance — not operationally applied in 3D yet.
    expect(typeof binding?.assemblyClearanceMm).toBe('number');
  });
});

/**
 * ST-T04 — Measurable simplified 3D frame profile width (meters).
 * Expected mm→m conversion is independent of generateModelGeometries (width_mm / 1000).
 * Label: simplified R3F profile section — NOT exact DXF cross-section reproduction.
 *
 * HISTORICAL defect (pre-001R): resolveSystemProfiles used SYSTEM_PACKS.find, so a
 * custom 62 mm overlay still produced frame.profile.width === 0.06. Captured in
 * FP-STUDIO-001 Muse findings / Slice-1 ST-T04 truthiness gap.
 */
describe('ST-T04 2D/3D consistency (measurable simplified geometry)', () => {
  beforeEach(() => {
    saveCustomSystems([]);
  });

  it('custom workshop overlay changes measurable 3D frame profile width vs catalog', () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;

    // Independent expected values (not derived from generateModelGeometries).
    const expectedCatalogWidthM = 60 / 1000;
    const expectedOverlayWidthM = SYNTHETIC_FRAME_WIDTH_MM / 1000;
    expect(expectedOverlayWidthM).not.toBe(expectedCatalogWidthM);

    const catalogUnit = bindUnitToStudioEngineering(slidingPose(), catalog.pack, 'catalog', {
      synthetic: false,
    });
    const catalogGeom = generateModelGeometries(catalogUnit, pattern, { forceRegenerate: true });
    expect(catalogGeom.engineeringPackResolution?.ok).toBe(true);
    if (catalogGeom.engineeringPackResolution?.ok) {
      expect(catalogGeom.engineeringPackResolution.source).toBe('catalog');
    }
    // Measurable local profile section property (simplified), not overall window bbox.
    expect(catalogGeom.frame.profile.width).toBeCloseTo(expectedCatalogWidthM, 6);
    expect(catalogGeom.frame.parts.length).toBeGreaterThan(0);

    const overlay = createSyntheticWorkshopOverlay(KOMPEN, {
      frameWidthMm: SYNTHETIC_FRAME_WIDTH_MM,
    });
    expect(overlay).not.toBeNull();
    if (!overlay) return;
    addCustomSystem(overlay.pack);

    // Unbound editable design → live workshop overlay via CatalogResolver.
    const liveUnit = slidingPose({ revision: 2 });
    const liveGeom = generateModelGeometries(liveUnit, pattern, { forceRegenerate: true });
    expect(liveGeom.engineeringPackResolution?.ok).toBe(true);
    if (liveGeom.engineeringPackResolution?.ok) {
      expect(liveGeom.engineeringPackResolution.source).toBe('custom');
    }
    expect(liveGeom.frame.profile.width).toBeCloseTo(expectedOverlayWidthM, 6);

    // 2D path agrees on mm width from the same resolver.
    const livePack = findSystemPack(KOMPEN);
    expect(livePack.ok).toBe(true);
    if (!livePack.ok) return;
    expect(resolvedFrameWidthMm(livePack.pack)).toBe(SYNTHETIC_FRAME_WIDTH_MM);
    expect(
      resolveSystemPackProfiles(livePack.pack).find((p) => p.id === WAVE1_UPVC.frameProfileId)?.width,
    ).toBe(SYNTHETIC_FRAME_WIDTH_MM);

    // Custom-bound design resolves referenced custom pack.
    const customBound = bindUnitToStudioEngineering(slidingPose({ revision: 3 }), livePack.pack, 'custom', {
      synthetic: true,
    });
    const customGeom = generateModelGeometries(customBound, pattern, { forceRegenerate: true });
    expect(customGeom.frame.profile.width).toBeCloseTo(expectedOverlayWidthM, 6);
    if (customGeom.engineeringPackResolution?.ok) {
      expect(customGeom.engineeringPackResolution.source).toBe('custom');
    }
  });
});

describe('ST-T05 BOM identity and invalidation', () => {
  beforeEach(() => {
    saveCustomSystems([]);
  });

  it('same-id geometry change cannot reuse prior BOM cache identity', () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;

    const unitA = bindUnitToStudioEngineering(slidingPose(), catalog.pack, 'catalog', {
      synthetic: false,
    });
    const keyA = buildBomCacheIdentity(unitA, pattern, catalog.pack);

    const overlay = createSyntheticWorkshopOverlay(KOMPEN, {
      frameWidthMm: SYNTHETIC_FRAME_WIDTH_MM,
      assemblyClearanceMm: SYNTHETIC_ASSEMBLY_CLEARANCE_MM,
    });
    expect(overlay).not.toBeNull();
    if (!overlay) return;
    addCustomSystem(overlay.pack);
    const live = findSystemPack(KOMPEN);
    expect(live.ok).toBe(true);
    if (!live.ok) return;

    const unitB = bindUnitToStudioEngineering(slidingPose({ revision: 2 }), live.pack, 'custom', {
      assemblyClearanceMm: SYNTHETIC_ASSEMBLY_CLEARANCE_MM,
      synthetic: true,
    });
    const keyB = buildBomCacheIdentity(unitB, pattern, live.pack);
    expect(keyA).not.toBe(keyB);
  });
});

describe('ST-T06 Invalid configuration', () => {
  it('rejects invalid assembly clearance and missing roles', () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;

    expect(validateStudioEngineeringConfig(catalog.pack).ok).toBe(true);
    expect(
      validateStudioEngineeringConfig(catalog.pack, { assemblyClearanceMm: -1 }).ok,
    ).toBe(false);

    const emptyPack = {
      meta: { id: 'empty-pack', name: 'Empty' },
      profiles: [],
    } as unknown as SystemPack;
    const bad = validateStudioEngineeringConfig(emptyPack);
    expect(bad.ok).toBe(false);
    if (bad.ok) return;
    expect(bad.errors).toContain('no_resolvable_profiles');
  });
});

describe('ST-T07 Rapid edits', () => {
  beforeEach(() => {
    useWorkflowStore.getState().clearWorkflow();
  });

  it('older studio invalidation cannot suppress a newer editGeneration', () => {
    const store = useWorkflowStore.getState();
    store.hydrateAuthoritativePosition(
      {
        ownerUserId: 'st-user',
        projectId: 'st-project',
        positionId: 'st-pose-1',
        source: 'v2',
        revision: 1,
      },
      slidingPose(),
    );
    useWorkflowStore.setState({
      bom: { confidence: 1 } as never,
      quote: { total: 1, currency: 'EGP' },
      editGeneration: 5,
    });

    const genBefore = useWorkflowStore.getState().editGeneration;
    invalidateWorkflowEngineeringFromStudioEvent();
    const mid = useWorkflowStore.getState();
    expect(mid.bom).toBeNull();
    expect(mid.quote).toBeNull();
    expect(mid.editGeneration).toBe(genBefore + 1);

    // Newer local design edit advances generation further — stale async would compare against this.
    useWorkflowStore.getState().setDesignData(slidingPose({ overallWidth: 1900, revision: 1 }));
    const newer = useWorkflowStore.getState().editGeneration;
    expect(newer).toBeGreaterThan(mid.editGeneration);

    // Simulated late studio event still only bumps from current; cannot restore old BOM.
    invalidateWorkflowEngineeringFromStudioEvent();
    expect(useWorkflowStore.getState().bom).toBeNull();
    expect(useWorkflowStore.getState().editGeneration).toBe(newer + 1);
  });
});

describe('ST-T08 Save/reopen (JSON wire-format — not live Supabase)', () => {
  it('JSON hop preserves studio engineering binding on sliding-2s and fixed control', () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;

    const bound = bindUnitToStudioEngineering(slidingPose({ revision: 4 }), catalog.pack, 'catalog', {
      assemblyClearanceMm: SYNTHETIC_ASSEMBLY_CLEARANCE_MM,
      synthetic: true,
    });
    const wire = JSON.parse(JSON.stringify(positionRowFromUnit(bound, 4))) as PositionV2Row;
    const hydrated = mapPositionRowToWindowUnit(wire);
    expect(hydrated?.id).toBe('st-pose-1');
    expect(hydrated?.revision).toBe(4);
    expect(hydrated?.systemPackId).toBe(KOMPEN);
    const meta = hydrated?.positionMeta as { studioEngineeringBinding?: { packId: string; synthetic: boolean } };
    expect(meta?.studioEngineeringBinding?.packId).toBe(KOMPEN);
    expect(meta?.studioEngineeringBinding?.synthetic).toBe(true);

    const fixed = fixedControlPose();
    const fixedHydrated = mapPositionRowToWindowUnit(
      JSON.parse(JSON.stringify(positionRowFromUnit(fixed, 1))) as PositionV2Row,
    );
    expect(fixedHydrated?.systemPackId).toBe(WAVE1_ALUMINIUM.systemPackId);
  });
});

describe('ST-T09 Historical configuration', () => {
  beforeEach(() => {
    saveCustomSystems([]);
  });

  it('catalog-bound design retains original 3D frame width when a newer draft overlay exists', () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;

    const historical = bindUnitToStudioEngineering(slidingPose({ revision: 1 }), catalog.pack, 'catalog', {
      synthetic: false,
    });
    const historicalFp = readStudioBinding(historical)?.profileGeometryFingerprint;
    expect(historicalFp).toBeTruthy();

    const overlay = createSyntheticWorkshopOverlay(KOMPEN, {
      frameWidthMm: SYNTHETIC_FRAME_WIDTH_MM,
    });
    expect(overlay).not.toBeNull();
    if (!overlay) return;
    addCustomSystem(overlay.pack);

    // Live consumers see draft…
    const live = findSystemPack(KOMPEN);
    expect(live.ok && live.source === 'custom').toBe(true);

    // …but historical binding still resolves catalog geometry (pack + 3D).
    const binding = readStudioBinding(historical);
    expect(binding).not.toBeNull();
    if (!binding) return;
    const resolved = resolvePackForBinding(binding);
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.source).toBe('catalog');
    expect(fingerprintPackProfileGeometry(resolved.pack)).toBe(historicalFp);
    expect(resolvedFrameWidthMm(resolved.pack)).not.toBe(SYNTHETIC_FRAME_WIDTH_MM);

    const histGeom = generateModelGeometries(historical, pattern, { forceRegenerate: true });
    expect(histGeom.frame.profile.width).toBeCloseTo(60 / 1000, 6);
    if (histGeom.engineeringPackResolution?.ok) {
      expect(histGeom.engineeringPackResolution.source).toBe('catalog');
      expect(histGeom.engineeringPackResolution.fingerprintMismatch).toBe(false);
    }
  });

  it('missing referenced custom configuration is explicitly unresolved (no catalog substitute)', () => {
    const overlay = createSyntheticWorkshopOverlay(KOMPEN, {
      frameWidthMm: SYNTHETIC_FRAME_WIDTH_MM,
    });
    expect(overlay).not.toBeNull();
    if (!overlay) return;
    addCustomSystem(overlay.pack);
    const live = findSystemPack(KOMPEN);
    expect(live.ok).toBe(true);
    if (!live.ok) return;

    const customBound = bindUnitToStudioEngineering(slidingPose(), live.pack, 'custom', {
      synthetic: true,
    });
    // Remove workshop pack after binding was created.
    saveCustomSystems([]);

    const geom = generateModelGeometries(customBound, pattern, { forceRegenerate: true });
    expect(geom.engineeringPackResolution?.ok).toBe(false);
    if (geom.engineeringPackResolution && !geom.engineeringPackResolution.ok) {
      expect(geom.engineeringPackResolution.unresolvedReason.length).toBeGreaterThan(0);
    }
    // Must not silently adopt catalog 60 mm via SYSTEM_PACKS.find when custom bind is missing.
    // Falls back to unit component/default profile — not the catalog pack frame width contract.
    expect(geom.engineeringPackResolution?.ok).toBe(false);
  });

  it('profile fingerprint mismatch is reported on resolved catalog binding', () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    const unit = bindUnitToStudioEngineering(slidingPose(), catalog.pack, 'catalog', {
      synthetic: false,
    });
    const tampered = {
      ...unit,
      positionMeta: {
        ...unit.positionMeta,
        studioEngineeringBinding: {
          ...readStudioBinding(unit)!,
          profileGeometryFingerprint: 'deliberately-wrong-fingerprint',
        },
      },
    } as WindowUnit;
    const geom = generateModelGeometries(tampered, pattern, { forceRegenerate: true });
    expect(geom.engineeringPackResolution?.ok).toBe(true);
    if (geom.engineeringPackResolution?.ok) {
      expect(geom.engineeringPackResolution.fingerprintMismatch).toBe(true);
      expect(geom.engineeringPackResolution.source).toBe('catalog');
    }
    expect(geom.frame.profile.width).toBeCloseTo(60 / 1000, 6);
  });

  it('documents durable server-side historical revision storage as BLOCKED without migration', () => {
    // localStorage workshop packs are session/device scoped — not tenant durable history.
    expect(loadCustomSystems()).toEqual([]);
    // Gate: durable versioned catalog history requires separately approved persistence work.
    const durableHistoricalRevisionStorage = 'BLOCKED' as const;
    expect(durableHistoricalRevisionStorage).toBe('BLOCKED');
  });
});

describe('ST-T10 Authority protection', () => {
  it('Studio binding never grants Wave-1 manufacturing authority', () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    const binding = buildStudioEngineeringBinding(catalog.pack, 'catalog', {
      assemblyClearanceMm: SYNTHETIC_ASSEMBLY_CLEARANCE_MM,
      synthetic: true,
    });
    expect(binding.manufacturingAuthorityStatus).toBe('unavailable');
    expect(WAVE1_UPVC.manufacturingAuthorityStatus).toBe('unavailable');
    expect(binding.synthetic).toBe(true);
  });
});
