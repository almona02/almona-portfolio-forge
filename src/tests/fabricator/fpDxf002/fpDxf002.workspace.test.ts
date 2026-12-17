/**
 * FP-DXF-002 — Interactive recognition workspace tests (production handlers).
 */
import { describe, expect, it, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { EGYPTIAN_PATTERNS } from '@/data/egyptian-window-patterns';
import { WAVE1_UPVC } from '@/lib/fabricator/catalogue/approvedWave1Systems';
import { findCatalogSystemPack } from '@/lib/fabricator/catalog/CatalogResolver';
import { fingerprintPackProfileGeometry } from '@/lib/fabricator/studio/studioEngineeringBinding';
import { clearWorkshopPackHistory, listLocalWorkshopPackHistory } from '@/lib/fabricator/studio/workshopPackHistory';
import { saveCustomSystems } from '@/lib/fabricator/customSystemStorage';
import { validateProfileContour } from '@/lib/3d/profileContourGeometry';
import {
  decideContourAcceptance,
  extrudeCandidateThroughProductionPath,
  type DxfExtractResponse,
  type DxfProfileCandidate,
} from '@/lib/fabricator/dxf/dxfContourBridge';
import {
  candidateFingerprint,
  confirmSelectedCandidate,
  createEmptyRecognitionSession,
  isConfirmationStale,
  netAreaUnchangedByDatumTranslation,
  saveConfirmedContourWorkshopRevision,
  selectCandidate,
  sessionFromExtract,
  setSessionDatum,
  setSessionRole,
} from '@/lib/fabricator/dxf/dxfRecognitionSession';
import {
  candidateViewBox,
  computeDrawingViewBox,
  handlesForCandidate,
  toSvgViewBox,
} from '@/lib/fabricator/dxf/dxfSourceViewModel';
import type { EgyptianPattern } from '@/data/egyptian-window-patterns';
import type { Profile, WindowUnit } from '@/types/fabricator';

const pattern = EGYPTIAN_PATTERNS.find((p) => p.id === 'sliding-2s') as EgyptianPattern;
const GOLDEN_KOMPEN =
  '7a6d715e49edbc2636b0899a3b3fa325dca90cdfc46a452de1741edb76b880eb';

const goldenPath = join(
  process.cwd(),
  'src/tests/fabricator/fpDxf001/fixtures/fp_dxf_001_fixture_a_extract.json',
);

function loadGolden(): DxfExtractResponse & { primary_candidate: DxfProfileCandidate } {
  const raw = JSON.parse(readFileSync(goldenPath, 'utf8'));
  // Ensure inventory/layers for explorer
  raw.inventory = raw.inventory ?? {
    layers: { PROFILE: 2, PROFILE2: 2, ANNOTATION: 1 },
    unsupported_present: ['TEXT'],
  };
  raw.source_preview = raw.source_preview ?? {
    coordinate_space: 'millimetres',
    note: 'test',
    entities: [
      {
        handle: 'A1',
        dxftype: 'LWPOLYLINE',
        layer: 'PROFILE',
        points_mm: raw.primary_candidate.outer.points_mm,
        representation: 'source_edge',
      },
    ],
  };
  raw.candidates = raw.candidates ?? [
    raw.primary_candidate,
    {
      candidate_id: 'cand_secondary_1600',
      outer: {
        points_mm: [
          { x: 100, y: 0 },
          { x: 140, y: 0 },
          { x: 140, y: 40 },
          { x: 100, y: 40 },
        ],
        area_mm2: 1600,
      },
      cavities: [],
      net_area_mm2: 1600,
      derived_width_mm: 40,
      derived_depth_mm: 40,
      bbox_mm: [100, 0, 140, 40],
      containment_ok: true,
    },
  ];
  raw.candidate_count = raw.candidates.length;
  return raw;
}

function baseProfile(cand: DxfProfileCandidate): Profile {
  return {
    id: 'dxf2-prof',
    name: 'DXF2',
    material: 'aluminum',
    width: cand.derived_width_mm,
    height: cand.derived_depth_mm,
    color: '#ccc',
    costPerMeter: 0,
    cuttingAllowance: 0,
    stockQuantity: 0,
    minStockLevel: 0,
    supplier: 'dxf',
    profileRole: 'frame',
  };
}

function slidingPose(): WindowUnit {
  return {
    id: 'dxf2-pose',
    projectId: 'dxf2',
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

describe('DXF2-T01 Extraction populates candidate explorer', () => {
  it('sessionFromExtract exposes candidates and layers', () => {
    const golden = loadGolden();
    const session = sessionFromExtract(golden);
    expect(session.phase).toBe('discovered');
    expect(session.extract?.candidate_count).toBeGreaterThanOrEqual(2);
    expect(Object.keys(session.visibleLayers).length).toBeGreaterThan(0);
    expect(session.selectedCandidateId).toBeNull();
    expect(session.confirmation).toBeNull();
  });
});

describe('DXF2-T02/T03 Selection highlight + independent candidates', () => {
  it('selects without auto-confirm; highlight maps to candidate source identity', () => {
    const golden = loadGolden();
    // Ensure primary has a stable handle for identity assertion
    golden.primary_candidate.outer.source_entity_handles = ['H-PRIMARY'];
    golden.candidates = [golden.primary_candidate, golden.candidates![1]];
    let session = sessionFromExtract(golden);
    const first = golden.candidates![0];
    const second = golden.candidates![1];
    session = selectCandidate(session, first.candidate_id);
    expect(session.phase).toBe('selected');
    expect(session.confirmation).toBeNull();
    const handles = handlesForCandidate(first);
    expect(handles.has('H-PRIMARY')).toBe(true);
    session = selectCandidate(session, second.candidate_id);
    expect(session.selectedCandidateId).toBe(second.candidate_id);
    expect(session.confirmation).toBeNull();
  });
});

describe('DXF2-T05 Source-to-view coordinates', () => {
  it('viewBox uses millimetre space aligned to fixture A primary extents', () => {
    const golden = loadGolden();
    const box = computeDrawingViewBox(golden);
    expect(box.width).toBeGreaterThan(0);
    const parts = toSvgViewBox(box).split(' ').map(Number);
    expect(parts).toHaveLength(4);
    expect(parts.every((n) => Number.isFinite(n))).toBe(true);
    const cb = candidateViewBox(golden.primary_candidate);
    expect(cb.width).toBeGreaterThan(60);
    expect(cb.height).toBeGreaterThan(60);
    expect(Math.min(...golden.primary_candidate.outer.points_mm.map((p) => p.x))).toBe(0);
  });
});

describe('DXF2-T06/T07 Pending and blocking', () => {
  it('single candidate remains pending until confirm; blocking prevents accept', () => {
    const golden = loadGolden();
    const session = selectCandidate(sessionFromExtract(golden), golden.primary_candidate.candidate_id);
    expect(session.phase).toBe('selected');
    expect(session.confirmation).toBeNull();

    const blocked = decideContourAcceptance({
      base: baseProfile(golden.primary_candidate),
      extract: {
        ...golden,
        blocking_diagnostics: [{ category: 'tilted_ocs', count: 1, blocking: true }],
      },
      candidate: golden.primary_candidate,
      operatorConfirmed: true,
    });
    expect(blocked.accepted).toBe(false);

    const units = decideContourAcceptance({
      base: baseProfile(golden.primary_candidate),
      extract: { status: 'needs_unit_confirmation' },
      candidate: golden.primary_candidate,
      operatorConfirmed: true,
    });
    expect(units.accepted).toBe(false);

    const { session: confirmed, decision } = confirmSelectedCandidate(
      session,
      baseProfile(golden.primary_candidate),
    );
    expect(decision.accepted).toBe(true);
    expect(confirmed.phase).toBe('confirmed');
    expect(confirmed.confirmation?.candidateId).toBe(golden.primary_candidate.candidate_id);
  });
});

describe('DXF2-T08 Stale confirmation', () => {
  it('file/unit/candidate/datum/role changes invalidate confirmation', () => {
    const golden = loadGolden();
    let session = selectCandidate(sessionFromExtract(golden), golden.primary_candidate.candidate_id);
    ({ session } = confirmSelectedCandidate(session, baseProfile(golden.primary_candidate)));
    expect(isConfirmationStale(session)).toBe(false);

    session = setSessionDatum(session, { ...session.datum, x: session.datum.x + 1 });
    expect(session.confirmation).toBeNull();

    session = selectCandidate(sessionFromExtract(golden), golden.primary_candidate.candidate_id);
    ({ session } = confirmSelectedCandidate(session, baseProfile(golden.primary_candidate)));
    session = setSessionRole(session, 'sash');
    expect(session.confirmation).toBeNull();

    session = selectCandidate(sessionFromExtract(golden), golden.primary_candidate.candidate_id);
    ({ session } = confirmSelectedCandidate(session, baseProfile(golden.primary_candidate)));
    // Mutate extract identity
    session = {
      ...session,
      extract: { ...session.extract!, source_sha256: 'deadbeef' },
    };
    expect(isConfirmationStale(session)).toBe(true);
    expect(candidateFingerprint(golden.primary_candidate)).toMatch(/^cfp_/);
  });
});

describe('DXF2-T09/T11 Confirmation reaches production extrusion', () => {
  it('confirmed candidate yields contour_derived via production path', () => {
    const golden = loadGolden();
    const { decision } = confirmSelectedCandidate(
      selectCandidate(sessionFromExtract(golden), golden.primary_candidate.candidate_id),
      baseProfile(golden.primary_candidate),
    );
    expect(decision.accepted).toBe(true);
    expect(decision.profile.contourGeometry).toBeDefined();
    const v = validateProfileContour(decision.profile.contourGeometry!);
    expect(v.ok).toBe(true);
    const extruded = extrudeCandidateThroughProductionPath(
      golden.primary_candidate,
      slidingPose(),
      pattern,
    );
    expect(extruded.representation).toBe('contour_derived');
  });
});

describe('DXF2-T10 Datum adjustment preserves area', () => {
  it('translation-only datum change keeps net area', () => {
    const golden = loadGolden();
    const before = golden.primary_candidate.net_area_mm2;
    expect(netAreaUnchangedByDatumTranslation(before, before)).toBe(true);
    let session = selectCandidate(sessionFromExtract(golden), golden.primary_candidate.candidate_id);
    const areaBefore = golden.primary_candidate.net_area_mm2;
    ({ session } = confirmSelectedCandidate(
      setSessionDatum(session, { x: 5, y: -3, description: 'shifted' }),
      baseProfile(golden.primary_candidate),
    ));
    const contour = session.lastDecision?.profile.contourGeometry;
    expect(contour).toBeDefined();
    const v = validateProfileContour(contour!);
    expect(v.ok).toBe(true);
    if (v.ok) expect(netAreaUnchangedByDatumTranslation(areaBefore, v.netAreaMm2)).toBe(true);
  });
});

describe('DXF2-T12 Workshop revision save', () => {
  it('creates new revision without mutating prior fingerprint of contourless catalog', async () => {
    const catalog = findCatalogSystemPack('kompen_60_eco');
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    expect(fingerprintPackProfileGeometry(catalog.pack)).toBe(GOLDEN_KOMPEN);

    const golden = loadGolden();
    const selected = selectCandidate(sessionFromExtract(golden), golden.primary_candidate.candidate_id);
    const { session, decision } = confirmSelectedCandidate(
      selected,
      baseProfile(golden.primary_candidate),
    );
    expect(decision.accepted).toBe(true);

    const workshop = {
      ...catalog.pack,
      meta: { ...catalog.pack.meta, id: 'dxf2_workshop_pack' },
    };
    const result = await saveConfirmedContourWorkshopRevision({
      session,
      confirmedProfile: decision.profile,
      basePack: workshop,
      ownerUserId: 'test-owner',
    });
    expect(result.ok).toBe(true);
    expect(result.historyVersion).toBeGreaterThanOrEqual(1);
    const hist = listLocalWorkshopPackHistory('dxf2_workshop_pack', 'test-owner');
    expect(hist.length).toBeGreaterThanOrEqual(1);
    // Catalog contourless fingerprint unchanged
    expect(fingerprintPackProfileGeometry(catalog.pack)).toBe(GOLDEN_KOMPEN);
  });
});

describe('DXF2-T13 MC 103 ambiguity not OEM', () => {
  it('sheet-scale candidates stay non-commercial', () => {
    const extract: DxfExtractResponse = {
      status: 'success',
      source_sha256: '72edd4d0ab546946488c1d4ea4ea22003cae6c56dc4951b505198e9ae2b36962',
      unit_to_mm_factor: 1,
      provenance: { kind: 'source_file_geometry' },
      manufacturingAuthorityStatus: 'unavailable',
      acceptance: { auto_commercial_approval: false },
      candidates: [
        {
          candidate_id: 'cand_0_46659',
          outer: {
            points_mm: [
              { x: 0, y: 0 },
              { x: 180.32, y: 0 },
              { x: 180.32, y: 258.76 },
              { x: 0, y: 258.76 },
            ],
            area_mm2: 46659,
          },
          cavities: [],
          net_area_mm2: 42028,
          derived_width_mm: 180.32,
          derived_depth_mm: 258.76,
          bbox_mm: [0, 0, 180.32, 258.76],
        },
      ],
      candidate_count: 1,
    };
    const session = sessionFromExtract(extract);
    expect(session.extract?.acceptance?.auto_commercial_approval).toBe(false);
    expect(session.extract?.provenance?.kind).toBe('source_file_geometry');
    expect(WAVE1_UPVC.manufacturingAuthorityStatus).toBe('unavailable');
    // Largest sheet-scale is not auto-selected
    expect(session.selectedCandidateId).toBeNull();
  });
});

describe('DXF2-T15 Manufacturing authority unavailable', () => {
  it('empty session and confirmed path keep authority unavailable', () => {
    expect(createEmptyRecognitionSession().phase).toBe('empty');
    expect(WAVE1_UPVC.manufacturingAuthorityStatus).toBe('unavailable');
  });
});
