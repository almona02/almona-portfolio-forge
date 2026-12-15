/**
 * FP-DXF-001-CLOSE — acceptance boundaries + cross-language integration.
 */
import { describe, expect, it, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { EGYPTIAN_PATTERNS } from '@/data/egyptian-window-patterns';
import { WAVE1_UPVC } from '@/lib/fabricator/catalogue/approvedWave1Systems';
import { validateProfileContour } from '@/lib/3d/profileContourGeometry';
import {
  applyCandidateToProfile,
  decideContourAcceptance,
  extrudeCandidateThroughProductionPath,
  type DxfExtractResponse,
  type DxfProfileCandidate,
} from '@/lib/fabricator/dxf/dxfContourBridge';
import { convertImportedToProfile } from '@/components/tuning/RoleManager';
import type { EgyptianPattern } from '@/data/egyptian-window-patterns';
import type { WindowUnit } from '@/types/fabricator';
import { saveCustomSystems } from '@/lib/fabricator/customSystemStorage';
import { clearWorkshopPackHistory } from '@/lib/fabricator/studio/workshopPackHistory';
import { generateProfileCrossSection } from '@/lib/3d/windowGeometry';

const pattern = EGYPTIAN_PATTERNS.find((p) => p.id === 'sliding-2s') as EgyptianPattern;

const goldenPath = join(
  process.cwd(),
  'src/tests/fabricator/fpDxf001/fixtures/fp_dxf_001_fixture_a_extract.json',
);

function loadGoldenExtract(): DxfExtractResponse & {
  primary_candidate: DxfProfileCandidate;
  canonical: { net_area_mm2: number };
} {
  return JSON.parse(readFileSync(goldenPath, 'utf8'));
}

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

describe('FP-DXF-001-CLOSE cross-language integration', () => {
  it('consumes actual Python extract JSON through TS bridge → validate → extrude', () => {
    const golden = loadGoldenExtract();
    expect(golden.status).toBe('success');
    expect(golden.unit_to_mm_factor).toBe(1);
    expect(golden.unit_declaration).toBe('millimetres');
    expect(golden.provenance?.kind).toBe('source_file_geometry');
    expect(golden.manufacturingAuthorityStatus).toBe('unavailable');

    const candidate = golden.primary_candidate;
    expect(candidate.net_area_mm2).toBe(3500);
    expect(candidate.cavities).toHaveLength(1);
    expect(Math.abs(candidate.derived_width_mm - 60)).toBeLessThan(0.5);

    const extract: DxfExtractResponse = {
      status: golden.status,
      source_sha256: golden.source_sha256,
      source_filename: golden.source_filename,
      provenance: golden.provenance,
      unit_declaration: golden.unit_declaration,
      unit_to_mm_factor: golden.unit_to_mm_factor,
      tolerances: golden.tolerances,
      candidates: [candidate],
      candidate_count: 1,
      selection_policy: golden.selection_policy,
      manufacturingAuthorityStatus: golden.manufacturingAuthorityStatus,
      warning_summary: golden.warning_summary,
      blocking_diagnostics: golden.blocking_diagnostics,
      acceptance: golden.acceptance,
    };

    const base = {
      id: 'py-bridge',
      name: 'Fixture A',
      material: 'aluminum' as const,
      width: 60,
      height: 60,
      color: '#ccc',
      costPerMeter: 0,
      cuttingAllowance: 0,
      stockQuantity: 0,
      minStockLevel: 0,
      supplier: 'dxf',
      profileRole: 'frame' as const,
    };

    // Discovery alone does not accept
    const pending = decideContourAcceptance({
      base,
      extract,
      candidate,
      operatorConfirmed: false,
    });
    expect(pending.accepted).toBe(false);
    expect(pending.pendingOperatorReview).toBe(true);
    expect(pending.profile.contourGeometry).toBeUndefined();

    // Operator confirmation + validation attaches contour (still not commercial)
    const accepted = decideContourAcceptance({
      base,
      extract,
      candidate,
      operatorConfirmed: true,
    });
    expect(accepted.accepted).toBe(true);
    expect(accepted.validationOk).toBe(true);
    expect(accepted.profile.contourGeometry).toBeDefined();
    expect(accepted.profile.specifications?.dxfCommercialQualification).toBe('blocked');
    expect(WAVE1_UPVC.manufacturingAuthorityStatus).toBe('unavailable');

    const v = validateProfileContour(accepted.profile.contourGeometry!);
    expect(v.ok).toBe(true);
    if (v.ok) expect(v.netAreaMm2).toBe(3500);

    const extruded = extrudeCandidateThroughProductionPath(candidate, slidingPose(), pattern);
    expect(extruded.validationOk).toBe(true);
    expect(extruded.representation).toBe('contour_derived');
  });

  it('rejects invalid Python-shaped responses from becoming accepted contours', () => {
    const bad: DxfExtractResponse = {
      status: 'success',
      unit_to_mm_factor: 1,
      candidates: [
        {
          candidate_id: 'bad',
          outer: {
            points_mm: [
              { x: 0, y: 0 },
              { x: 20, y: 2 },
              { x: 0, y: 12 },
              { x: 18, y: 0 },
            ],
            area_mm2: 50,
          },
          cavities: [],
          net_area_mm2: 50,
          derived_width_mm: 20,
          derived_depth_mm: 12,
          bbox_mm: [0, 0, 20, 12],
          containment_ok: true,
        },
      ],
      candidate_count: 1,
      manufacturingAuthorityStatus: 'unavailable',
    };
    const decision = decideContourAcceptance({
      base: {
        id: 'bad',
        name: 'bad',
        material: 'aluminum',
        width: 20,
        height: 12,
        color: '#000',
        costPerMeter: 0,
        cuttingAllowance: 0,
        stockQuantity: 0,
        minStockLevel: 0,
        supplier: 'dxf',
        profileRole: 'frame',
      },
      extract: bad,
      operatorConfirmed: true,
    });
    expect(decision.accepted).toBe(false);
    expect(decision.profile.contourGeometry).toBeUndefined();
  });
});

describe('FP-DXF-001-CLOSE Profile Studio acceptance', () => {
  it('failed validationOk prevents contour acceptance', () => {
    const { profile, validationOk } = applyCandidateToProfile(
      {
        id: 'x',
        name: 'x',
        material: 'aluminum',
        width: 20,
        height: 12,
        color: '#000',
        costPerMeter: 0,
        cuttingAllowance: 0,
        stockQuantity: 0,
        minStockLevel: 0,
        supplier: 'dxf',
        profileRole: 'frame',
      },
      {
        candidate_id: 'bowtie',
        outer: {
          points_mm: [
            { x: 0, y: 0 },
            { x: 20, y: 2 },
            { x: 0, y: 12 },
            { x: 18, y: 0 },
          ],
          area_mm2: 50,
        },
        cavities: [],
        net_area_mm2: 50,
        derived_width_mm: 20,
        derived_depth_mm: 12,
        bbox_mm: [0, 0, 20, 12],
      },
    );
    expect(validationOk).toBe(false);
    expect(profile.contourGeometry).toBeUndefined();
  });

  it('unresolved units prevent acceptance', () => {
    const decision = decideContourAcceptance({
      base: {
        id: 'u',
        name: 'u',
        material: 'aluminum',
        width: 50,
        height: 30,
        color: '#ccc',
        costPerMeter: 0,
        cuttingAllowance: 0,
        stockQuantity: 0,
        minStockLevel: 0,
        supplier: 'dxf',
        profileRole: 'frame',
      },
      extract: { status: 'needs_unit_confirmation', unit_declaration: 'unitless_or_unspecified' },
      operatorConfirmed: true,
    });
    expect(decision.accepted).toBe(false);
    expect(decision.reason).toBe('units_unresolved');
  });

  it('blocking transform diagnostics prevent acceptance', () => {
    const golden = loadGoldenExtract();
    const extract: DxfExtractResponse = {
      status: 'success',
      unit_to_mm_factor: 1,
      candidates: [golden.primary_candidate],
      candidate_count: 1,
      blocking_diagnostics: [
        { category: 'insert_reflection', count: 1, blocking: true, representative_handles: ['AB'] },
      ],
      warnings: ['insert_reflection:AB:-1:1'],
      manufacturingAuthorityStatus: 'unavailable',
    };
    const decision = decideContourAcceptance({
      base: {
        id: 'r',
        name: 'r',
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
      extract,
      operatorConfirmed: true,
    });
    expect(decision.accepted).toBe(false);
    expect(decision.reason).toBe('blocking_transform_or_ocs');
  });

  it('RoleManager does not auto-accept single candidate without operator confirmation', () => {
    const golden = loadGoldenExtract();
    const imported = {
      id: 'imp-1',
      fileName: 'fp_dxf_001_synthetic.dxf',
      widthMm: 60,
      heightMm: 60,
      metadata: {
        contourExtract: {
          status: 'success',
          unit_to_mm_factor: 1,
          candidates: [golden.primary_candidate],
          candidate_count: 1,
          manufacturingAuthorityStatus: 'unavailable',
        },
        contourOperatorConfirmed: false,
      },
    };
    const profile = convertImportedToProfile(imported, 'frame');
    expect(profile.contourGeometry).toBeUndefined();
    expect(profile.specifications?.dxfContourPendingOperatorReview).toBe(true);
    expect(profile.specifications?.dxfCommercialQualification).toBe('blocked');

    const confirmed = convertImportedToProfile(imported, 'frame', 'aluminum', undefined, {
      operatorConfirmedContour: true,
    });
    expect(confirmed.contourGeometry).toBeDefined();
    expect(confirmed.specifications?.dxfCommercialQualification).toBe('blocked');
    expect(generateProfileCrossSection(confirmed).representation).toBe('contour_derived');
  });
});
