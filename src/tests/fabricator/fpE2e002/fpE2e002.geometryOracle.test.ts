/**
 * Geometry verification for FP-E2E-002 (function-level, not browser WebGL).
 * Uses the accepted FP-DXF-001 synthetic extract oracle (3500 mm² net section).
 * Browser-rendered mesh measurement remains UNVERIFIED without authenticated UI.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { generateProfileCrossSection } from '@/lib/3d/windowGeometry';
import type { Profile } from '@/types/fabricator';
import type { ProfileContourGeometry } from '@/lib/3d/profileContourGeometry';

const FIXTURE = path.resolve(
  'src/tests/fabricator/fpDxf001/fixtures/fp_dxf_001_fixture_a_extract.json',
);

describe('FP-E2E-002 geometry oracle (function-level)', () => {
  it('preserves 3500 mm² net section, width/depth, and cavity for fixture A primary', () => {
    const extract = JSON.parse(readFileSync(FIXTURE, 'utf8')) as {
      primary_candidate: {
        candidate_id: string;
        net_area_mm2: number;
        derived_width_mm: number;
        derived_depth_mm: number;
        outer: { points_mm: { x: number; y: number }[] };
        cavities: Array<{ points_mm: { x: number; y: number }[] }>;
      };
      canonical: {
        net_area_mm2: number;
        width_mm: number;
        depth_mm: number;
        cavity_area_mm2: number;
      };
    };
    const primary = extract.primary_candidate;
    expect(primary.net_area_mm2).toBeCloseTo(3500, 5);
    expect(extract.canonical.net_area_mm2).toBe(3500);
    expect(primary.derived_width_mm).toBe(60);
    expect(primary.derived_depth_mm).toBe(60);
    expect(primary.cavities.length).toBe(1);
    expect(extract.canonical.cavity_area_mm2).toBe(100);

    const contour: ProfileContourGeometry = {
      units: 'mm',
      outer: primary.outer.points_mm,
      cavities: primary.cavities.map((c) => c.points_mm),
      datum: { x: 0, y: 0, description: 'fixture-a' },
      orientation: 'local_xy_extrude_z',
      revision: 'fp-e2e-002',
      provenance: {
        kind: 'source_file_geometry',
        label: 'fp_dxf_001_fixture_a',
        manufacturer: null,
        systemId: null,
      },
      representation: 'contour_derived',
    };

    const profile = {
      id: 'fp-e2e-002-fixture-a',
      name: 'Fixture A',
      material: 'aluminum',
      width: primary.derived_width_mm,
      height: primary.derived_depth_mm,
      color: '#ccc',
      costPerMeter: 0,
      cuttingAllowance: 0,
      stockQuantity: 0,
      minStockLevel: 0,
      supplier: 'synthetic',
      profileRole: 'frame',
      contourGeometry: contour,
    } as Profile;

    const section = generateProfileCrossSection(profile);
    expect(section.representation).toBe('contour_derived');
    // Cross-section width/depth are metres in the geometry engine (60 mm → 0.06 m).
    expect(section.width).toBeCloseTo(0.06, 5);
    expect(section.depth).toBeCloseTo(0.06, 5);
  });
});
