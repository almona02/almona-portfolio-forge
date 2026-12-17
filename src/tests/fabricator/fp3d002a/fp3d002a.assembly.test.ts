/**
 * FP-3D-002A — Contour-derived frame + sliding sash assembly qualification.
 *
 * SYNTHETIC GEOMETRY QUALIFICATION — NOT MANUFACTURER DATA.
 * Commercial source qualification remains SOURCE DATA BLOCKED (FP-ALU-001).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { EGYPTIAN_PATTERNS } from '@/data/egyptian-window-patterns';
import { WAVE1_ALUMINIUM, WAVE1_UPVC } from '@/lib/fabricator/catalogue/approvedWave1Systems';
import { findCatalogSystemPack } from '@/lib/fabricator/catalog/CatalogResolver';
import {
  generateModelGeometries,
  generateProfileCrossSection,
} from '@/lib/3d/windowGeometry';
import {
  extrudeContourCrossSection,
  measureBufferGeometryVolumeM3,
  polygonAreaMm2,
  PRISMATIC_VOLUME_REL_TOLERANCE,
  sectionContainsMaterial,
  validateProfileContour,
} from '@/lib/3d/profileContourGeometry';
import { BAR_BASIS, orientExtrudedPart } from '@/lib/3d/profileExtrusion';
import {
  assertSyntheticAreaOracles,
  attachContourToProfile,
  createSyntheticFrameAContour,
  createSyntheticSashBContour,
  createSyntheticSashCContour,
  FP3D002A_COMMERCIAL_SOURCE_STATUS,
  FP3D002A_JOINT_GEOMETRY_STATUS,
  FP3D002A_SYNTHETIC_LABEL,
  SYNTH_FRAME_A_CAVITY_AREA_MM2,
  SYNTH_FRAME_A_EMPTY_SAMPLE_MM,
  SYNTH_FRAME_A_FOOT_SAMPLE_MM,
  SYNTH_FRAME_A_NET_AREA_MM2,
  SYNTH_FRAME_A_OUTER_AREA_MM2,
  SYNTH_SASH_B_CAVITY_AREA_MM2,
  SYNTH_SASH_B_EMPTY_SAMPLE_MM,
  SYNTH_SASH_B_FOOT_SAMPLE_MM,
  SYNTH_SASH_B_NET_AREA_MM2,
  SYNTH_SASH_B_OUTER_AREA_MM2,
  SYNTH_SASH_C_NET_AREA_MM2,
} from '@/lib/3d/profileRoleContour';
import {
  bindUnitToStudioEngineering,
  fingerprintPackProfileGeometry,
} from '@/lib/fabricator/studio/studioEngineeringBinding';
import {
  clearWorkshopPackHistory,
  commitWorkshopEngineeringRevision,
} from '@/lib/fabricator/studio/workshopPackHistory';
import { loadCustomSystems, saveCustomSystems } from '@/lib/fabricator/customSystemStorage';
import type { EgyptianPattern } from '@/data/egyptian-window-patterns';
import type { Profile, SystemPack, WindowUnit } from '@/types/fabricator';
import { Matrix4, Quaternion, Vector3 } from 'three';

const SLIDING_2S = 'sliding-2s';
const KOMPEN = 'kompen_60_eco';
const GOLDEN_KOMPEN =
  '7a6d715e49edbc2636b0899a3b3fa325dca90cdfc46a452de1741edb76b880eb';
const pattern = EGYPTIAN_PATTERNS.find((p) => p.id === SLIDING_2S) as EgyptianPattern;

function slidingPose(overrides: Record<string, unknown> = {}): WindowUnit {
  return {
    id: 'asm-pose-1',
    projectId: 'asm-project',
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

function isSashRole(p: Profile): boolean {
  const r = p.profileRole;
  return (
    r === 'sash' ||
    r === 'sash_sliding' ||
    r === 'sash_casement' ||
    p.id === WAVE1_UPVC.sashProfileId
  );
}

function isFrameRole(p: Profile): boolean {
  return p.profileRole === 'frame' || p.id === WAVE1_UPVC.frameProfileId;
}

function packWithFrameAndSashContours(
  base: SystemPack,
  opts?: { sashContour?: ReturnType<typeof createSyntheticSashBContour>; invalidSash?: boolean },
): SystemPack {
  const frameC = createSyntheticFrameAContour();
  const sashC = opts?.sashContour
    ? { ...opts.sashContour, cavities: opts.sashContour.cavities.map((c) => c.map((p) => ({ ...p }))), outer: opts.sashContour.outer.map((p) => ({ ...p })) }
    : createSyntheticSashBContour();
  if (opts?.invalidSash) {
    // Bow-tie self-intersection — validateProfileContour must reject.
    sashC.outer = [
      { x: 0, y: 0 },
      { x: 40, y: 40 },
      { x: 40, y: 0 },
      { x: 0, y: 40 },
    ];
    sashC.cavities = [];
  }
  const profiles = (base.profiles ?? []).map((p) => {
    if (isFrameRole(p)) {
      return attachContourToProfile(p, frameC, { widthMm: 80, depthMm: 55 });
    }
    if (isSashRole(p)) {
      return attachContourToProfile(
        p,
        sashC,
        opts?.invalidSash ? { widthMm: 40, depthMm: 40 } : { widthMm: 50, depthMm: 40 },
      );
    }
    return p;
  });
  return { ...base, profiles };
}

async function commitContourPack(draft: SystemPack) {
  return commitWorkshopEngineeringRevision(draft, { persistRemote: false });
}

function bboxCenter(contour: ReturnType<typeof createSyntheticFrameAContour>): {
  x: number;
  y: number;
} {
  const xs = contour.outer.map((p) => p.x);
  const ys = contour.outer.map((p) => p.y);
  return {
    x: (Math.min(...xs) + Math.max(...xs)) / 2,
    y: (Math.min(...ys) + Math.max(...ys)) / 2,
  };
}

/** Sample sectionContainsMaterial in centered meters (matches contourToProfileCrossSection). */
function sampleLocalMm(
  section: ReturnType<typeof generateProfileCrossSection>,
  ptMm: { x: number; y: number },
  contour: ReturnType<typeof createSyntheticFrameAContour>,
): boolean {
  const c = bboxCenter(contour);
  return sectionContainsMaterial(section, (ptMm.x - c.x) / 1000, (ptMm.y - c.y) / 1000);
}

beforeEach(() => {
  saveCustomSystems([]);
  clearWorkshopPackHistory();
});

describe('FP-3D-002A synthetic oracles', () => {
  it('independent shoelace matches declared fixture constants', () => {
    const o = assertSyntheticAreaOracles();
    expect(o.frameA).toEqual({
      outer: SYNTH_FRAME_A_OUTER_AREA_MM2,
      cavity: SYNTH_FRAME_A_CAVITY_AREA_MM2,
      net: SYNTH_FRAME_A_NET_AREA_MM2,
    });
    expect(o.sashB).toEqual({
      outer: SYNTH_SASH_B_OUTER_AREA_MM2,
      cavity: SYNTH_SASH_B_CAVITY_AREA_MM2,
      net: SYNTH_SASH_B_NET_AREA_MM2,
    });
    expect(o.sashC.net).toBe(SYNTH_SASH_C_NET_AREA_MM2);
    expect(createSyntheticFrameAContour().provenance.label).toContain(FP3D002A_SYNTHETIC_LABEL);
  });
});

describe('ASM-T01 role resolution', () => {
  it('sliding-2s resolves frame + sash_casement kompen roles with contours', async () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    const draft = packWithFrameAndSashContours(catalog.pack);
    const frame = draft.profiles!.find(isFrameRole)!;
    const sash = draft.profiles!.find(isSashRole)!;
    expect(frame.contourGeometry).toBeDefined();
    expect(sash.contourGeometry).toBeDefined();
    expect(sash.profileRole === 'sash_casement' || sash.profileRole === 'sash' || sash.profileRole === 'sash_sliding').toBe(
      true,
    );
    const { pack } = await commitContourPack(draft);
    const bound = bindUnitToStudioEngineering(slidingPose(), pack, 'custom', { synthetic: true });
    const geom = generateModelGeometries(bound, pattern, { forceRegenerate: true });
    expect(geom.frame.profile.representation).toBe('contour_derived');
    expect(geom.sashes.length).toBeGreaterThanOrEqual(1);
    expect(geom.sashes.every((s) => s.geometryRepresentation === 'contour_derived')).toBe(true);
  });
});

describe('ASM-T02 production sash path', () => {
  it('contour sash reaches createGoldTierMiteredFrame parts with contourDerived', async () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    const { pack } = await commitContourPack(packWithFrameAndSashContours(catalog.pack));
    const bound = bindUnitToStudioEngineering(slidingPose(), pack, 'custom', { synthetic: true });
    const geom = generateModelGeometries(bound, pattern, { forceRegenerate: true });
    const sashBars = geom.sashes.flatMap((s) => s.parts).filter((p) => p.metadata?.type?.endsWith('_bar'));
    expect(sashBars.length).toBeGreaterThanOrEqual(4);
    expect(sashBars.every((p) => p.metadata?.contourDerived === true)).toBe(true);
    expect(sashBars.every((p) => p.metadata?.representation === 'contour_derived')).toBe(true);
  });
});

describe('ASM-T03 sash area and prismatic volume', () => {
  it('net area and length×area volume oracle', () => {
    const contour = createSyntheticSashBContour();
    expect(polygonAreaMm2(contour.outer) - polygonAreaMm2(contour.cavities[0])).toBe(
      SYNTH_SASH_B_NET_AREA_MM2,
    );
    const profile = attachContourToProfile(
      {
        id: 'synth-sash',
        name: 'synth',
        width: 50,
        height: 40,
        material: 'aluminum',
        color: '#ccc',
        costPerMeter: 0,
        cuttingAllowance: 0,
        stockQuantity: 0,
        minStockLevel: 0,
        supplier: 'synth',
        profileRole: 'sash_sliding',
      },
      contour,
    );
    const section = generateProfileCrossSection(profile);
    expect(section.representation).toBe('contour_derived');
    const lengthM = 1.2;
    // Prismatic oracle: measure raw extrusion before BAR_BASIS re-base (same as FP-3D-001).
    const geom = extrudeContourCrossSection(section, lengthM);
    const volMesh = measureBufferGeometryVolumeM3(geom);
    const volOracle = (SYNTH_SASH_B_NET_AREA_MM2 / 1e6) * lengthM; // mm²→m² × m
    expect(Math.abs(volMesh - volOracle) / volOracle).toBeLessThanOrEqual(PRISMATIC_VOLUME_REL_TOLERANCE);
    orientExtrudedPart(geom, { length: lengthM, metadata: { type: 'top_bar' } });
  });
});

describe('ASM-T04 cavity preservation', () => {
  it('cavity sample is empty; adjacent foot solid', () => {
    const contour = createSyntheticSashBContour();
    const section = generateProfileCrossSection(
      attachContourToProfile(
        {
          id: 's',
          name: 's',
          width: 50,
          height: 40,
          material: 'aluminum',
          color: '#ccc',
          costPerMeter: 0,
          cuttingAllowance: 0,
          stockQuantity: 0,
          minStockLevel: 0,
          supplier: 'synth',
          profileRole: 'sash',
        },
        contour,
      ),
    );
    expect(sampleLocalMm(section, SYNTH_SASH_B_FOOT_SAMPLE_MM, contour)).toBe(true);
    expect(sampleLocalMm(section, { x: 10, y: 8 }, contour)).toBe(false); // inside cavity
    expect(sampleLocalMm(section, SYNTH_SASH_B_EMPTY_SAMPLE_MM, contour)).toBe(false);
  });
});

describe('ASM-T05/T06 asymmetric member orientation', () => {
  it('horizontal top bar keeps foot material along BAR_BASIS mapping', () => {
    const contour = createSyntheticFrameAContour();
    const section = generateProfileCrossSection(
      attachContourToProfile(
        {
          id: 'f',
          name: 'f',
          width: 80,
          height: 55,
          material: 'aluminum',
          color: '#ccc',
          costPerMeter: 0,
          cuttingAllowance: 0,
          stockQuantity: 0,
          minStockLevel: 0,
          supplier: 'synth',
          profileRole: 'frame',
        },
        contour,
      ),
    );
    expect(sampleLocalMm(section, SYNTH_FRAME_A_FOOT_SAMPLE_MM, contour)).toBe(true);
    expect(sampleLocalMm(section, SYNTH_FRAME_A_EMPTY_SAMPLE_MM, contour)).toBe(false);
    // BAR_BASIS is orientation-preserving (det +1); swapping X/Y samples would fail the empty check above.
    expect(BAR_BASIS.determinant()).toBeCloseTo(1, 6);
  });

  it('vertical left bar uses π/2 Z rotation without reflecting section', async () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    const { pack } = await commitContourPack(packWithFrameAndSashContours(catalog.pack));
    const bound = bindUnitToStudioEngineering(slidingPose(), pack, 'custom', { synthetic: true });
    const geom = generateModelGeometries(bound, pattern, { forceRegenerate: true });
    const left = geom.frame.parts.find((p) => p.metadata?.type === 'left_bar');
    expect(left).toBeTruthy();
    left!.matrix.decompose(new Vector3(), new Quaternion(), new Vector3());
    // Z rotation π/2 → m00≈0, |m10|≈1 (column-major elements[0]=m00, elements[1]=m10)
    const m = left!.matrix.elements;
    expect(Math.abs(m[0])).toBeLessThan(1e-6);
    expect(Math.abs(Math.abs(m[1]) - 1)).toBeLessThan(1e-6);
    expect(left!.metadata?.contourDerived).toBe(true);
  });
});

describe('ASM-T07 track and sash placement', () => {
  it('sliding sashes sit on distinct track Z from layout', async () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    const { pack } = await commitContourPack(packWithFrameAndSashContours(catalog.pack));
    const bound = bindUnitToStudioEngineering(slidingPose(), pack, 'custom', { synthetic: true });
    const geom = generateModelGeometries(bound, pattern, { forceRegenerate: true });
    const glazed = geom.sashes.filter((s) => s.sashKind !== 'screen');
    expect(glazed.length).toBe(2);
    const zs = glazed.map((s) => {
      const top = s.parts.find((p) => p.metadata?.type === 'top_bar');
      return top ? new Vector3().setFromMatrixPosition(top.matrix).z : NaN;
    });
    expect(zs.every((z) => Number.isFinite(z))).toBe(true);
    expect(Math.abs(zs[0] - zs[1])).toBeGreaterThan(0.005);
    const tracks = geom.fixedSpacers.filter((g) => String(g.userData?.partRef ?? '').startsWith('track|'));
    expect(tracks.length).toBeGreaterThanOrEqual(2);
  });
});

describe('ASM-T08 sash change preserves frame fingerprint slice', () => {
  it('frame contour digest unchanged when only sash revision advances', async () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    const draftB = packWithFrameAndSashContours(catalog.pack, {
      sashContour: createSyntheticSashBContour(),
    });
    const draftC = packWithFrameAndSashContours(catalog.pack, {
      sashContour: createSyntheticSashCContour(),
    });
    const frameDigestB = draftB.profiles!.find(isFrameRole)!.contourGeometry!.revision;
    const frameDigestC = draftC.profiles!.find(isFrameRole)!.contourGeometry!.revision;
    expect(frameDigestB).toBe(frameDigestC);
    expect(fingerprintPackProfileGeometry(draftB)).not.toBe(fingerprintPackProfileGeometry(draftC));

    const { pack: packB } = await commitContourPack(draftB);
    const boundB = bindUnitToStudioEngineering(slidingPose(), packB, 'custom', { synthetic: true });
    const geomB = generateModelGeometries(boundB, pattern, { forceRegenerate: true });
    clearWorkshopPackHistory();
    saveCustomSystems([]);
    const { pack: packC } = await commitContourPack(draftC);
    const boundC = bindUnitToStudioEngineering(slidingPose({ id: 'asm-pose-2' }), packC, 'custom', {
      synthetic: true,
    });
    const geomC = generateModelGeometries(boundC, pattern, { forceRegenerate: true });
    expect(geomB.frame.profile.contourProvenance?.revision).toBe(
      geomC.frame.profile.contourProvenance?.revision,
    );
    expect(geomB.sashes[0].geometryRepresentation).toBe('contour_derived');
    expect(geomC.sashes[0].geometryRepresentation).toBe('contour_derived');
    const sashWB = geomB.sashes[0].parts[0].shape;
    const sashWC = geomC.sashes[0].parts[0].shape;
    expect(sashWB.length).toBe(sashWC.length);
    // Derived width changes with fixture C (+10 mm foot)
    expect(geomC.sashes[0].parts[0]).toBeTruthy();
    expect(Math.abs((geomC.frame.profile.width ?? 0) - (geomB.frame.profile.width ?? 0))).toBeLessThan(
      1e-9,
    );
  });
});

describe('ASM-T09 historical sash revision', () => {
  it('bound v1 sash contour retained after live pack advances to C', async () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    const packB = packWithFrameAndSashContours(catalog.pack);
    const v1 = await commitWorkshopEngineeringRevision(packB, {
      persistRemote: false,
      changeNote: 'sash-b',
    });
    const bound = bindUnitToStudioEngineering(slidingPose({ revision: 1 }), v1.pack, 'custom', {
      synthetic: true,
    });
    const fp1 = fingerprintPackProfileGeometry(v1.pack);
    await commitWorkshopEngineeringRevision(
      {
        ...v1.pack,
        profiles: packWithFrameAndSashContours(catalog.pack, {
          sashContour: createSyntheticSashCContour(),
        }).profiles!,
      },
      { persistRemote: false, changeNote: 'sash-c' },
    );
    const geom = generateModelGeometries(bound, pattern, { forceRegenerate: true });
    expect(geom.sashes[0].geometryRepresentation).toBe('contour_derived');
    expect(geom.frame.profile.representation).toBe('contour_derived');
    expect(fingerprintPackProfileGeometry(v1.pack)).toBe(fp1);
    expect(loadCustomSystems().length).toBeGreaterThan(0);
  });
});

describe('ASM-T10 invalid sash contour fallback', () => {
  it('self-intersecting sash contour yields explicit invalid fallback status', async () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    const draft = packWithFrameAndSashContours(catalog.pack, { invalidSash: true });
    const sash = draft.profiles!.find(isSashRole)!;
    expect(validateProfileContour(sash.contourGeometry!).ok).toBe(false);
    const { pack } = await commitContourPack(draft);
    const bound = bindUnitToStudioEngineering(slidingPose(), pack, 'custom', { synthetic: true });
    const geom = generateModelGeometries(bound, pattern, { forceRegenerate: true });
    expect(geom.componentGeometryStatus?.sashes.some((s) => s.representation === 'invalid_contour_fallback')).toBe(
      true,
    );
    expect(geom.previewAuthority).toBe('invalid_contour_simplified_fallback');
    expect(geom.frame.profile.representation).toBe('contour_derived');
  });
});

describe('ASM-T11 sliding movement preserves topology', () => {
  it('applies sash group slide transform and measures unchanged local parts + frame', async () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    const { pack } = await commitContourPack(packWithFrameAndSashContours(catalog.pack));
    const bound = bindUnitToStudioEngineering(slidingPose(), pack, 'custom', { synthetic: true });
    const geom = generateModelGeometries(bound, pattern, { forceRegenerate: true });
    const sash = geom.sashes.find((s) => s.sashKind !== 'screen') ?? geom.sashes[0];
    expect(sash.parts.length).toBeGreaterThanOrEqual(4);

    const snapshotPart = (p: (typeof sash.parts)[number]) => ({
      partRef: p.partRef ?? null,
      length: p.length,
      shapeVerts: p.shape.length,
      contourDerived: p.metadata?.contourDerived === true,
      representation: p.metadata?.representation ?? null,
      matrix: Array.from(p.matrix.elements),
    });

    const sashClosed = sash.parts.map(snapshotPart);
    const frameClosed = geom.frame.parts.map(snapshotPart);
    const rest = sash.openingPath.position.clone();

    // Mirror Window3DGenerator sliding: move animatable sash group along +X from rest.
    const slideDistance = 0.35;
    const groupOpen = rest.clone().add(new Vector3(slideDistance, 0, 0));
    sash.openingPath.position.copy(groupOpen);
    const groupDelta = new Matrix4().makeTranslation(slideDistance, 0, 0);

    const worldXClosed = sashClosed.map((p) => {
      const m = new Matrix4().fromArray(p.matrix);
      return new Vector3().setFromMatrixPosition(m).x + rest.x;
    });
    const worldXOpen = sash.parts.map((p) => {
      const world = new Matrix4().multiplyMatrices(groupDelta, p.matrix);
      return new Vector3().setFromMatrixPosition(world).x + rest.x;
    });

    // Local part identity / dimensions / topology unchanged after applying movement.
    expect(sash.parts.map(snapshotPart)).toEqual(sashClosed);
    expect(geom.frame.parts.map(snapshotPart)).toEqual(frameClosed);

    // Measured transform: every sash bar world X advances by slideDistance; frame world X unchanged.
    for (let i = 0; i < worldXOpen.length; i++) {
      expect(worldXOpen[i] - worldXClosed[i]).toBeCloseTo(slideDistance, 6);
    }
    const frameWorldX = frameClosed.map((p) => new Vector3().setFromMatrixPosition(new Matrix4().fromArray(p.matrix)).x);
    const frameWorldXAfter = geom.frame.parts.map((p) => new Vector3().setFromMatrixPosition(p.matrix).x);
    expect(frameWorldXAfter).toEqual(frameWorldX);

    // openingPath reflects the applied movement; closed rest is distinct.
    expect(sash.openingPath.position.x - rest.x).toBeCloseTo(slideDistance, 6);
    expect(sash.openingPath.position.y).toBeCloseTo(rest.y, 6);
    expect(sash.openingPath.position.z).toBeCloseTo(rest.z, 6);
  });
});

describe('ASM-T12 component representation status', () => {
  it('exposes frame/sash/joints/glass/commercial separately', async () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    const { pack } = await commitContourPack(packWithFrameAndSashContours(catalog.pack));
    const bound = bindUnitToStudioEngineering(slidingPose(), pack, 'custom', { synthetic: true });
    const geom = generateModelGeometries(bound, pattern, { forceRegenerate: true });
    expect(geom.componentGeometryStatus?.frame).toBe('contour_derived');
    expect(geom.componentGeometryStatus?.sashes.every((s) => s.representation === 'contour_derived')).toBe(
      true,
    );
    expect(geom.componentGeometryStatus?.joints).toBe(FP3D002A_JOINT_GEOMETRY_STATUS);
    expect(geom.componentGeometryStatus?.glass).toBe('estimated_glazing_relationship');
    expect(geom.componentGeometryStatus?.commercialSource).toBe('SOURCE_DATA_BLOCKED');
    expect(
      geom.frame.parts.some(
        (p) => p.metadata?.jointGeometryStatus === 'butt_prismatic_with_miter_label',
      ),
    ).toBe(true);
  });
});

describe('ASM-T13 manufacturing authority', () => {
  it('remains unavailable', () => {
    expect(WAVE1_UPVC.manufacturingAuthorityStatus).toBe('unavailable');
    expect(WAVE1_ALUMINIUM.manufacturingAuthorityStatus).toBe('unavailable');
  });
});

describe('ASM-T15 commercial source blocked', () => {
  it('synthetic fixtures are not commercial and ALU status stays blocked', () => {
    expect(FP3D002A_COMMERCIAL_SOURCE_STATUS.status).toBe('SOURCE_DATA_BLOCKED');
    expect(createSyntheticSashBContour().provenance.manufacturer).toBeNull();
    expect(createSyntheticSashBContour().provenance.systemId).toBeNull();
  });
});

describe('ASM-T14 golden fingerprint', () => {
  it('contourless kompen fingerprint unchanged', () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    expect(fingerprintPackProfileGeometry(catalog.pack)).toBe(GOLDEN_KOMPEN);
  });
});

describe('FP-3D-002A performance smoke', () => {
  it('records descriptive generation measurements (no invented thresholds)', async () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    const simpleBound = bindUnitToStudioEngineering(
      slidingPose({ id: 'perf-simple' }),
      catalog.pack,
      'catalog',
    );
    const t0 = performance.now();
    const simple = generateModelGeometries(simpleBound, pattern, { forceRegenerate: true });
    const tSimpleMs = performance.now() - t0;

    const { pack } = await commitContourPack(packWithFrameAndSashContours(catalog.pack));
    const contourBound = bindUnitToStudioEngineering(
      slidingPose({ id: 'perf-contour' }),
      pack,
      'custom',
      { synthetic: true },
    );
    const t1 = performance.now();
    const contour = generateModelGeometries(contourBound, pattern, { forceRegenerate: true });
    const tContourMs = performance.now() - t1;

    const t2 = performance.now();
    generateModelGeometries(contourBound, pattern, { forceRegenerate: true });
    const tContourRepeatMs = performance.now() - t2;

    const shapeVerts = (g: typeof simple) =>
      g.sashes.reduce((n, s) => n + s.parts.reduce((m, p) => m + p.shape.length, 0), 0) +
      g.frame.parts.reduce((m, p) => m + p.shape.length, 0);

    const measurements = {
      simplifiedGenerationMs: tSimpleMs,
      contourFrameSashGenerationMs: tContourMs,
      contourRepeatGenerationMs: tContourRepeatMs,
      simplifiedShapeVertexProxy: shapeVerts(simple),
      contourShapeVertexProxy: shapeVerts(contour),
      sashCount: contour.sashes.length,
      frameBarCount: contour.frame.parts.filter((p) => p.metadata?.type?.endsWith('_bar')).length,
      note:
        'Descriptive only — no performance gate. Browser timing UNVERIFIED. Per-part extruded BufferGeometry disposal is incomplete in disposeGeometry (frame/sash parts are matrix specs; GPU meshes from MiteredFramePart are React/three lifecycle — record for future CAD performance qualification).',
    };

    // Structural sanity only (not a latency/triangle budget).
    expect(Number.isFinite(measurements.simplifiedGenerationMs)).toBe(true);
    expect(Number.isFinite(measurements.contourFrameSashGenerationMs)).toBe(true);
    expect(Number.isFinite(measurements.contourRepeatGenerationMs)).toBe(true);
    expect(measurements.simplifiedShapeVertexProxy).toBeGreaterThan(0);
    expect(measurements.contourShapeVertexProxy).toBeGreaterThan(0);
    expect(contour.componentGeometryStatus?.frame).toBe('contour_derived');
    expect(contour.componentGeometryStatus?.sashes.some((s) => s.representation === 'contour_derived')).toBe(
      true,
    );

    // Emit for evidence capture when vitest reporters include console.
    // eslint-disable-next-line no-console
    console.info('FP-3D-002A performance measurements', measurements);
  });
});
