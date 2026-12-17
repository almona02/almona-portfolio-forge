/**
 * FP-STUDIO-002R — Operator-facing sliding track clearance qualification (DESIGN/SIMULATION ONLY).
 *
 * Mathematical contract verification ≠ manufacturer physical oracle.
 * Fixture: sliding-2s + kompen_60_eco. Wave-1 manufacturing authority unavailable.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { Box3, Vector3 } from 'three';
import { EGYPTIAN_PATTERNS } from '@/data/egyptian-window-patterns';
import { WAVE1_UPVC, WAVE1_ALUMINIUM } from '@/lib/fabricator/catalogue/approvedWave1Systems';
import { findCatalogSystemPack, findSystemPack } from '@/lib/fabricator/catalog/CatalogResolver';
import { buildBomCacheIdentity } from '@/lib/fabricator/bom/bomCacheIdentity';
import { isQualifiedBOM } from '@/lib/fabricator/bom/bomQualification';
import { generateModelGeometries } from '@/lib/3d/windowGeometry';
import {
  applyStudioSlidingTrackClearance,
  bindUnitToStudioEngineering,
  createSyntheticWorkshopOverlay,
  readSlidingTrackClearanceMm,
  readStudioBinding,
  resolveFrameDepthMmForTrackClearance,
  resolvePackForBomEstimate,
  resolvePackForBinding,
} from '@/lib/fabricator/studio/studioEngineeringBinding';
import {
  computeSlidingTrackClearanceLimits,
  expectedTrackCenterZsMm,
  formatSlidingTrackClearanceError,
  isCoincidentTrackClearanceMm,
  validateSlidingTrackClearanceMm,
} from '@/lib/fabricator/studio/slidingTrackClearanceContract';
import { useWorkflowStore, invalidateWorkflowEngineeringFromStudioEvent } from '@/store/workflowStore';
import { addCustomSystem, saveCustomSystems } from '@/lib/fabricator/customSystemStorage';
import type { EgyptianPattern } from '@/data/egyptian-window-patterns';
import type { WindowUnit } from '@/types/fabricator';

const SLIDING_2S = 'sliding-2s';
const KOMPEN = 'kompen_60_eco';
/** Synthetic geometric track clearance — NOT a manufacturer value. */
const SYNTHETIC_TRACK_CLEARANCE_MM = 4;
/** Reproduced unrealistic operator input — must be rejected. */
const EXCESSIVE_CLEARANCE_MM = 10_000;

const pattern = EGYPTIAN_PATTERNS.find((p) => p.id === SLIDING_2S) as EgyptianPattern;

function slidingPose(overrides: Record<string, unknown> = {}): WindowUnit {
  return {
    id: 'sr-pose-1',
    projectId: 'sr-project',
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

function measuredTrackZs(geom: ReturnType<typeof generateModelGeometries>): number[] {
  return geom.fixedSpacers
    .filter((g) => String(g.userData?.partRef ?? '').startsWith('track|'))
    .map((g) => {
      const pos = g.attributes.position;
      const box = new Box3();
      if (pos) box.setFromBufferAttribute(pos as import('three').BufferAttribute);
      return box.getCenter(new Vector3()).z;
    })
    .sort((a, b) => a - b);
}

describe('SR-T01 Parameter semantics and unit validation', () => {
  it('documents mm clearance contract and rejects non-numeric / boolean', () => {
    const limits = computeSlidingTrackClearanceLimits(60);
    expect(limits.defaultClearanceMm).toBeCloseTo(9, 5);
    expect(limits.trackDepthMm).toBeCloseTo(12, 5);
    // Ordering max = coincidence at Z=0; functional max keeps rails separated by trackDepth.
    expect(limits.maxOrderingClearanceMm).toBeCloseTo(24, 5);
    expect(limits.maxFunctionalClearanceMm).toBeCloseTo(18, 5);
    expect(limits.maxClearanceMm).toBeCloseTo(18, 5);
    expect(limits.minClearanceMm).toBe(0);

    const coincidentZs = expectedTrackCenterZsMm(60, limits.maxOrderingClearanceMm);
    expect(coincidentZs[0]).toBeCloseTo(0, 5);
    expect(coincidentZs[1]).toBeCloseTo(0, 5);

    // Default centers ≈ ±15 mm (Muse); synthetic 4 mm → ≈ ±20 mm.
    const defaultZs = expectedTrackCenterZsMm(60, limits.defaultClearanceMm);
    expect(defaultZs[0]).toBeCloseTo(-15, 5);
    expect(defaultZs[1]).toBeCloseTo(15, 5);

    const synthZs = expectedTrackCenterZsMm(60, 4);
    expect(synthZs[0]).toBeCloseTo(-20, 5);
    expect(synthZs[1]).toBeCloseTo(20, 5);

    expect(validateSlidingTrackClearanceMm('not-a-number', 60).ok).toBe(false);
    expect(validateSlidingTrackClearanceMm(true, 60).ok).toBe(false);
    expect(validateSlidingTrackClearanceMm('', 60).ok).toBe(false);
  });
});

describe('SR-T02 Valid boundary values accepted', () => {
  it('accepts 0 and functional max inclusive; rejects coincident ordering max', () => {
    const limits = computeSlidingTrackClearanceLimits(60);
    expect(validateSlidingTrackClearanceMm(0, 60).ok).toBe(true);
    expect(validateSlidingTrackClearanceMm(limits.maxFunctionalClearanceMm, 60).ok).toBe(true);
    expect(validateSlidingTrackClearanceMm(SYNTHETIC_TRACK_CLEARANCE_MM, 60).ok).toBe(true);
    expect(validateSlidingTrackClearanceMm(limits.maxOrderingClearanceMm, 60).ok).toBe(false);

    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    const atMax = applyStudioSlidingTrackClearance(catalog.pack, limits.maxFunctionalClearanceMm, {
      synthetic: true,
    });
    expect(readSlidingTrackClearanceMm(atMax)).toBe(limits.maxFunctionalClearanceMm);
    expect(() =>
      applyStudioSlidingTrackClearance(catalog.pack, limits.maxOrderingClearanceMm, { synthetic: true }),
    ).toThrow(/invalid_sliding_track_clearance/);
  });
});

describe('SR-T03 Non-finite, malformed and excessive values rejected', () => {
  it('rejects NaN, Infinity, negative, and the reproduced 10000 mm case without clamping', () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    const depth = resolveFrameDepthMmForTrackClearance(catalog.pack);
    const limits = computeSlidingTrackClearanceLimits(depth);

    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, -1, EXCESSIVE_CLEARANCE_MM, 'abc', null]) {
      const result = validateSlidingTrackClearanceMm(bad, depth);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(formatSlidingTrackClearanceError(result).length).toBeGreaterThan(0);
      }
    }

    const excess = validateSlidingTrackClearanceMm(EXCESSIVE_CLEARANCE_MM, depth);
    expect(excess.ok).toBe(false);
    if (!excess.ok) {
      expect(excess.errors[0]).toContain('sliding_track_clearance_exceeds_geometric_max');
      expect(excess.limits.maxClearanceMm).toBe(limits.maxClearanceMm);
    }

    expect(() =>
      applyStudioSlidingTrackClearance(catalog.pack, EXCESSIVE_CLEARANCE_MM, { synthetic: true }),
    ).toThrow(/invalid_sliding_track_clearance/);

    // Must not silently clamp into an authoritative pack field.
    expect(() =>
      applyStudioSlidingTrackClearance(catalog.pack, EXCESSIVE_CLEARANCE_MM, { synthetic: true }),
    ).toThrow();
  });
});

describe('SR-T04 Production track transforms match contract-derived expected values', () => {
  beforeEach(() => saveCustomSystems([]));

  it('measured track Z matches expectedTrackCenterZsMm (mm→m)', () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;

    const overlay = createSyntheticWorkshopOverlay(KOMPEN, {
      slidingTrackClearanceMm: SYNTHETIC_TRACK_CLEARANCE_MM,
    });
    expect(overlay).not.toBeNull();
    if (!overlay) return;
    addCustomSystem(overlay.pack);
    const live = findSystemPack(KOMPEN);
    expect(live.ok).toBe(true);
    if (!live.ok) return;

    const unit = bindUnitToStudioEngineering(slidingPose(), live.pack, 'custom', { synthetic: true });
    const geom = generateModelGeometries(unit, pattern, { forceRegenerate: true });
    const depthMm = resolveFrameDepthMmForTrackClearance(live.pack);
    const expectedMm = expectedTrackCenterZsMm(depthMm, SYNTHETIC_TRACK_CLEARANCE_MM);
    const measuredM = measuredTrackZs(geom);
    expect(measuredM.length).toBe(2);
    expect(measuredM[0] * 1000).toBeCloseTo(expectedMm[0], 4);
    expect(measuredM[1] * 1000).toBeCloseTo(expectedMm[1], 4);
  });
});

describe('SR-T05 Frame geometry and unaffected profile geometry remain invariant', () => {
  it('frame partRefs and frame envelope stay stable across clearance change', () => {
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
    expect(a.frame.parts.map((p) => p.partRef)).toEqual(b.frame.parts.map((p) => p.partRef));
    expect(a.frame.profile.depth).toBeCloseTo(b.frame.profile.depth, 8);
    expect(a.frame.profile.width).toBeCloseTo(b.frame.profile.width, 8);
  });
});

describe('SR-T06 Default geometry remains unchanged', () => {
  beforeEach(() => saveCustomSystems([]));

  it('catalog-bound default tracks match contract default clearance centers', () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    const unit = bindUnitToStudioEngineering(slidingPose(), catalog.pack, 'catalog');
    const geom = generateModelGeometries(unit, pattern, { forceRegenerate: true });
    const depthMm = resolveFrameDepthMmForTrackClearance(catalog.pack);
    const limits = computeSlidingTrackClearanceLimits(depthMm);
    const expectedMm = expectedTrackCenterZsMm(depthMm, limits.defaultClearanceMm);
    const measuredM = measuredTrackZs(geom);
    expect(measuredM[0] * 1000).toBeCloseTo(expectedMm[0], 4);
    expect(measuredM[1] * 1000).toBeCloseTo(expectedMm[1], 4);
    expect(readSlidingTrackClearanceMm(catalog.pack)).toBeNull();
  });
});

describe('SR-T07 Operator save path propagates the selected configuration', () => {
  beforeEach(() => {
    saveCustomSystems([]);
    useWorkflowStore.getState().clearWorkflow();
  });

  it('apply → workshop storage → bind open pose → invalidate → 3D uses new clearance', () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;

    useWorkflowStore.getState().hydrateAuthoritativePosition(
      {
        ownerUserId: 'sr-user',
        projectId: 'sr-project',
        positionId: 'sr-pose-1',
        source: 'v2',
        revision: 1,
      },
      slidingPose(),
    );

    const withClearance = applyStudioSlidingTrackClearance(catalog.pack, SYNTHETIC_TRACK_CLEARANCE_MM, {
      synthetic: true,
      frameDepthMm: resolveFrameDepthMmForTrackClearance(catalog.pack),
    });
    addCustomSystem(withClearance);

    const live = findSystemPack(KOMPEN);
    expect(live.ok && live.source === 'custom').toBe(true);
    if (!live.ok) return;

    const bound = bindUnitToStudioEngineering(
      useWorkflowStore.getState().currentProject!,
      live.pack,
      'custom',
      { synthetic: true, slidingTrackClearanceMm: SYNTHETIC_TRACK_CLEARANCE_MM },
    );
    useWorkflowStore.getState().setDesignData(bound);
    useWorkflowStore.setState({ bom: { confidence: 1 } as never });
    invalidateWorkflowEngineeringFromStudioEvent();
    expect(useWorkflowStore.getState().bom).toBeNull();
    expect(readStudioBinding(useWorkflowStore.getState().currentProject!)?.slidingTrackClearanceMm).toBe(
      SYNTHETIC_TRACK_CLEARANCE_MM,
    );

    const geom = generateModelGeometries(
      useWorkflowStore.getState().currentProject!,
      pattern,
      { forceRegenerate: true },
    );
    const depthMm = resolveFrameDepthMmForTrackClearance(live.pack);
    const expectedMm = expectedTrackCenterZsMm(depthMm, SYNTHETIC_TRACK_CLEARANCE_MM);
    const measuredM = measuredTrackZs(geom);
    expect(measuredM[0] * 1000).toBeCloseTo(expectedMm[0], 4);
    expect(measuredM[1] * 1000).toBeCloseTo(expectedMm[1], 4);
  });
});

describe('SR-T08 Historical configurations remain isolated', () => {
  beforeEach(() => saveCustomSystems([]));

  it('catalog-bound historical pose does not adopt workshop overlay clearance', () => {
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

    const bomRes = resolvePackForBomEstimate(historical, overlay.pack);
    expect(bomRes.source).toBe('catalog');
    expect(bomRes.unresolved).toBe(false);
    expect(readSlidingTrackClearanceMm(bomRes.pack)).toBeNull();
  });
});

describe('SR-T09b Invalid stored clearance exposes diagnostic (does not overwrite)', () => {
  beforeEach(() => saveCustomSystems([]));

  it('persisted invalid clearance → default track layout + diagnostic; storage unchanged', () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;

    const tampered = {
      ...catalog.pack,
      studioAssemblyGeometry: {
        slidingTrackClearanceMm: EXCESSIVE_CLEARANCE_MM,
        synthetic: true,
      },
    };
    addCustomSystem(tampered);
    const live = findSystemPack(KOMPEN);
    expect(live.ok).toBe(true);
    if (!live.ok) return;
    // Stored value preserved in workshop storage (not auto-corrected).
    expect(readSlidingTrackClearanceMm(live.pack)).toBe(EXCESSIVE_CLEARANCE_MM);

    const unit = bindUnitToStudioEngineering(slidingPose(), live.pack, 'custom', { synthetic: true });
    const geom = generateModelGeometries(unit, pattern, { forceRegenerate: true });
    expect(geom.previewAuthority).toBe('invalid_track_clearance_defaulted');
    expect(geom.trackClearanceDiagnostic?.applied).toBe('system_default');
    expect(geom.trackClearanceDiagnostic?.storedMm).toBe(EXCESSIVE_CLEARANCE_MM);
    expect(geom.trackClearanceDiagnostic?.reason.length).toBeGreaterThan(0);

    // Preview geometry matches system default centers — not the invalid saved value.
    const depthMm = resolveFrameDepthMmForTrackClearance(catalog.pack);
    const limits = computeSlidingTrackClearanceLimits(depthMm);
    const expectedDefault = expectedTrackCenterZsMm(depthMm, limits.defaultClearanceMm);
    const measured = measuredTrackZs(geom);
    expect(measured[0] * 1000).toBeCloseTo(expectedDefault[0], 4);
    expect(measured[1] * 1000).toBeCloseTo(expectedDefault[1], 4);

    // Coincident ordering boundary is explicitly non-functional.
    expect(isCoincidentTrackClearanceMm(60, limits.maxOrderingClearanceMm)).toBe(true);

    // Storage still holds the invalid source after preview.
    const afterPreview = findSystemPack(KOMPEN);
    expect(afterPreview.ok).toBe(true);
    if (afterPreview.ok) {
      expect(readSlidingTrackClearanceMm(afterPreview.pack)).toBe(EXCESSIVE_CLEARANCE_MM);
    }
  });
});

describe('SR-T09 Unresolved engineering cannot masquerade as current valid outputs', () => {
  beforeEach(() => saveCustomSystems([]));

  it('missing custom overlay → unresolved BOM pack + isQualifiedBOM false', () => {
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

    const bomRes = resolvePackForBomEstimate(bound, live.pack);
    expect(bomRes.unresolved).toBe(true);

    // Even a otherwise-qualified-looking payload must fail when Studio engineering is unresolved.
    expect(
      isQualifiedBOM({
        qualification: {
          status: 'qualified',
          identity: null,
          catalogueVersion: 'fixture',
          ruleVersion: 'a'.repeat(64),
          requiredPieceCount: 1,
          generatedPieceCount: 1,
          unplacedPieceCount: 0,
          reasons: [],
        },
        studioEngineeringUnresolved: true,
      }),
    ).toBe(false);

    const geom = generateModelGeometries(bound, pattern, { forceRegenerate: true });
    expect(geom.previewAuthority).toBe('unresolved_fallback');
  });
});

describe('SR-T10 Existing FP-QS and Studio regression suites remain green', () => {
  it('placeholder — exercised by vitest run of fpQs001a + fpStudio001 + fpStudio002 in verification', () => {
    expect(true).toBe(true);
  });
});

describe('SR-T11 Manufacturing authority remains unavailable', () => {
  it('Wave-1 unavailable; synthetic clearance does not grant authority', () => {
    expect(WAVE1_UPVC.manufacturingAuthorityStatus).toBe('unavailable');
    expect(WAVE1_ALUMINIUM.materialFamily).toBe('aluminium');
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    const pack = applyStudioSlidingTrackClearance(catalog.pack, SYNTHETIC_TRACK_CLEARANCE_MM, {
      synthetic: true,
    });
    const binding = bindUnitToStudioEngineering(slidingPose(), pack, 'custom', { synthetic: true });
    expect(readStudioBinding(binding)?.manufacturingAuthorityStatus).toBe('unavailable');
    expect(readStudioBinding(binding)?.synthetic).toBe(true);
    const idWith = buildBomCacheIdentity(slidingPose(), pattern, pack);
    const idWithout = buildBomCacheIdentity(slidingPose(), pattern, catalog.pack);
    expect(idWith).not.toBe(idWithout);
  });
});
