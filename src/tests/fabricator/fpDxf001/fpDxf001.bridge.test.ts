/**
 * FP-DXF-001 — TypeScript bridge + production extrusion path tests.
 * Parser oracles live in python_backend/tests/test_fp_dxf_001_extract.py.
 */
import { describe, expect, it, beforeEach } from 'vitest';
import { EGYPTIAN_PATTERNS } from '@/data/egyptian-window-patterns';
import { WAVE1_UPVC } from '@/lib/fabricator/catalogue/approvedWave1Systems';
import { findCatalogSystemPack } from '@/lib/fabricator/catalog/CatalogResolver';
import { fingerprintPackProfileGeometry } from '@/lib/fabricator/studio/studioEngineeringBinding';
import { validateProfileContour } from '@/lib/3d/profileContourGeometry';
import {
  applyCandidateToProfile,
  candidateToContourGeometry,
  extrudeCandidateThroughProductionPath,
  type DxfProfileCandidate,
} from '@/lib/fabricator/dxf/dxfContourBridge';
import { generateProfileCrossSection } from '@/lib/3d/windowGeometry';
import type { EgyptianPattern } from '@/data/egyptian-window-patterns';
import type { WindowUnit } from '@/types/fabricator';
import { saveCustomSystems } from '@/lib/fabricator/customSystemStorage';
import { clearWorkshopPackHistory } from '@/lib/fabricator/studio/workshopPackHistory';

const pattern = EGYPTIAN_PATTERNS.find((p) => p.id === 'sliding-2s') as EgyptianPattern;

/** Frozen Fixture A primary candidate (independent of live Python in this test). */
const FIXTURE_A_PRIMARY: DxfProfileCandidate = {
  candidate_id: 'cand_0_3600',
  outer: {
    points_mm: [
      { x: 0, y: 0 },
      { x: 60, y: 0 },
      { x: 60, y: 60 },
      { x: 0, y: 60 },
    ],
    area_mm2: 3600,
    source_kinds: ['LWPOLYLINE'],
  },
  cavities: [
    {
      points_mm: [
        { x: 20, y: 20 },
        { x: 30, y: 20 },
        { x: 30, y: 30 },
        { x: 20, y: 30 },
      ],
      area_mm2: 100,
      source_kinds: ['LWPOLYLINE'],
    },
  ],
  net_area_mm2: 3500,
  derived_width_mm: 60,
  derived_depth_mm: 60,
  bbox_mm: [0, 0, 60, 60],
  containment_ok: true,
};

const GOLDEN_KOMPEN_CONTOURLESS =
  '7a6d715e49edbc2636b0899a3b3fa325dca90cdfc46a452de1741edb76b880eb';

function slidingPose(): WindowUnit {
  return {
    id: 'dxf-pose',
    projectId: 'dxf',
    revision: 1,
    overallWidth: 1800,
    overallHeight: 1500,
    type: 'sliding',
    presetId: 'sliding-2s',
    quantity: 1,
    color: '#fff',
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
  } as unknown as WindowUnit;
}

beforeEach(() => {
  saveCustomSystems([]);
  clearWorkshopPackHistory();
});

describe('DXF-T12 Accepted topology validation remains enforced', () => {
  it('self-intersecting extracted outer fails validator', () => {
    const bad: DxfProfileCandidate = {
      ...FIXTURE_A_PRIMARY,
      cavities: [],
      outer: {
        points_mm: [
          { x: 0, y: 0 },
          { x: 20, y: 2 },
          { x: 0, y: 12 },
          { x: 18, y: 0 },
        ],
        area_mm2: 50,
      },
    };
    const contour = candidateToContourGeometry(bad);
    const v = validateProfileContour(contour);
    expect(v.ok).toBe(false);
  });
});

describe('DXF-T13 Extracted geometry reaches production extrusion path', () => {
  it('valid candidate → contour_derived frame representation', () => {
    const result = extrudeCandidateThroughProductionPath(
      FIXTURE_A_PRIMARY,
      slidingPose(),
      pattern,
    );
    expect(result.validationOk).toBe(true);
    expect(result.representation).toBe('contour_derived');
  });
});

describe('DXF-T14 Historical contourless fingerprints unchanged', () => {
  it('kompen_60_eco golden digest preserved', () => {
    const catalog = findCatalogSystemPack('kompen_60_eco');
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    expect(fingerprintPackProfileGeometry(catalog.pack)).toBe(GOLDEN_KOMPEN_CONTOURLESS);
  });
});

describe('DXF-T15 Independent area comparison (Fixture A)', () => {
  it('net area 3500 mm²', () => {
    expect(FIXTURE_A_PRIMARY.net_area_mm2).toBe(3500);
    const contour = candidateToContourGeometry(FIXTURE_A_PRIMARY);
    const v = validateProfileContour(contour);
    expect(v.ok).toBe(true);
    if (v.ok) expect(v.netAreaMm2).toBe(3500);
  });
});

describe('DXF-T16 Manufacturing authority unavailable', () => {
  it('bridge profile does not elevate authority', () => {
    const { profile } = applyCandidateToProfile(
      {
        id: 'x',
        name: 'x',
        material: 'aluminum',
        width: 60,
        height: 60,
        color: '#ccc',
        costPerMeter: 0,
        cuttingAllowance: 0,
        stockQuantity: 0,
        minStockLevel: 0,
        supplier: 'dxf',
        profileRole: 'frame',
      },
      FIXTURE_A_PRIMARY,
    );
    expect(WAVE1_UPVC.manufacturingAuthorityStatus).toBe('unavailable');
    expect(profile.contourGeometry?.provenance.label).toMatch(/not manufacturing/i);
    const section = generateProfileCrossSection(profile);
    expect(section.representation).toBe('contour_derived');
  });
});

describe('DXF-T08/T09 bridge candidate metadata', () => {
  it('maps outer + cavity and preserves source-file provenance', () => {
    const contour = candidateToContourGeometry(FIXTURE_A_PRIMARY);
    expect(contour.cavities).toHaveLength(1);
    expect(contour.provenance.kind).toBe('source_file_geometry');
    expect(contour.representation).toBe('contour_derived');
  });
});
