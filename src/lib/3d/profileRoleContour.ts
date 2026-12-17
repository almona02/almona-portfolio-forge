/**
 * FP-3D-002A — Shared profile-role contour fixtures + component status helpers.
 *
 * Production extrusion still flows through `generateProfileCrossSection` /
 * `createGoldTierMiteredFrame` in windowGeometry.ts. This module provides
 * synthetic analytical contours and truthful component-status classification.
 *
 * SYNTHETIC GEOMETRY QUALIFICATION — NOT MANUFACTURER DATA.
 * Not associated with JUMBO 100, ROCK 60, or Caluminium PS commercial qualification.
 */

import type { Profile } from '@/types/fabricator';
import {
  type ContourPointMm,
  type ProfileContourGeometry,
  polygonAreaMm2,
  validateProfileContour,
} from '@/lib/3d/profileContourGeometry';

/** Minimal section fields needed for status (avoids import cycle with windowGeometry). */
export type ContourSectionStatusInput = {
  representation?: 'contour_derived' | 'simplified_rectangular';
  contourValidationFailure?: { code: string; message: string };
};

export const FP3D002A_SYNTHETIC_LABEL =
  'SYNTHETIC GEOMETRY QUALIFICATION — NOT MANUFACTURER DATA';

/** Roles that may consume the shared contour→extrusion path when a consumer exists. */
export const CONTOUR_CAPABLE_PROFILE_ROLES = [
  'frame',
  'sash',
  'sash_sliding',
  'sash_casement',
  'mullion',
  'transom',
  'interlock',
  'glazing_bead',
] as const;

export type ContourCapableProfileRole = (typeof CONTOUR_CAPABLE_PROFILE_ROLES)[number];

export type ComponentGeometryRepresentation =
  | 'contour_derived'
  | 'simplified_rectangular'
  | 'invalid_contour_fallback'
  | 'estimated_glazing_relationship'
  | 'unresolved_assembly_relationship'
  | 'unqualified_joint_geometry';

export type JointGeometryStatus =
  | 'butt_prismatic_with_miter_label'
  | 'true_mitred_end_faces'
  | 'unqualified';

/** Assembly-level joint claim for this milestone: labeled 45° metadata, prismatic butt bars. */
export const FP3D002A_JOINT_GEOMETRY_STATUS: JointGeometryStatus =
  'butt_prismatic_with_miter_label';

export function classifyCrossSectionRepresentation(
  section: ContourSectionStatusInput,
): ComponentGeometryRepresentation {
  if (section.contourValidationFailure) return 'invalid_contour_fallback';
  if (section.representation === 'contour_derived') return 'contour_derived';
  return 'simplified_rectangular';
}

export function attachContourToProfile(
  profile: Profile,
  contour: ProfileContourGeometry,
  dims?: { widthMm: number; depthMm: number },
): Profile {
  return {
    ...profile,
    width: dims?.widthMm ?? profile.width,
    height: dims?.depthMm ?? profile.height,
    thickness: profile.thickness ?? 2,
    contourGeometry: contour,
  };
}

function syntheticProvenance(
  fixtureId: string,
  detail: string,
): ProfileContourGeometry['provenance'] {
  return {
    kind: 'synthetic_qualification',
    label: `${FP3D002A_SYNTHETIC_LABEL} — ${detail}`,
    sourceDocumentRevision: null,
    manufacturer: null,
    systemId: null,
    profileId: fixtureId,
  };
}

/**
 * Fixture A — Asymmetric outer frame with one cavity.
 * Outer (mm, CCW): 70×50 rectangle with a 20×15 notch removed from +X/+Y corner → measurable asymmetry.
 * Independent net area = 70×50 − 20×15 − cavity 80 = 3500 − 300 − 80 = 3120 mm²? Wait redesign for clean numbers.
 *
 * Clean Fixture A (frame):
 * Outer L-like but distinct from FP-3D-001 L:
 *   (0,0)-(80,0)-(80,25)-(30,25)-(30,55)-(0,55)
 *   Outer area = 80×25 + 30×30 = 2000 + 900 = 2900 mm²
 * Cavity: (8,8)-(22,8)-(22,18)-(8,18) → 14×10 = 140 mm²
 * Net = 2760 mm²
 * Asymmetry tip at (80,0)-(80,25) vs taller stub at x=0..30.
 */
export const SYNTH_FRAME_A_ID = 'fp3d002a_synth_frame_a_v1';
export const SYNTH_FRAME_A_OUTER_AREA_MM2 = 2900;
export const SYNTH_FRAME_A_CAVITY_AREA_MM2 = 140;
export const SYNTH_FRAME_A_NET_AREA_MM2 = 2760;
/** Point in local mm (pre-centering) that sits in the long foot only — orientation oracle. */
export const SYNTH_FRAME_A_FOOT_SAMPLE_MM: ContourPointMm = { x: 70, y: 10 };
/** Point that must be empty (outside material) if X/Y swapped incorrectly after centering checks. */
export const SYNTH_FRAME_A_EMPTY_SAMPLE_MM: ContourPointMm = { x: 70, y: 40 };

export function createSyntheticFrameAContour(): ProfileContourGeometry {
  return {
    units: 'mm',
    outer: [
      { x: 0, y: 0 },
      { x: 80, y: 0 },
      { x: 80, y: 25 },
      { x: 30, y: 25 },
      { x: 30, y: 55 },
      { x: 0, y: 55 },
    ],
    cavities: [
      [
        { x: 8, y: 8 },
        { x: 22, y: 8 },
        { x: 22, y: 18 },
        { x: 8, y: 18 },
      ],
    ],
    datum: {
      x: 0,
      y: 0,
      description:
        'Declared profile-local datum at outer bottom-left (mm). Assembly placement uses BAR_BASIS + part matrix — datum is not redefined.',
    },
    orientation: 'local_xy_extrude_z',
    revision: 'synth-frame-a-v1',
    provenance: syntheticProvenance(SYNTH_FRAME_A_ID, 'asymmetric frame A with cavity'),
    representation: 'contour_derived',
  };
}

/**
 * Fixture B — Asymmetric sliding sash with cavity and independent datum.
 * Outer: (0,0)-(50,0)-(50,40)-(15,40)-(15,18)-(0,18)
 *   = 50×40 rect − notch 15×22 = 2000 − 330 = 1670 mm²
 * Cavity: (6,4)-(14,4)-(14,12)-(6,12) → 8×8 = 64 mm²
 * Net = 1606 mm²
 * Datum declared at (0,0); long arm along +X.
 */
export const SYNTH_SASH_B_ID = 'fp3d002a_synth_sash_b_v1';
export const SYNTH_SASH_B_OUTER_AREA_MM2 = 1670;
export const SYNTH_SASH_B_CAVITY_AREA_MM2 = 64;
export const SYNTH_SASH_B_NET_AREA_MM2 = 1606;
export const SYNTH_SASH_B_FOOT_SAMPLE_MM: ContourPointMm = { x: 40, y: 8 };
/** Inside the notch (outside material) at low X / high Y. */
export const SYNTH_SASH_B_EMPTY_SAMPLE_MM: ContourPointMm = { x: 8, y: 30 };

export function createSyntheticSashBContour(): ProfileContourGeometry {
  return {
    units: 'mm',
    outer: [
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 50, y: 40 },
      { x: 15, y: 40 },
      { x: 15, y: 18 },
      { x: 0, y: 18 },
    ],
    cavities: [
      [
        { x: 6, y: 4 },
        { x: 14, y: 4 },
        { x: 14, y: 12 },
        { x: 6, y: 12 },
      ],
    ],
    datum: {
      x: 0,
      y: 0,
      description:
        'Independent sash datum at outer bottom-left (mm). Track Z / openingPath are assembly placement — not this datum.',
    },
    orientation: 'local_xy_extrude_z',
    revision: 'synth-sash-b-v1',
    provenance: syntheticProvenance(SYNTH_SASH_B_ID, 'asymmetric sliding sash B with cavity'),
    representation: 'contour_derived',
  };
}

/**
 * Fixture C — Second sash revision: extend +X foot by +10 mm (known geometric change).
 * Outer: (0,0)-(60,0)-(60,40)-(15,40)-(15,18)-(0,18)
 *   = 60×40 − 15×22 = 2400 − 330 = 2070 mm²
 * Same cavity 64 → net 2006 mm²
 */
export const SYNTH_SASH_C_ID = 'fp3d002a_synth_sash_c_v1';
export const SYNTH_SASH_C_OUTER_AREA_MM2 = 2070;
export const SYNTH_SASH_C_CAVITY_AREA_MM2 = 64;
export const SYNTH_SASH_C_NET_AREA_MM2 = 2006;

export function createSyntheticSashCContour(): ProfileContourGeometry {
  const base = createSyntheticSashBContour();
  return {
    ...base,
    outer: [
      { x: 0, y: 0 },
      { x: 60, y: 0 },
      { x: 60, y: 40 },
      { x: 15, y: 40 },
      { x: 15, y: 18 },
      { x: 0, y: 18 },
    ],
    revision: 'synth-sash-c-v1',
    provenance: syntheticProvenance(SYNTH_SASH_C_ID, 'sash revision C (+10 mm X foot)'),
  };
}

export function assertSyntheticAreaOracles(): {
  frameA: { outer: number; cavity: number; net: number };
  sashB: { outer: number; cavity: number; net: number };
  sashC: { outer: number; cavity: number; net: number };
} {
  const a = createSyntheticFrameAContour();
  const b = createSyntheticSashBContour();
  const c = createSyntheticSashCContour();
  return {
    frameA: {
      outer: polygonAreaMm2(a.outer),
      cavity: polygonAreaMm2(a.cavities[0]),
      net: polygonAreaMm2(a.outer) - polygonAreaMm2(a.cavities[0]),
    },
    sashB: {
      outer: polygonAreaMm2(b.outer),
      cavity: polygonAreaMm2(b.cavities[0]),
      net: polygonAreaMm2(b.outer) - polygonAreaMm2(b.cavities[0]),
    },
    sashC: {
      outer: polygonAreaMm2(c.outer),
      cavity: polygonAreaMm2(c.cavities[0]),
      net: polygonAreaMm2(c.outer) - polygonAreaMm2(c.cavities[0]),
    },
  };
}

export function validateOrThrowSynthetic(contour: ProfileContourGeometry): void {
  const v = validateProfileContour(contour);
  if (!v.ok) {
    throw new Error(`synthetic contour invalid: ${v.code} ${v.message}`);
  }
}

export const FP3D002A_COMMERCIAL_SOURCE_STATUS = {
  status: 'SOURCE_DATA_BLOCKED' as const,
  note: 'FP-ALU-001 remains SOURCE DATA BLOCKED. Synthetic contours are not commercial evidence.',
};
