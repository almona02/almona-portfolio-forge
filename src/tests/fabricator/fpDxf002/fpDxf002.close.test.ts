/**
 * FP-DXF-002-CLOSE — datum / selection / save-boundary regressions.
 */
import { describe, expect, it, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { WAVE1_UPVC } from '@/lib/fabricator/catalogue/approvedWave1Systems';
import { findCatalogSystemPack } from '@/lib/fabricator/catalog/CatalogResolver';
import { fingerprintPackProfileGeometry } from '@/lib/fabricator/studio/studioEngineeringBinding';
import { clearWorkshopPackHistory, listLocalWorkshopPackHistory } from '@/lib/fabricator/studio/workshopPackHistory';
import { saveCustomSystems } from '@/lib/fabricator/customSystemStorage';
import { validateProfileContour } from '@/lib/3d/profileContourGeometry';
import type { DxfExtractResponse, DxfProfileCandidate } from '@/lib/fabricator/dxf/dxfContourBridge';
import {
  candidateFingerprint,
  confirmSelectedCandidate,
  createEmptyRecognitionSession,
  getSelectedCandidate,
  isConfirmationStale,
  netAreaUnchangedByDatumTranslation,
  parseDatumCoordinate,
  saveConfirmedContourWorkshopRevision,
  selectCandidate,
  sessionFromExtract,
  setSessionDatum,
  translateCandidateToDatum,
  validateConfirmedGeometryForSave,
  validateDatumMm,
  MAX_ABS_COORD_MM,
} from '@/lib/fabricator/dxf/dxfRecognitionSession';
import {
  candidateViewBox,
  computeDrawingViewBox,
  handlesForCandidate,
  pointsToPath,
  toSvgViewBox,
} from '@/lib/fabricator/dxf/dxfSourceViewModel';
import type { Profile } from '@/types/fabricator';

const GOLDEN_KOMPEN =
  '7a6d715e49edbc2636b0899a3b3fa325dca90cdfc46a452de1741edb76b880eb';

const goldenPath = join(
  process.cwd(),
  'src/tests/fabricator/fpDxf001/fixtures/fp_dxf_001_fixture_a_extract.json',
);

function loadGolden(): DxfExtractResponse & { primary_candidate: DxfProfileCandidate } {
  const raw = JSON.parse(readFileSync(goldenPath, 'utf8'));
  raw.inventory = raw.inventory ?? {
    layers: { PROFILE: 2, PROFILE2: 2, ANNOTATION: 1 },
    unsupported_present: ['TEXT'],
  };
  raw.source_preview = raw.source_preview ?? {
    coordinate_space: 'millimetres',
    entities: [
      {
        handle: 'H-OUTER',
        dxftype: 'LWPOLYLINE',
        layer: 'PROFILE',
        points_mm: raw.primary_candidate.outer.points_mm,
        representation: 'source_edge',
      },
    ],
  };
  raw.primary_candidate = {
    ...raw.primary_candidate,
    outer: {
      ...raw.primary_candidate.outer,
      source_entity_handles: ['H-OUTER'],
    },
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
        source_entity_handles: ['H-SEC'],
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
  raw.scope = raw.scope ?? {
    include_layers: null,
    include_handles: null,
    classification: 'full_modelspace_supported_edges',
  };
  return raw;
}

function baseProfile(cand: DxfProfileCandidate): Profile {
  return {
    id: 'dxf2c-prof',
    name: 'DXF2C',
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

beforeEach(() => {
  saveCustomSystems([]);
  clearWorkshopPackHistory();
});

describe('FP-DXF-002-CLOSE datum validation', () => {
  it('rejects NaN, infinity, malformed, missing datum values', () => {
    expect(parseDatumCoordinate(Number.NaN).ok).toBe(false);
    expect(parseDatumCoordinate(Number.POSITIVE_INFINITY).ok).toBe(false);
    expect(parseDatumCoordinate(Number.NEGATIVE_INFINITY).ok).toBe(false);
    expect(parseDatumCoordinate('').ok).toBe(false);
    expect(parseDatumCoordinate('abc').ok).toBe(false);
    expect(parseDatumCoordinate(null).ok).toBe(false);
    expect(parseDatumCoordinate(undefined).ok).toBe(false);
    expect(parseDatumCoordinate(true).ok).toBe(false);
    expect(validateDatumMm({ x: Number.NaN, y: 0 }).ok).toBe(false);
    expect(validateDatumMm({ x: 0, y: Number.POSITIVE_INFINITY }).ok).toBe(false);
    expect(validateDatumMm({ x: 1, y: 2 }).ok).toBe(true);
  });

  it('rejects finite datum that produces non-finite / OOB transformed geometry', () => {
    const golden = loadGolden();
    const cand = golden.primary_candidate;
    const bad = translateCandidateToDatum(cand, {
      x: MAX_ABS_COORD_MM,
      y: MAX_ABS_COORD_MM,
      description: 'edge',
    });
    // May succeed if still in bounds — force extreme
    const extreme = translateCandidateToDatum(cand, {
      x: MAX_ABS_COORD_MM - 1,
      y: MAX_ABS_COORD_MM - 1,
      description: 'near-limit',
    });
    // Construct candidate with huge coords so translation overflows
    const huge: DxfProfileCandidate = {
      ...cand,
      outer: {
        points_mm: [
          { x: MAX_ABS_COORD_MM - 10, y: 0 },
          { x: MAX_ABS_COORD_MM - 5, y: 0 },
          { x: MAX_ABS_COORD_MM - 5, y: 5 },
          { x: MAX_ABS_COORD_MM - 10, y: 5 },
        ],
        area_mm2: 25,
      },
      cavities: [],
      net_area_mm2: 25,
      derived_width_mm: 5,
      derived_depth_mm: 5,
      bbox_mm: [MAX_ABS_COORD_MM - 10, 0, MAX_ABS_COORD_MM - 5, 5],
    };
    const overflow = translateCandidateToDatum(huge, {
      x: MAX_ABS_COORD_MM,
      y: 0,
      description: 'overflow',
    });
    expect(overflow.ok).toBe(false);
    if (overflow.ok === false) {
      expect(overflow.reason).toMatch(/non_finite|oob|bounds/i);
    }
    void bad;
    void extreme;
  });

  it('valid datum translation preserves area and topology', () => {
    const golden = loadGolden();
    const cand = golden.primary_candidate;
    const translated = translateCandidateToDatum(cand, { x: 5, y: -3, description: 'shift' });
    expect(translated.ok).toBe(true);
    if (!translated.ok) return;
    const v = validateProfileContour(translated.contour, {
      widthMm: cand.derived_width_mm,
      depthMm: cand.derived_depth_mm,
    });
    expect(v.ok).toBe(true);
    if (v.ok) {
      expect(netAreaUnchangedByDatumTranslation(cand.net_area_mm2, v.netAreaMm2)).toBe(true);
    }
  });
});

describe('FP-DXF-002-CLOSE explicit selection', () => {
  it('confirmation without selection on single-candidate extract is rejected', () => {
    const golden = loadGolden();
    const single: DxfExtractResponse = {
      ...golden,
      candidates: [golden.primary_candidate],
      candidate_count: 1,
    };
    const session = sessionFromExtract(single);
    expect(session.selectedCandidateId).toBeNull();
    const { decision, session: next } = confirmSelectedCandidate(
      session,
      baseProfile(golden.primary_candidate),
    );
    expect(decision.accepted).toBe(false);
    expect(decision.reason).toBe('explicit_selection_required');
    expect(next.confirmation).toBeNull();
    expect(next.phase).not.toBe('confirmed');
  });

  it('selection belonging to a stale extraction result is rejected', () => {
    const golden = loadGolden();
    let session = selectCandidate(sessionFromExtract(golden), golden.primary_candidate.candidate_id);
    // Swap extract identity while keeping stale selected id that is absent
    session = {
      ...session,
      extract: {
        ...golden,
        source_sha256: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        candidates: [
          {
            ...golden.candidates![1],
            candidate_id: 'other_only',
          },
        ],
        candidate_count: 1,
      },
      selectedCandidateId: golden.primary_candidate.candidate_id,
    };
    expect(getSelectedCandidate(session)).toBeNull();
    const { decision } = confirmSelectedCandidate(session, baseProfile(golden.primary_candidate));
    expect(decision.accepted).toBe(false);
    expect(decision.reason).toBe('selected_candidate_not_in_current_extract');
  });
});

describe('FP-DXF-002-CLOSE transformed contour + save gate', () => {
  it('invalid transformed contour rejected before callback acceptance', () => {
    const golden = loadGolden();
    let session = selectCandidate(sessionFromExtract(golden), golden.primary_candidate.candidate_id);
    session = setSessionDatum(session, {
      x: Number.NaN,
      y: 0,
      description: 'bad',
    });
    const { decision, session: next } = confirmSelectedCandidate(
      session,
      baseProfile(golden.primary_candidate),
    );
    expect(decision.accepted).toBe(false);
    expect(next.confirmation).toBeNull();
    expect(decision.reason).toMatch(/datum/);
  });

  it('invalid confirmed geometry rejected at save; historical pack unchanged', async () => {
    const catalog = findCatalogSystemPack('kompen_60_eco');
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    expect(fingerprintPackProfileGeometry(catalog.pack)).toBe(GOLDEN_KOMPEN);

    const golden = loadGolden();
    const session = selectCandidate(sessionFromExtract(golden), golden.primary_candidate.candidate_id);
    const { session: confirmed, decision } = confirmSelectedCandidate(
      session,
      baseProfile(golden.primary_candidate),
    );
    expect(decision.accepted).toBe(true);

    const corrupted = {
      ...decision.profile,
      contourGeometry: {
        ...decision.profile.contourGeometry!,
        outer: [
          { x: 0, y: 0 },
          { x: 20, y: 2 },
          { x: 0, y: 12 },
          { x: 18, y: 0 },
        ],
      },
    };
    const gate = validateConfirmedGeometryForSave({
      session: confirmed,
      confirmedProfile: corrupted,
    });
    expect(gate.ok).toBe(false);

    const workshop = {
      ...catalog.pack,
      meta: { ...catalog.pack.meta, id: 'dxf2_close_workshop' },
    };
    const saved = await saveConfirmedContourWorkshopRevision({
      session: confirmed,
      confirmedProfile: corrupted,
      basePack: workshop,
      ownerUserId: 'test-owner',
    });
    expect(saved.ok).toBe(false);
    expect(listLocalWorkshopPackHistory('dxf2_close_workshop', 'test-owner')).toHaveLength(0);
    expect(fingerprintPackProfileGeometry(catalog.pack)).toBe(GOLDEN_KOMPEN);
  });

  it('valid confirm + save creates revision and preserves golden fingerprint', async () => {
    const catalog = findCatalogSystemPack('kompen_60_eco');
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    const golden = loadGolden();
    const selected = selectCandidate(sessionFromExtract(golden), golden.primary_candidate.candidate_id);
    const { session, decision } = confirmSelectedCandidate(
      selected,
      baseProfile(golden.primary_candidate),
    );
    expect(decision.accepted).toBe(true);
    expect(isConfirmationStale(session)).toBe(false);

    const workshop = {
      ...catalog.pack,
      meta: { ...catalog.pack.meta, id: 'dxf2_close_ok' },
    };
    const result = await saveConfirmedContourWorkshopRevision({
      session,
      confirmedProfile: decision.profile,
      basePack: workshop,
      ownerUserId: 'test-owner',
    });
    expect(result.ok).toBe(true);
    expect(result.historyVersion).toBeGreaterThanOrEqual(1);
    expect(fingerprintPackProfileGeometry(catalog.pack)).toBe(GOLDEN_KOMPEN);
    expect(WAVE1_UPVC.manufacturingAuthorityStatus).toBe('unavailable');
  });
});

describe('FP-DXF-002-CLOSE T02/T05 meaningful assertions', () => {
  it('selected candidate highlight maps to its source handles', () => {
    const golden = loadGolden();
    const cand = golden.primary_candidate;
    const handles = handlesForCandidate(cand);
    expect(handles.has('H-OUTER')).toBe(true);
    expect(handles.has('H-SEC')).toBe(false);
    const path = pointsToPath(cand.outer.points_mm, true);
    expect(path.startsWith('M ')).toBe(true);
    expect(path.includes('Z')).toBe(true);
  });

  it('source-to-view transform uses mm extents matching candidate bbox', () => {
    const golden = loadGolden();
    const box = computeDrawingViewBox(golden);
    const vb = toSvgViewBox(box);
    const parts = vb.split(' ').map(Number);
    expect(parts).toHaveLength(4);
    expect(parts.every((n) => Number.isFinite(n))).toBe(true);
    const cb = candidateViewBox(golden.primary_candidate);
    // Primary is 60×60 — padded view width/height must exceed 60
    expect(cb.width).toBeGreaterThan(60);
    expect(cb.height).toBeGreaterThan(60);
    // Min corner of unpadded geometry is 0,0 for fixture A primary
    expect(Math.min(...golden.primary_candidate.outer.points_mm.map((p) => p.x))).toBe(0);
    expect(Math.min(...golden.primary_candidate.outer.points_mm.map((p) => p.y))).toBe(0);
  });
});

describe('FP-DXF-002-CLOSE scoped classification', () => {
  it('records scoped extraction classification without commercial approval', () => {
    const golden = loadGolden();
    const scoped: DxfExtractResponse = {
      ...golden,
      scope: {
        include_layers: ['PROFILE'],
        include_handles: null,
        classification: 'layer_or_handle_scoped',
        complete_supplier_profile: false,
        scope_warning: 'Scoped extraction may omit cavities',
      },
    };
    const session = sessionFromExtract(scoped);
    expect(session.extract?.scope?.classification).toBe('layer_or_handle_scoped');
    expect(session.extract?.scope?.complete_supplier_profile).toBe(false);
    expect(session.extract?.acceptance?.auto_commercial_approval ?? false).toBe(false);
  });
});

describe('FP-DXF-002-CLOSE authority', () => {
  it('manufacturing authority remains unavailable', () => {
    expect(createEmptyRecognitionSession().phase).toBe('empty');
    expect(WAVE1_UPVC.manufacturingAuthorityStatus).toBe('unavailable');
    expect(candidateFingerprint(loadGolden().primary_candidate)).toMatch(/^cfp_/);
  });
});
