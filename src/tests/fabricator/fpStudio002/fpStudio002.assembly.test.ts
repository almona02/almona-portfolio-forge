/**
 * FP-STUDIO-002 — Operational sliding-track clearance assembly (DESIGN/SIMULATION ONLY).
 *
 * Fixture: sliding-2s + kompen_60_eco (UPVC). Synthetic track clearance is non-authoritative.
 * CuttingCalibration.variations.assemblyClearance is cut-length only — not tested as 3D geometry.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { Box3, Vector3 } from 'three';
import { EGYPTIAN_PATTERNS } from '@/data/egyptian-window-patterns';
import { WAVE1_UPVC, WAVE1_ALUMINIUM } from '@/lib/fabricator/catalogue/approvedWave1Systems';
import { findCatalogSystemPack, findSystemPack } from '@/lib/fabricator/catalog/CatalogResolver';
import { buildBomCacheIdentity } from '@/lib/fabricator/bom/bomCacheIdentity';
import { generateModelGeometries } from '@/lib/3d/windowGeometry';
import {
  applyStudioSlidingTrackClearance,
  bindUnitToStudioEngineering,
  createSyntheticWorkshopOverlay,
  readSlidingTrackClearanceMm,
  readStudioBinding,
  resolvePackForBomEstimate,
  resolvePackForBinding,
  validateStudioEngineeringConfig,
} from '@/lib/fabricator/studio/studioEngineeringBinding';
import { useWorkflowStore, invalidateWorkflowEngineeringFromStudioEvent } from '@/store/workflowStore';
import { addCustomSystem, saveCustomSystems } from '@/lib/fabricator/customSystemStorage';
import type { EgyptianPattern } from '@/data/egyptian-window-patterns';
import type { SystemPack, WindowUnit } from '@/types/fabricator';

const SLIDING_2S = 'sliding-2s';
const KOMPEN = 'kompen_60_eco';
/** Synthetic geometric track clearance — NOT a manufacturer value. */
const SYNTHETIC_TRACK_CLEARANCE_MM = 4;

const pattern = EGYPTIAN_PATTERNS.find((p) => p.id === SLIDING_2S) as EgyptianPattern;

function slidingPose(overrides: Record<string, unknown> = {}): WindowUnit {
  return {
    id: 'ss-pose-1',
    projectId: 'ss-project',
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

/** Independent expected track Z positions (m) — not calling getSlidingTrackLayout. */
function expectedTrackZs(frameDepthM: number, trackCount: number, clearanceM: number): number[] {
  const safeDepth = Math.max(frameDepthM, 0.04);
  const trackDepth = Math.min(0.015, safeDepth * 0.2);
  if (trackCount <= 1) return [0];
  const zStart = -safeDepth / 2 + clearanceM + trackDepth / 2;
  const zEnd = safeDepth / 2 - clearanceM - trackDepth / 2;
  const step = (zEnd - zStart) / (trackCount - 1);
  return Array.from({ length: trackCount }, (_, i) => zStart + step * i);
}

function measuredTrackZs(geom: ReturnType<typeof generateModelGeometries>): number[] {
  return geom.fixedSpacers
    .filter((g) => String(g.userData?.partRef ?? '').startsWith('track|'))
    .map((g) => {
      const pos = g.attributes.position;
      const box = new Box3();
      if (pos) box.setFromBufferAttribute(pos as import('three').BufferAttribute);
      const center = box.getCenter(new Vector3());
      return center.z;
    })
    .sort((a, b) => a - b);
}

describe('SS-T01 System Studio parameter validation', () => {
  it('accepts finite non-negative slidingTrackClearanceMm and rejects negatives', () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    const ok = applyStudioSlidingTrackClearance(catalog.pack, SYNTHETIC_TRACK_CLEARANCE_MM, {
      synthetic: true,
    });
    expect(readSlidingTrackClearanceMm(ok)).toBe(SYNTHETIC_TRACK_CLEARANCE_MM);
    expect(validateStudioEngineeringConfig(ok).ok).toBe(true);
    expect(() => applyStudioSlidingTrackClearance(catalog.pack, -1, { synthetic: true })).toThrow(
      /invalid_sliding_track_clearance/,
    );
  });
});

describe('SS-T02 Resolver consumes selected configuration', () => {
  beforeEach(() => saveCustomSystems([]));

  it('workshop pack with track clearance reaches findSystemPack / binding', () => {
    const overlay = createSyntheticWorkshopOverlay(KOMPEN, {
      slidingTrackClearanceMm: SYNTHETIC_TRACK_CLEARANCE_MM,
    });
    expect(overlay).not.toBeNull();
    if (!overlay) return;
    addCustomSystem(overlay.pack);
    const live = findSystemPack(KOMPEN);
    expect(live.ok && live.source === 'custom').toBe(true);
    if (!live.ok) return;
    expect(readSlidingTrackClearanceMm(live.pack)).toBe(SYNTHETIC_TRACK_CLEARANCE_MM);
    const unit = bindUnitToStudioEngineering(slidingPose(), live.pack, 'custom', { synthetic: true });
    expect(readStudioBinding(unit)?.slidingTrackClearanceMm).toBe(SYNTHETIC_TRACK_CLEARANCE_MM);
  });
});

describe('SS-T03 Measurable track Z transform change', () => {
  beforeEach(() => saveCustomSystems([]));

  it('synthetic track clearance changes measured track Z by the independently expected amount', () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;

    const catalogUnit = bindUnitToStudioEngineering(slidingPose(), catalog.pack, 'catalog', {
      synthetic: false,
    });
    const catalogGeom = generateModelGeometries(catalogUnit, pattern, { forceRegenerate: true });
    const frameDepthM = catalogGeom.frame.profile.depth;
    const defaultClearanceM = Math.min(0.01, Math.max(frameDepthM, 0.04) * 0.15);
    const expectedDefault = expectedTrackZs(frameDepthM, 2, defaultClearanceM);
    const measuredDefault = measuredTrackZs(catalogGeom);
    expect(measuredDefault.length).toBe(2);
    expect(measuredDefault[0]).toBeCloseTo(expectedDefault[0], 5);
    expect(measuredDefault[1]).toBeCloseTo(expectedDefault[1], 5);

    const overlay = createSyntheticWorkshopOverlay(KOMPEN, {
      slidingTrackClearanceMm: SYNTHETIC_TRACK_CLEARANCE_MM,
    });
    expect(overlay).not.toBeNull();
    if (!overlay) return;
    addCustomSystem(overlay.pack);
    const live = findSystemPack(KOMPEN);
    expect(live.ok).toBe(true);
    if (!live.ok) return;

    const liveUnit = bindUnitToStudioEngineering(slidingPose({ revision: 2 }), live.pack, 'custom', {
      synthetic: true,
    });
    const liveGeom = generateModelGeometries(liveUnit, pattern, { forceRegenerate: true });
    const expectedSynthetic = expectedTrackZs(frameDepthM, 2, SYNTHETIC_TRACK_CLEARANCE_MM / 1000);
    const measuredSynthetic = measuredTrackZs(liveGeom);
    expect(measuredSynthetic[0]).toBeCloseTo(expectedSynthetic[0], 5);
    expect(measuredSynthetic[1]).toBeCloseTo(expectedSynthetic[1], 5);
    expect(Math.abs(measuredSynthetic[0] - measuredDefault[0])).toBeGreaterThan(1e-4);
  });
});

describe('SS-T04 2D/3D same configuration', () => {
  beforeEach(() => saveCustomSystems([]));

  it('2D section does not depict track Z — documents limitation; 3D uses resolver pack clearance', () => {
    // 2D drafting / smartDraw do not render sliding track Z rails — no artificial 2D visual invented.
    const twoDDepictsSlidingTrackZ = false;
    expect(twoDDepictsSlidingTrackZ).toBe(false);

    const overlay = createSyntheticWorkshopOverlay(KOMPEN, {
      slidingTrackClearanceMm: SYNTHETIC_TRACK_CLEARANCE_MM,
    });
    expect(overlay).not.toBeNull();
    if (!overlay) return;
    addCustomSystem(overlay.pack);
    const live = findSystemPack(KOMPEN);
    expect(live.ok).toBe(true);
    if (!live.ok) return;
    expect(readSlidingTrackClearanceMm(live.pack)).toBe(SYNTHETIC_TRACK_CLEARANCE_MM);
    const geom = generateModelGeometries(
      bindUnitToStudioEngineering(slidingPose(), live.pack, 'custom', { synthetic: true }),
      pattern,
      { forceRegenerate: true },
    );
    expect(geom.previewAuthority).toBe('resolved_simplified');
    expect(measuredTrackZs(geom).length).toBe(2);
  });
});

describe('SS-T05 Stable component identifiers', () => {
  it('frame partRefs remain frame|* across track clearance change', () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    const a = generateModelGeometries(
      bindUnitToStudioEngineering(slidingPose(), catalog.pack, 'catalog'),
      pattern,
      { forceRegenerate: true },
    );
    const packB = applyStudioSlidingTrackClearance(catalog.pack, SYNTHETIC_TRACK_CLEARANCE_MM, {
      synthetic: true,
    });
    const b = generateModelGeometries(
      bindUnitToStudioEngineering(slidingPose(), packB, 'catalog', { synthetic: true }),
      pattern,
      { forceRegenerate: true },
    );
    const refsA = a.frame.parts.map((p) => p.partRef).filter(Boolean);
    const refsB = b.frame.parts.map((p) => p.partRef).filter(Boolean);
    expect(refsA.length).toBeGreaterThan(0);
    expect(refsB).toEqual(refsA);
  });
});

describe('SS-T06 Invalid relationships', () => {
  it('marks invalid track clearance on pack validation', () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    const bad = {
      ...catalog.pack,
      studioAssemblyGeometry: { slidingTrackClearanceMm: Number.NaN, synthetic: true },
    } as SystemPack;
    const result = validateStudioEngineeringConfig(bad);
    expect(result.ok).toBe(false);
  });
});

describe('SS-T07 Stale async cannot restore cleared engineering outputs', () => {
  beforeEach(() => useWorkflowStore.getState().clearWorkflow());

  it('studio invalidation advances editGeneration and keeps BOM null', () => {
    useWorkflowStore.getState().hydrateAuthoritativePosition(
      {
        ownerUserId: 'ss-user',
        projectId: 'ss-project',
        positionId: 'ss-pose-1',
        source: 'v2',
        revision: 1,
      },
      slidingPose(),
    );
    useWorkflowStore.setState({ bom: { confidence: 1 } as never, editGeneration: 3 });
    invalidateWorkflowEngineeringFromStudioEvent();
    expect(useWorkflowStore.getState().bom).toBeNull();
    const gen = useWorkflowStore.getState().editGeneration;
    useWorkflowStore.getState().setDesignData(slidingPose({ overallWidth: 1850 }));
    expect(useWorkflowStore.getState().editGeneration).toBeGreaterThan(gen);
    invalidateWorkflowEngineeringFromStudioEvent();
    expect(useWorkflowStore.getState().bom).toBeNull();
  });
});

describe('SS-T08 Historical catalog-bound does not adopt workshop track clearance', () => {
  beforeEach(() => saveCustomSystems([]));

  it('catalog-bound 3D and BOM pack stay without synthetic track clearance', () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    const historical = bindUnitToStudioEngineering(slidingPose({ revision: 1 }), catalog.pack, 'catalog');

    const overlay = createSyntheticWorkshopOverlay(KOMPEN, {
      slidingTrackClearanceMm: SYNTHETIC_TRACK_CLEARANCE_MM,
    });
    expect(overlay).not.toBeNull();
    if (!overlay) return;
    addCustomSystem(overlay.pack);

    const resolved = resolvePackForBinding(readStudioBinding(historical)!);
    expect(resolved.ok && resolved.source === 'catalog').toBe(true);
    if (!resolved.ok) return;
    expect(readSlidingTrackClearanceMm(resolved.pack)).toBeNull();

    const geom = generateModelGeometries(historical, pattern, { forceRegenerate: true });
    if (geom.engineeringPackResolution?.ok) {
      expect(geom.engineeringPackResolution.source).toBe('catalog');
    }

    const bomRes = resolvePackForBomEstimate(historical, overlay.pack);
    expect(bomRes.source).toBe('catalog');
    expect(readSlidingTrackClearanceMm(bomRes.pack)).toBeNull();
    expect(buildBomCacheIdentity(historical, pattern, bomRes.pack)).not.toBe(
      buildBomCacheIdentity(historical, pattern, overlay.pack),
    );
  });
});

describe('SS-T09 Unresolved / mismatch preview authority', () => {
  beforeEach(() => saveCustomSystems([]));

  it('missing custom bind yields unresolved_fallback previewAuthority', () => {
    const overlay = createSyntheticWorkshopOverlay(KOMPEN, {
      slidingTrackClearanceMm: SYNTHETIC_TRACK_CLEARANCE_MM,
    });
    expect(overlay).not.toBeNull();
    if (!overlay) return;
    addCustomSystem(overlay.pack);
    const live = findSystemPack(KOMPEN);
    expect(live.ok).toBe(true);
    if (!live.ok) return;
    const bound = bindUnitToStudioEngineering(slidingPose(), live.pack, 'custom', { synthetic: true });
    saveCustomSystems([]);
    const geom = generateModelGeometries(bound, pattern, { forceRegenerate: true });
    expect(geom.previewAuthority).toBe('unresolved_fallback');
    expect(geom.engineeringPackResolution?.ok).toBe(false);
  });

  it('fingerprint mismatch yields fingerprint_mismatch_simplified', () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    const unit = bindUnitToStudioEngineering(slidingPose(), catalog.pack, 'catalog');
    const tampered = {
      ...unit,
      positionMeta: {
        ...unit.positionMeta,
        studioEngineeringBinding: {
          ...readStudioBinding(unit)!,
          profileGeometryFingerprint: 'wrong',
        },
      },
    } as WindowUnit;
    const geom = generateModelGeometries(tampered, pattern, { forceRegenerate: true });
    expect(geom.previewAuthority).toBe('fingerprint_mismatch_simplified');
  });
});

describe('SS-T10 Authority protection', () => {
  it('Wave-1 remains unavailable; fixed aluminium control unchanged family', () => {
    expect(WAVE1_UPVC.manufacturingAuthorityStatus).toBe('unavailable');
    expect(WAVE1_ALUMINIUM.materialFamily).toBe('aluminium');
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    const pack = applyStudioSlidingTrackClearance(catalog.pack, SYNTHETIC_TRACK_CLEARANCE_MM, {
      synthetic: true,
    });
    const binding = bindUnitToStudioEngineering(slidingPose(), pack, 'catalog', { synthetic: true });
    expect(readStudioBinding(binding)?.manufacturingAuthorityStatus).toBe('unavailable');
    expect(readStudioBinding(binding)?.synthetic).toBe(true);
  });
});
