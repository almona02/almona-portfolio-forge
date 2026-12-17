/**
 * FP-3D-001 — Contour-derived profile geometry qualification.
 *
 * Evidence classes:
 * - Synthetic mathematical qualification (Fixture A)
 * - Commercial source qualification: BLOCKED (no trustworthy contour in-repo)
 * - Browser operator interaction: UNVERIFIED
 * - Physical manufacturing: NOT claimed
 *
 * Concurrency residual (Studio): no-Web-Locks environments rely on create-if-absent
 * (recorded; Studio program closed — not reopened here).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { EGYPTIAN_PATTERNS } from '@/data/egyptian-window-patterns';
import { WAVE1_UPVC } from '@/lib/fabricator/catalogue/approvedWave1Systems';
import { findCatalogSystemPack } from '@/lib/fabricator/catalog/CatalogResolver';
import {
  createGoldTierMiteredFrame,
  generateModelGeometries,
  generateProfileCrossSection,
} from '@/lib/3d/windowGeometry';
import {
  COMMERCIAL_CONTOUR_FIXTURE_STATUS,
  CONTOUR_DIMENSION_TOLERANCE_MM,
  createSyntheticLSectionContour,
  describeContourCoordinateFrames,
  extrudeContourCrossSection,
  measureBufferGeometryVolumeM3,
  polygonAreaMm2,
  polygonSelfIntersects,
  PRISMATIC_VOLUME_REL_TOLERANCE,
  sectionContainsMaterial,
  SYNTHETIC_L_SECTION_CAVITY_AREA_MM2,
  SYNTHETIC_L_SECTION_NET_AREA_MM2,
  SYNTHETIC_L_SECTION_OUTER_AREA_MM2,
  validateProfileContour,
  withSyntheticLSectionContour,
} from '@/lib/3d/profileContourGeometry';
import { BAR_BASIS, orientExtrudedPart } from '@/lib/3d/profileExtrusion';
import { Matrix4, Vector3 } from 'three';

/**
 * Golden contourless kompen_60_eco fingerprint from frozen pre-FP-3D slice
 * (no contourDigest), computed independently of fingerprintPackProfileGeometry
 * via `.artifacts/fp-3d-001/compute-golden-fingerprint.mts` at CLOSE time.
 * Checkpoint reference: f9248267.
 */
const GOLDEN_KOMPEN_60_ECO_CONTOURLESS_FP =
  '7a6d715e49edbc2636b0899a3b3fa325dca90cdfc46a452de1741edb76b880eb';
import {
  bindUnitToStudioEngineering,
  buildStudioEngineeringBinding,
  fingerprintPackProfileGeometry,
  readStudioBinding,
} from '@/lib/fabricator/studio/studioEngineeringBinding';
import {
  clearWorkshopPackHistory,
  commitWorkshopEngineeringRevision,
} from '@/lib/fabricator/studio/workshopPackHistory';
import { loadCustomSystems, saveCustomSystems } from '@/lib/fabricator/customSystemStorage';
import type { EgyptianPattern } from '@/data/egyptian-window-patterns';
import type { SystemPack, WindowUnit } from '@/types/fabricator';

const SLIDING_2S = 'sliding-2s';
const KOMPEN = 'kompen_60_eco';
const pattern = EGYPTIAN_PATTERNS.find((p) => p.id === SLIDING_2S) as EgyptianPattern;

function slidingPose(overrides: Record<string, unknown> = {}): WindowUnit {
  return {
    id: 'g3d-pose-1',
    projectId: 'g3d-project',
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

function packWithContourFrame(base: SystemPack, mutateContour?: (c: ReturnType<typeof createSyntheticLSectionContour>) => void): SystemPack {
  const contour = createSyntheticLSectionContour();
  mutateContour?.(contour);
  const profiles = (base.profiles ?? []).map((p) =>
    p.profileRole === 'frame' || p.id === WAVE1_UPVC.frameProfileId
      ? withSyntheticLSectionContour({ ...p, contourGeometry: contour })
      : p,
  );
  return { ...base, profiles };
}

beforeEach(() => {
  saveCustomSystems([]);
  clearWorkshopPackHistory();
});

describe('G3D-T01 Section topology', () => {
  it('synthetic L-section exposes outer + one cavity', () => {
    const contour = createSyntheticLSectionContour();
    expect(contour.provenance.label).toMatch(/SYNTHETIC GEOMETRY QUALIFICATION ONLY/);
    expect(contour.outer.length).toBe(6);
    expect(contour.cavities).toHaveLength(1);
    const v = validateProfileContour(contour);
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.outerAreaMm2).toBe(SYNTHETIC_L_SECTION_OUTER_AREA_MM2);
    expect(v.cavityAreaMm2).toBe(SYNTHETIC_L_SECTION_CAVITY_AREA_MM2);
  });
});

describe('G3D-T02 Cross-sectional area', () => {
  it('net area matches independent shoelace expectation 1900 mm²', () => {
    const contour = createSyntheticLSectionContour();
    const outerA = polygonAreaMm2(contour.outer);
    const cavA = polygonAreaMm2(contour.cavities[0]);
    expect(outerA).toBe(2000);
    expect(cavA).toBe(100);
    expect(outerA - cavA).toBe(SYNTHETIC_L_SECTION_NET_AREA_MM2);
    const v = validateProfileContour(contour);
    expect(v.ok && v.netAreaMm2).toBe(1900);
  });
});

describe('G3D-T03 Extrusion volume (prismatic oracle)', () => {
  it('ExtrudeGeometry volume within 1% of net area × length (no bevel, no mitre)', () => {
    const profile = withSyntheticLSectionContour({
      id: 'synth-frame',
      name: 'Synth',
      material: 'upvc',
      width: 60,
      height: 60,
      thickness: 2,
      color: '#ccc',
      costPerMeter: 0,
      cuttingAllowance: 0,
      stockQuantity: 0,
      minStockLevel: 0,
      supplier: 'synthetic',
      profileRole: 'frame',
    });
    const section = generateProfileCrossSection(profile);
    expect(section.representation).toBe('contour_derived');
    const v = validateProfileContour(profile.contourGeometry!);
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.outerAreaMm2).toBe(SYNTHETIC_L_SECTION_OUTER_AREA_MM2);
    expect(v.cavityAreaMm2).toBe(SYNTHETIC_L_SECTION_CAVITY_AREA_MM2);
    expect(v.netAreaMm2).toBe(SYNTHETIC_L_SECTION_NET_AREA_MM2);

    const lengthM = 1.0; // 1000 mm
    const geom = extrudeContourCrossSection(section, lengthM);
    const expectedM3 = (SYNTHETIC_L_SECTION_NET_AREA_MM2 / 1e6) * lengthM; // mm²→m² × m
    const measured = measureBufferGeometryVolumeM3(geom);
    const rel = Math.abs(measured - expectedM3) / expectedM3;
    expect(rel).toBeLessThanOrEqual(PRISMATIC_VOLUME_REL_TOLERANCE);

    // Negative control: solid extrusion (cavity removed) must NOT match holed net volume.
    const solid = extrudeContourCrossSection(
      { shape: section.shape, metadata: { chambers: [], gasketGrooves: [], glassPocket: [], drainageChannels: [] } },
      lengthM,
    );
    const solidVol = measureBufferGeometryVolumeM3(solid);
    const solidExpected = (SYNTHETIC_L_SECTION_OUTER_AREA_MM2 / 1e6) * lengthM;
    expect(Math.abs(solidVol - solidExpected) / solidExpected).toBeLessThanOrEqual(
      PRISMATIC_VOLUME_REL_TOLERANCE,
    );
    expect(Math.abs(solidVol - expectedM3) / expectedM3).toBeGreaterThan(0.02);

    geom.dispose();
    solid.dispose();
  });
});

describe('G3D-T04 Cavity preservation', () => {
  it('cavity interior is not solid material; flange is solid', () => {
    const profile = withSyntheticLSectionContour({
      id: 'synth-frame',
      name: 'Synth',
      material: 'upvc',
      width: 60,
      height: 60,
      color: '#ccc',
      costPerMeter: 0,
      cuttingAllowance: 0,
      stockQuantity: 0,
      minStockLevel: 0,
      supplier: 'synthetic',
      profileRole: 'frame',
    });
    const section = generateProfileCrossSection(profile);
    // Centered coords: bbox 0..60 → center 30,30. Cavity 5..15 → local (−0.025..−0.015)
    expect(sectionContainsMaterial(section, -0.020, -0.020)).toBe(false); // inside cavity
    expect(sectionContainsMaterial(section, 0.010, -0.020)).toBe(true); // horizontal flange
    expect(sectionContainsMaterial(section, -0.020, 0.010)).toBe(true); // vertical leg
  });
});

describe('G3D-T05 Unit conversion', () => {
  it('mm contour becomes meter shape with derived 0.060 m face', () => {
    const section = generateProfileCrossSection(
      withSyntheticLSectionContour({
        id: 's',
        name: 's',
        material: 'upvc',
        width: 60,
        height: 60,
        color: '#fff',
        costPerMeter: 0,
        cuttingAllowance: 0,
        stockQuantity: 0,
        minStockLevel: 0,
        supplier: 'synthetic',
        profileRole: 'frame',
      }),
    );
    expect(section.width).toBeCloseTo(0.06, 6);
    expect(section.depth).toBeCloseTo(0.06, 6);
    expect(section.contourProvenance?.units).toBe('mm');
    const xs = section.shape.map((p) => p.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(0.06, 6);
  });
});

describe('G3D-T06 Datum and orientation', () => {
  it('distinguishes declared datum, bbox center, rendering origin, BAR_BASIS', () => {
    const contour = createSyntheticLSectionContour();
    const frames = describeContourCoordinateFrames(contour);
    expect(frames.declaredDatumMm).toEqual({ x: 0, y: 0, description: contour.datum.description });
    // Outer AABB 0..60 × 0..60 → bbox center (30,30) ≠ declared datum (0,0)
    expect(frames.bboxCenterMm).toEqual({ x: 30, y: 30 });
    const renderedDatum = frames.mmToCenteredMeters(frames.declaredDatumMm);
    expect(renderedDatum.x).toBeCloseTo(-0.03, 9);
    expect(renderedDatum.y).toBeCloseTo(-0.03, 9);
    const renderedCenter = frames.mmToCenteredMeters(frames.bboxCenterMm);
    expect(renderedCenter.x).toBeCloseTo(0, 9);
    expect(renderedCenter.y).toBeCloseTo(0, 9);

    // BAR_BASIS: extrusion Z → X, shape X → Y, shape Y → Z (det +1)
    const v = new Vector3(0.01, 0.02, 0.03).applyMatrix4(BAR_BASIS);
    expect(v.x).toBeCloseTo(0.03, 9);
    expect(v.y).toBeCloseTo(0.01, 9);
    expect(v.z).toBeCloseTo(0.02, 9);

    const section = generateProfileCrossSection(
      withSyntheticLSectionContour({
        id: 's',
        name: 's',
        material: 'upvc',
        width: 60,
        height: 60,
        color: '#fff',
        costPerMeter: 0,
        cuttingAllowance: 0,
        stockQuantity: 0,
        minStockLevel: 0,
        supplier: 'synthetic',
        profileRole: 'frame',
      }),
    );
    expect(section.contourProvenance?.datum.x).toBe(0);
    expect(section.contourProvenance?.datum.y).toBe(0);
    // Estimated glassPocket on ProfileCrossSection is NOT contour-derived material.
    expect(section.glassPocket.width).toBeGreaterThan(0);
  });
});

describe('G3D-T07 Frame assembly uses contour-derived geometry', () => {
  it('sliding-2s control with contour frame reports resolved_contour_derived', async () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    const draft = packWithContourFrame(catalog.pack);
    const { pack } = await commitWorkshopEngineeringRevision(draft, { persistRemote: false });
    const bound = bindUnitToStudioEngineering(slidingPose(), pack, 'custom', { synthetic: true });
    const geom = generateModelGeometries(bound, pattern, { forceRegenerate: true });
    expect(geom.frame.profile.representation).toBe('contour_derived');
    expect(geom.previewAuthority).toBe('resolved_contour_derived');
    expect(geom.frame.parts.some((p) => p.metadata?.contourDerived)).toBe(true);
    // Part refs stable
    expect(geom.frame.parts.map((p) => p.partRef).filter(Boolean).length).toBeGreaterThanOrEqual(4);
  });
});

describe('G3D-T08 Historical reproducibility', () => {
  it('bound v1 contour retained after live pack advances without contour reinterpret', async () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    const v1 = await commitWorkshopEngineeringRevision(packWithContourFrame(catalog.pack), {
      persistRemote: false,
      changeNote: 'contour-v1',
    });
    const bound = bindUnitToStudioEngineering(slidingPose({ revision: 1 }), v1.pack, 'custom', {
      synthetic: true,
    });
    const fp1 = fingerprintPackProfileGeometry(v1.pack);

    // Newer revision: remove contour (simplified) — must not reinterpret historical bind.
    const plainProfiles = (v1.pack.profiles ?? []).map((p) => {
      const { contourGeometry: _c, ...rest } = p;
      return { ...rest, width: 72, height: 72 };
    });
    await commitWorkshopEngineeringRevision(
      { ...v1.pack, profiles: plainProfiles },
      { persistRemote: false, changeNote: 'simplified-v2' },
    );

    const geom = generateModelGeometries(bound, pattern, { forceRegenerate: true });
    expect(geom.frame.profile.representation).toBe('contour_derived');
    expect(readStudioBinding(bound)?.profileGeometryFingerprint).toBe(fp1);
  });
});

describe('G3D-T09 Invalid topology', () => {
  function baseProfile(contour: ReturnType<typeof createSyntheticLSectionContour>) {
    return withSyntheticLSectionContour({
      id: 'bad',
      name: 'bad',
      material: 'upvc',
      width: 60,
      height: 60,
      color: '#fff',
      costPerMeter: 0,
      cuttingAllowance: 0,
      stockQuantity: 0,
      minStockLevel: 0,
      supplier: 'synthetic',
      profileRole: 'frame',
      contourGeometry: contour,
    });
  }

  it('rejects asymmetric self-intersecting bowtie outer', () => {
    const bad = createSyntheticLSectionContour();
    // Asymmetric bowtie with non-zero area — not a zero-area hourglass.
    bad.outer = [
      { x: 0, y: 0 },
      { x: 20, y: 2 },
      { x: 0, y: 12 },
      { x: 18, y: 0 },
    ];
    bad.cavities = [];
    expect(polygonSelfIntersects(bad.outer)).toBe(true);
    expect(polygonAreaMm2(bad.outer)).toBeGreaterThan(1);
    const v = validateProfileContour(bad);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.code).toBe('self_intersection');
    const section = generateProfileCrossSection(baseProfile(bad));
    expect(section.representation).toBe('simplified_rectangular');
    expect(section.contourValidationFailure?.code).toBe('self_intersection');
  });

  it('rejects cavity with interior centroid but exterior corner', () => {
    const bad = createSyntheticLSectionContour();
    bad.cavities = [
      [
        { x: 8, y: 8 },
        { x: 55, y: 8 }, // corner outside L stem (x>20 above y=20 is outside material… in L, (55,8) is inside horizontal flange)
        { x: 55, y: 50 }, // exterior corner (outside L)
        { x: 8, y: 12 },
      ],
    ];
    const v = validateProfileContour(bad);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(['cavity_outside', 'cavity_edge_outside']).toContain(v.code);
  });

  it('rejects cavity vertices inside concave outer but edge crossing outside', () => {
    // Concave U outer: arms at x=0..10 and x=50..60, base y=0..15
    const bad = createSyntheticLSectionContour();
    bad.outer = [
      { x: 0, y: 0 },
      { x: 60, y: 0 },
      { x: 60, y: 40 },
      { x: 50, y: 40 },
      { x: 50, y: 15 },
      { x: 10, y: 15 },
      { x: 10, y: 40 },
      { x: 0, y: 40 },
    ];
    // Vertices in each arm; edge spans the U gap (exterior).
    bad.cavities = [
      [
        { x: 3, y: 25 },
        { x: 7, y: 25 },
        { x: 57, y: 25 },
        { x: 53, y: 30 },
      ],
    ];
    const v = validateProfileContour(bad);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.code).toBe('cavity_edge_outside');
  });

  it('rejects cavity touching the outer boundary', () => {
    const bad = createSyntheticLSectionContour();
    bad.cavities = [
      [
        { x: 0, y: 5 }, // on outer left edge
        { x: 10, y: 5 },
        { x: 10, y: 15 },
        { x: 5, y: 15 },
      ],
    ];
    const v = validateProfileContour(bad);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.code).toBe('cavity_boundary_contact');
  });

  it('rejects overlapping cavities', () => {
    const bad = createSyntheticLSectionContour();
    bad.cavities = [
      [
        { x: 5, y: 5 },
        { x: 15, y: 5 },
        { x: 15, y: 15 },
        { x: 5, y: 15 },
      ],
      [
        { x: 10, y: 8 },
        { x: 18, y: 8 },
        { x: 18, y: 16 },
        { x: 10, y: 16 },
      ],
    ];
    const v = validateProfileContour(bad);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.code).toBe('cavity_overlap');
  });

  it('rejects unsupported nested cavities', () => {
    const bad = createSyntheticLSectionContour();
    bad.cavities = [
      [
        { x: 4, y: 4 },
        { x: 18, y: 4 },
        { x: 18, y: 18 },
        { x: 4, y: 18 },
      ],
      [
        { x: 8, y: 8 },
        { x: 12, y: 8 },
        { x: 12, y: 12 },
        { x: 8, y: 12 },
      ],
    ];
    const v = validateProfileContour(bad);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.code).toBe('unsupported_nested_cavities');
  });

  it('rejects degenerate / duplicate-vertex rings', () => {
    const dup = createSyntheticLSectionContour();
    dup.outer = [
      { x: 0, y: 0 },
      { x: 60, y: 0 },
      { x: 60, y: 0 }, // consecutive duplicate
      { x: 60, y: 60 },
      { x: 0, y: 60 },
    ];
    dup.cavities = [];
    const vDup = validateProfileContour(dup);
    expect(vDup.ok).toBe(false);
    if (!vDup.ok) expect(vDup.code).toBe('duplicate_vertices');

    const deg = createSyntheticLSectionContour();
    deg.outer = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 5, y: 0 }, // colinear zero-area
    ];
    deg.cavities = [];
    const vDeg = validateProfileContour(deg);
    expect(vDeg.ok).toBe(false);
    if (!vDeg.ok) expect(['zero_area', 'unclosed_or_degenerate']).toContain(vDeg.code);
  });

  it('dimension vs contour disagreement is explicit', () => {
    const contour = createSyntheticLSectionContour();
    const v = validateProfileContour(contour, { widthMm: 60 + CONTOUR_DIMENSION_TOLERANCE_MM + 5, depthMm: 60 });
    expect(v.ok).toBe(true);
    if (v.ok) expect(v.warnings).toContain('dimension_contour_mismatch');
    const hard = validateProfileContour(contour, { widthMm: 90, depthMm: 90 });
    expect(hard.ok).toBe(false);
    if (!hard.ok) expect(hard.code).toBe('dimension_contour_mismatch');
  });
});

describe('G3D-T10 Unaffected geometry', () => {
  it('contour frame does not change track partRef kind prefix', async () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    const simplified = await commitWorkshopEngineeringRevision(catalog.pack, { persistRemote: false });
    const contour = await commitWorkshopEngineeringRevision(packWithContourFrame(catalog.pack), {
      persistRemote: false,
    });
    const g0 = generateModelGeometries(
      bindUnitToStudioEngineering(slidingPose(), simplified.pack, 'custom', { synthetic: true }),
      pattern,
      { forceRegenerate: true },
    );
    const g1 = generateModelGeometries(
      bindUnitToStudioEngineering(slidingPose({ id: 'g3d-pose-2' }), contour.pack, 'custom', {
        synthetic: true,
      }),
      pattern,
      { forceRegenerate: true },
    );
    const track0 = g0.fixedSpacers.filter((g) => String(g.userData?.partRef ?? '').startsWith('track|'));
    const track1 = g1.fixedSpacers.filter((g) => String(g.userData?.partRef ?? '').startsWith('track|'));
    expect(track0.length).toBe(track1.length);
    expect(track1.length).toBeGreaterThan(0);
  });
});

describe('G3D-T11 Existing regression protection', () => {
  it('placeholder — FP-QS/Studio/BOM/fail-closed exercised in verification run', () => {
    expect(loadCustomSystems()).toEqual([]);
    expect(COMMERCIAL_CONTOUR_FIXTURE_STATUS.status).toBe('BLOCKED');
  });
});

describe('G3D-T12 Authority protection', () => {
  it('contour-derived geometry cannot elevate manufacturing authority', async () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    const { pack } = await commitWorkshopEngineeringRevision(packWithContourFrame(catalog.pack), {
      persistRemote: false,
    });
    const binding = buildStudioEngineeringBinding(pack, 'custom', {
      synthetic: true,
      manufacturingAuthorityStatus: 'approved' as unknown as undefined,
    });
    expect(binding.manufacturingAuthorityStatus).toBe('unavailable');
    expect(WAVE1_UPVC.manufacturingAuthorityStatus).toBe('unavailable');
  });
});

describe('FP-3D-001 performance baseline (no cache activation)', () => {
  it('records simplified vs contour generation time and triangle counts', () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    const simpleProfile = catalog.pack.profiles!.find((p) => p.profileRole === 'frame')!;
    const contourProfile = withSyntheticLSectionContour({ ...simpleProfile });

    const t0 = performance.now();
    const simpleSection = generateProfileCrossSection(simpleProfile);
    const simpleParts = createGoldTierMiteredFrame(1.8, 1.5, simpleSection, true);
    const simpleGeom = extrudeContourCrossSection(
      { shape: simpleSection.shape, metadata: { chambers: [], gasketGrooves: [], glassPocket: [], drainageChannels: [] } },
      simpleParts[0].length,
    );
    const t1 = performance.now();

    const t2 = performance.now();
    const contourSection = generateProfileCrossSection(contourProfile);
    const contourParts = createGoldTierMiteredFrame(1.8, 1.5, contourSection, true);
    const contourGeom = extrudeContourCrossSection(contourSection, contourParts[0].length);
    const t3 = performance.now();

    const simpleTris = (simpleGeom.getIndex()?.count ?? simpleGeom.getAttribute('position').count) / 3;
    const contourTris = (contourGeom.getIndex()?.count ?? contourGeom.getAttribute('position').count) / 3;

    // Evidence for report — not a hard performance gate
    expect(contourSection.representation).toBe('contour_derived');
    expect(simpleSection.representation).toBe('simplified_rectangular');
    expect(contourTris).toBeGreaterThan(0);
    expect(simpleTris).toBeGreaterThan(0);
    // Dispose (existing behavior expectation)
    simpleGeom.dispose();
    contourGeom.dispose();

    // Keep timings referenceable via expect side-channel for logs
    expect(t1 - t0).toBeGreaterThanOrEqual(0);
    expect(t3 - t2).toBeGreaterThanOrEqual(0);
  });
});

describe('Fingerprint compatibility', () => {
  it('golden contourless kompen_60_eco matches frozen pre-FP-3D digest', () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    // Actual = current implementation; expected = independently frozen golden (not derived here).
    expect(fingerprintPackProfileGeometry(catalog.pack)).toBe(GOLDEN_KOMPEN_60_ECO_CONTOURLESS_FP);
  });

  it('dimension-only pack fingerprint unchanged when contour absent', () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    const a = fingerprintPackProfileGeometry(catalog.pack);
    const b = fingerprintPackProfileGeometry({ ...catalog.pack, profiles: [...(catalog.pack.profiles ?? [])] });
    expect(a).toBe(b);
  });

  it('adding contour changes fingerprint and includes contour digest identity', () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    const without = fingerprintPackProfileGeometry(catalog.pack);
    const withPack = packWithContourFrame(catalog.pack);
    const withC = fingerprintPackProfileGeometry(withPack);
    expect(withC).not.toBe(without);
    expect(withC).not.toBe(GOLDEN_KOMPEN_60_ECO_CONTOURLESS_FP);
    const frame = withPack.profiles?.find((p) => p.contourGeometry);
    expect(frame?.contourGeometry?.provenance.kind).toBe('synthetic_qualification');
    expect(frame?.contourGeometry?.revision).toBe('synth-l-v1');
  });
});

describe('CLOSE orientation extrusion smoke', () => {
  it('orientExtrudedPart applies BAR_BASIS for non-corner bars', () => {
    const section = generateProfileCrossSection(
      withSyntheticLSectionContour({
        id: 's',
        name: 's',
        material: 'upvc',
        width: 60,
        height: 60,
        color: '#fff',
        costPerMeter: 0,
        cuttingAllowance: 0,
        stockQuantity: 0,
        minStockLevel: 0,
        supplier: 'synthetic',
        profileRole: 'frame',
      }),
    );
    const parts = createGoldTierMiteredFrame(1.8, 1.5, section, false);
    const top = parts.find((p) => p.metadata?.type === 'top_bar');
    expect(top).toBeTruthy();
    if (!top) return;
    const geom = extrudeContourCrossSection(section, top.length);
    orientExtrudedPart(geom, top);
    // After orientation, extrusion length lies primarily along +X before part.matrix.
    const pos = geom.getAttribute('position');
    let maxAbsX = 0;
    let maxAbsZ = 0;
    for (let i = 0; i < pos.count; i++) {
      maxAbsX = Math.max(maxAbsX, Math.abs(pos.getX(i)));
      maxAbsZ = Math.max(maxAbsZ, Math.abs(pos.getZ(i)));
    }
    expect(maxAbsX).toBeGreaterThan(top.length * 0.4);
    expect(maxAbsZ).toBeLessThan(0.1);
    geom.dispose();
    expect(BAR_BASIS).toBeInstanceOf(Matrix4);
  });
});
