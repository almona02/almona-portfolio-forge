/**
 * FP-3D-001 — Contour-derived profile cross-section (software qualification).
 *
 * Reuses existing Shape/Path/ExtrudeGeometry + ProfileCrossSection shape/chambers
 * representation. Does not introduce a parallel profile schema or CAD kernel.
 *
 * Methodology notes (recorded for engineering decisions):
 * - Computational geometry: shoelace area, point-in-polygon, segment intersection
 *   for topology validation (Open Frame Studio / JSketcher-style contour discipline).
 * - Three.js ExtrudeGeometry: outer Shape + Path holes; tessellation approximates
 *   curves — this milestone uses polyline contours only (no arc claim).
 * - Differential testing: prismatic volume oracle = net section area × length
 *   (mitred / bevelled geometry excluded from that oracle).
 * - Property-based: reject invalid topology rather than silently substituting.
 *
 * SYNTHETIC fixtures are geometry qualification only — not supplier accuracy.
 * Commercial Fixture B: BLOCKED when no trustworthy contour exists in-repo.
 */

import { BufferGeometry, ExtrudeGeometry, Path, Shape, Vector2 } from 'three';
import type { Profile } from '@/types/fabricator';
import type { ProfileCrossSection } from './windowGeometry';

export type ContourPointMm = { x: number; y: number };

export type ContourProvenanceKind =
  | 'synthetic_qualification'
  | 'commercial_supplier'
  | 'simplified_procedural'
  | 'source_file_geometry';

export type ContourRepresentation = 'contour_derived' | 'simplified_rectangular';

/**
 * Contour geometry on a Profile (mm, local XY, extrude along +Z before BAR_BASIS).
 * Extends the existing Profile model — not a parallel catalog schema.
 */
export interface ProfileContourGeometry {
  units: 'mm';
  /** Outer boundary (closed or open; validator closes). Prefer CCW. */
  outer: ContourPointMm[];
  /** Internal cavities (holes). Prefer opposite winding to outer. */
  cavities: ContourPointMm[][];
  /** Reference datum in local mm coordinates. */
  datum: { x: number; y: number; description: string };
  orientation: 'local_xy_extrude_z';
  /** Geometry revision string (fingerprint-affecting when contour present). */
  revision: string;
  provenance: {
    kind: ContourProvenanceKind;
    label: string;
    sourceDocumentRevision?: string | null;
    manufacturer?: string | null;
    systemId?: string | null;
    profileId?: string | null;
  };
  representation: ContourRepresentation;
}

export type ContourValidationCode =
  | 'ok'
  | 'missing_outer'
  | 'invalid_numeric'
  | 'unclosed_or_degenerate'
  | 'zero_area'
  | 'self_intersection'
  | 'invalid_cavity'
  | 'cavity_outside'
  | 'cavity_edge_outside'
  | 'cavity_boundary_contact'
  | 'cavity_overlap'
  | 'unsupported_nested_cavities'
  | 'duplicate_vertices'
  | 'inconsistent_units'
  | 'unsupported_topology'
  | 'dimension_contour_mismatch';

export type ContourValidationResult =
  | {
      ok: true;
      code: 'ok';
      derivedWidthMm: number;
      derivedDepthMm: number;
      outerAreaMm2: number;
      cavityAreaMm2: number;
      netAreaMm2: number;
      warnings: ContourValidationCode[];
    }
  | {
      ok: false;
      code: ContourValidationCode;
      message: string;
      warnings: ContourValidationCode[];
    };

/**
 * Numerical conventions (mm):
 * - GEOM_EPS: absolute coordinate / cross-product tolerance for intersection tests.
 * - CLOSE_EPS_MM: treat first≈last as a closed ring (strip duplicate closing vertex).
 * - BOUNDARY_EPS_MM: point-to-edge distance at which a cavity is “on” the outer boundary.
 *   Cavities must be strictly interior — boundary contact is rejected (not repaired).
 * - Consecutive duplicate vertices (distance ≤ CLOSE_EPS_MM) are rejected; we do not
 *   silently collapse ambiguous supplier topology.
 * - Edge-containment samples EDGE_SAMPLE_COUNT interior points per cavity edge so concave
 *   outer contours cannot hide an edge that leaves the material region without crossing
 *   an outer segment (centroid-only and vertex-only checks are insufficient).
 */
const EPS = 1e-9;
const GEOM_EPS = 1e-7;
export const CLOSE_EPS_MM = 1e-4;
export const BOUNDARY_EPS_MM = 1e-3;
/** Declared vs contour-derived face width/depth disagreement (mm). */
export const CONTOUR_DIMENSION_TOLERANCE_MM = 0.5;
/** Max relative error for prismatic ExtrudeGeometry volume vs area×length (no bevel). */
export const PRISMATIC_VOLUME_REL_TOLERANCE = 0.01;
const EDGE_SAMPLE_COUNT = 12;

function isFinitePoint(p: ContourPointMm | undefined): p is ContourPointMm {
  return Boolean(p) && Number.isFinite(p!.x) && Number.isFinite(p!.y);
}

/** Shoelace polygon area (mm²). Absolute value. */
export function polygonAreaMm2(points: ContourPointMm[]): number {
  if (points.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) * 0.5;
}

export function ensureClosedRing(points: ContourPointMm[]): ContourPointMm[] {
  if (points.length < 2) return points.slice();
  const first = points[0];
  const last = points[points.length - 1];
  if (Math.hypot(first.x - last.x, first.y - last.y) <= CLOSE_EPS_MM) {
    return points.slice(0, -1);
  }
  return points.slice();
}

function orient(
  o: ContourPointMm,
  p: ContourPointMm,
  q: ContourPointMm,
): number {
  return (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x);
}

function pointOnSegment(
  p: ContourPointMm,
  a: ContourPointMm,
  b: ContourPointMm,
  eps = BOUNDARY_EPS_MM,
): boolean {
  const cross = Math.abs(orient(a, b, p));
  if (cross > eps * Math.max(1, Math.hypot(b.x - a.x, b.y - a.y))) return false;
  const dot = (p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y);
  if (dot < -eps) return false;
  const lenSq = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
  if (dot > lenSq + eps) return false;
  return true;
}

/**
 * Proper crossing OR shared interior point (including T-junction / collinear overlap).
 * Adjacent polygon edges that only share an endpoint are not reported by callers.
 */
export function segmentsIntersectOrTouch(
  a1: ContourPointMm,
  a2: ContourPointMm,
  b1: ContourPointMm,
  b2: ContourPointMm,
): boolean {
  const d1 = orient(a1, a2, b1);
  const d2 = orient(a1, a2, b2);
  const d3 = orient(b1, b2, a1);
  const d4 = orient(b1, b2, a2);

  if (
    ((d1 > GEOM_EPS && d2 < -GEOM_EPS) || (d1 < -GEOM_EPS && d2 > GEOM_EPS)) &&
    ((d3 > GEOM_EPS && d4 < -GEOM_EPS) || (d3 < -GEOM_EPS && d4 > GEOM_EPS))
  ) {
    return true;
  }

  if (Math.abs(d1) <= GEOM_EPS && pointOnSegment(b1, a1, a2)) return true;
  if (Math.abs(d2) <= GEOM_EPS && pointOnSegment(b2, a1, a2)) return true;
  if (Math.abs(d3) <= GEOM_EPS && pointOnSegment(a1, b1, b2)) return true;
  if (Math.abs(d4) <= GEOM_EPS && pointOnSegment(a2, b1, b2)) return true;
  return false;
}

/** @deprecated use segmentsIntersectOrTouch — retained name for call sites. */
function segmentsIntersect(
  a1: ContourPointMm,
  a2: ContourPointMm,
  b1: ContourPointMm,
  b2: ContourPointMm,
): boolean {
  return segmentsIntersectOrTouch(a1, a2, b1, b2);
}

export function polygonSelfIntersects(points: ContourPointMm[]): boolean {
  const ring = ensureClosedRing(points);
  const n = ring.length;
  if (n < 4) return false;
  for (let i = 0; i < n; i++) {
    const a1 = ring[i];
    const a2 = ring[(i + 1) % n];
    for (let j = i + 1; j < n; j++) {
      // Skip the same edge and edges that share a vertex (adjacent in the ring).
      if (i === j) continue;
      if ((i + 1) % n === j || (j + 1) % n === i) continue;
      if (i === 0 && j === n - 1) continue;
      if (j === 0 && i === n - 1) continue;
      const b1 = ring[j];
      const b2 = ring[(j + 1) % n];
      if (segmentsIntersect(a1, a2, b1, b2)) return true;
    }
  }
  return false;
}

/** Ray-cast point-in-polygon (boundary counts as inside). */
export function pointInPolygon(point: ContourPointMm, polygon: ContourPointMm[]): boolean {
  const ring = ensureClosedRing(polygon);
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i].x;
    const yi = ring[i].y;
    const xj = ring[j].x;
    const yj = ring[j].y;
    const denom = yj - yi || EPS;
    const intersect =
      yi > point.y !== yj > point.y &&
      point.x < ((xj - xi) * (point.y - yi)) / denom + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function pointOnPolygonBoundary(
  point: ContourPointMm,
  polygon: ContourPointMm[],
  eps = BOUNDARY_EPS_MM,
): boolean {
  const ring = ensureClosedRing(polygon);
  for (let i = 0; i < ring.length; i++) {
    if (pointOnSegment(point, ring[i], ring[(i + 1) % ring.length], eps)) return true;
  }
  return false;
}

/** Strict interior: inside polygon and not on boundary. */
export function pointStrictlyInsidePolygon(
  point: ContourPointMm,
  polygon: ContourPointMm[],
): boolean {
  if (pointOnPolygonBoundary(point, polygon)) return false;
  return pointInPolygon(point, polygon);
}

export function hasConsecutiveDuplicateVertices(points: ContourPointMm[]): boolean {
  const ring = ensureClosedRing(points);
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    if (Math.hypot(a.x - b.x, a.y - b.y) <= CLOSE_EPS_MM) return true;
  }
  return false;
}

/**
 * True when the entire open segment lies in the strict interior of `container`.
 * Samples interior edge points — required for concave containers where vertices
 * alone do not prove the edge stays inside.
 */
export function segmentStrictlyInsidePolygon(
  a: ContourPointMm,
  b: ContourPointMm,
  container: ContourPointMm[],
): boolean {
  if (!pointStrictlyInsidePolygon(a, container) || !pointStrictlyInsidePolygon(b, container)) {
    return false;
  }
  const ring = ensureClosedRing(container);
  for (let i = 0; i < ring.length; i++) {
    if (segmentsIntersectOrTouch(a, b, ring[i], ring[(i + 1) % ring.length])) {
      // Endpoints may lie near vertices; any touch/cross with container edges fails containment.
      return false;
    }
  }
  for (let s = 1; s <= EDGE_SAMPLE_COUNT; s++) {
    const t = s / (EDGE_SAMPLE_COUNT + 1);
    const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    if (!pointStrictlyInsidePolygon(p, container)) return false;
  }
  return true;
}

export function ringStrictlyContainedIn(
  inner: ContourPointMm[],
  outer: ContourPointMm[],
): { ok: true } | { ok: false; code: ContourValidationCode; message: string } {
  const ring = ensureClosedRing(inner);
  for (const v of ring) {
    if (pointOnPolygonBoundary(v, outer)) {
      return { ok: false, code: 'cavity_boundary_contact', message: 'cavity_vertex_on_outer_boundary' };
    }
    if (!pointInPolygon(v, outer)) {
      return { ok: false, code: 'cavity_outside', message: 'cavity_vertex_outside_outer' };
    }
  }
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    if (!segmentStrictlyInsidePolygon(a, b, outer)) {
      // Distinguish boundary touch vs edge leaving the region.
      if (
        pointOnPolygonBoundary(a, outer) ||
        pointOnPolygonBoundary(b, outer) ||
        [...Array(EDGE_SAMPLE_COUNT)].some((_, s) => {
          const t = (s + 1) / (EDGE_SAMPLE_COUNT + 1);
          return pointOnPolygonBoundary(
            { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t },
            outer,
          );
        })
      ) {
        return { ok: false, code: 'cavity_boundary_contact', message: 'cavity_edge_touches_outer' };
      }
      return { ok: false, code: 'cavity_edge_outside', message: 'cavity_edge_leaves_outer' };
    }
  }
  return { ok: true };
}

export function ringsOverlapOrNest(
  a: ContourPointMm[],
  b: ContourPointMm[],
): 'disjoint' | 'overlap' | 'a_contains_b' | 'b_contains_a' {
  const ra = ensureClosedRing(a);
  const rb = ensureClosedRing(b);
  // Edge intersections ⇒ overlap (or nesting with shared boundary — still unsupported).
  for (let i = 0; i < ra.length; i++) {
    for (let j = 0; j < rb.length; j++) {
      if (
        segmentsIntersectOrTouch(ra[i], ra[(i + 1) % ra.length], rb[j], rb[(j + 1) % rb.length])
      ) {
        return 'overlap';
      }
    }
  }
  const aInB = ra.every((p) => pointInPolygon(p, rb));
  const bInA = rb.every((p) => pointInPolygon(p, ra));
  if (aInB && bInA) return 'overlap';
  if (bInA) return 'a_contains_b';
  if (aInB) return 'b_contains_a';
  // Vertex of one inside the other without full containment ⇒ overlap
  if (ra.some((p) => pointStrictlyInsidePolygon(p, rb)) || rb.some((p) => pointStrictlyInsidePolygon(p, ra))) {
    return 'overlap';
  }
  return 'disjoint';
}

export function bboxOf(points: ContourPointMm[]): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  depth: number;
} {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return {
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX,
    depth: maxY - minY,
  };
}

/**
 * Validate contour topology before extrusion.
 * Does not silently substitute or repair ambiguous supplier geometry.
 *
 * Containment is NOT centroid-only: every cavity vertex and edge sample must lie
 * in the strict interior of the outer contour; cavity–outer edge contact is rejected.
 */
export function validateProfileContour(
  contour: ProfileContourGeometry | null | undefined,
  declared?: { widthMm?: number | null; depthMm?: number | null },
): ContourValidationResult {
  const warnings: ContourValidationCode[] = [];
  if (!contour) {
    return { ok: false, code: 'missing_outer', message: 'missing_contour', warnings };
  }
  if (contour.units !== 'mm') {
    return {
      ok: false,
      code: 'inconsistent_units',
      message: `unsupported_units:${String(contour.units)}`,
      warnings,
    };
  }
  if (!Array.isArray(contour.outer) || contour.outer.length < 3) {
    return { ok: false, code: 'missing_outer', message: 'outer_requires_3_points', warnings };
  }
  if (!contour.outer.every(isFinitePoint)) {
    return { ok: false, code: 'invalid_numeric', message: 'non_finite_outer_coordinate', warnings };
  }
  if (hasConsecutiveDuplicateVertices(contour.outer)) {
    return {
      ok: false,
      code: 'duplicate_vertices',
      message: 'outer_consecutive_duplicate_vertices',
      warnings,
    };
  }
  const outer = ensureClosedRing(contour.outer);
  if (outer.length < 3) {
    return { ok: false, code: 'unclosed_or_degenerate', message: 'degenerate_outer', warnings };
  }
  const outerArea = polygonAreaMm2(outer);
  if (outerArea <= EPS) {
    return { ok: false, code: 'zero_area', message: 'outer_zero_area', warnings };
  }
  if (polygonSelfIntersects(outer)) {
    return { ok: false, code: 'self_intersection', message: 'outer_self_intersects', warnings };
  }

  let cavityArea = 0;
  const cavityRings: ContourPointMm[][] = [];
  const cavities = contour.cavities ?? [];
  for (let i = 0; i < cavities.length; i++) {
    const cav = cavities[i];
    if (!Array.isArray(cav) || cav.length < 3 || !cav.every(isFinitePoint)) {
      return {
        ok: false,
        code: 'invalid_cavity',
        message: `invalid_cavity_index_${i}`,
        warnings,
      };
    }
    if (hasConsecutiveDuplicateVertices(cav)) {
      return {
        ok: false,
        code: 'duplicate_vertices',
        message: `cavity_consecutive_duplicate_vertices_${i}`,
        warnings,
      };
    }
    const ring = ensureClosedRing(cav);
    if (ring.length < 3) {
      return {
        ok: false,
        code: 'unclosed_or_degenerate',
        message: `degenerate_cavity_${i}`,
        warnings,
      };
    }
    const area = polygonAreaMm2(ring);
    if (area <= EPS) {
      return { ok: false, code: 'zero_area', message: `cavity_zero_area_${i}`, warnings };
    }
    if (polygonSelfIntersects(ring)) {
      return {
        ok: false,
        code: 'self_intersection',
        message: `cavity_self_intersects_${i}`,
        warnings,
      };
    }
    const contained = ringStrictlyContainedIn(ring, outer);
    if (!contained.ok) {
      return {
        ok: false,
        code: contained.code,
        message: `${contained.message}_${i}`,
        warnings,
      };
    }
    cavityRings.push(ring);
    cavityArea += area;
  }

  for (let i = 0; i < cavityRings.length; i++) {
    for (let j = i + 1; j < cavityRings.length; j++) {
      const rel = ringsOverlapOrNest(cavityRings[i], cavityRings[j]);
      if (rel === 'a_contains_b' || rel === 'b_contains_a') {
        return {
          ok: false,
          code: 'unsupported_nested_cavities',
          message: `nested_cavities_${i}_${j}`,
          warnings,
        };
      }
      if (rel === 'overlap') {
        return {
          ok: false,
          code: 'cavity_overlap',
          message: `overlapping_cavities_${i}_${j}`,
          warnings,
        };
      }
    }
  }

  if (cavityArea >= outerArea - EPS) {
    return {
      ok: false,
      code: 'unsupported_topology',
      message: 'cavities_consume_outer',
      warnings,
    };
  }

  const box = bboxOf(outer);
  if (
    declared?.widthMm != null &&
    Number.isFinite(declared.widthMm) &&
    Math.abs(declared.widthMm - box.width) > CONTOUR_DIMENSION_TOLERANCE_MM
  ) {
    warnings.push('dimension_contour_mismatch');
  }
  if (
    declared?.depthMm != null &&
    Number.isFinite(declared.depthMm) &&
    Math.abs(declared.depthMm - box.depth) > CONTOUR_DIMENSION_TOLERANCE_MM
  ) {
    warnings.push('dimension_contour_mismatch');
  }

  // Hard-fail when both declared dimensions disagree (ambiguous stretch vs contour).
  if (
    warnings.includes('dimension_contour_mismatch') &&
    declared?.widthMm != null &&
    declared?.depthMm != null &&
    Math.abs(declared.widthMm - box.width) > CONTOUR_DIMENSION_TOLERANCE_MM &&
    Math.abs(declared.depthMm - box.depth) > CONTOUR_DIMENSION_TOLERANCE_MM
  ) {
    return {
      ok: false,
      code: 'dimension_contour_mismatch',
      message: 'declared_dimensions_disagree_with_contour',
      warnings,
    };
  }

  return {
    ok: true,
    code: 'ok',
    derivedWidthMm: box.width,
    derivedDepthMm: box.depth,
    outerAreaMm2: outerArea,
    cavityAreaMm2: cavityArea,
    netAreaMm2: outerArea - cavityArea,
    warnings,
  };
}

/**
 * Coordinate-frame map for extrusion / assembly (does not redefine engineering datum).
 *
 * | Frame | Meaning |
 * | --- | --- |
 * | declaredDatumMm | ProfileContourGeometry.datum (authoring reference) |
 * | bboxCenterMm | Midpoint of outer AABB (used to center ExtrudeGeometry shape) |
 * | renderingOriginM | Local meters after centering: p_m = (p_mm − bboxCenter) / 1000 |
 * | extrusionBasis | ExtrudeGeometry +Z depth, then BAR_BASIS maps Z→X, X→Y, Y→Z |
 * | assembly | part.matrix from createGoldTierMiteredFrame |
 *
 * Future System Studio mating surfaces must declare their own profile-role placement
 * relative to `declaredDatumMm`, not assume bbox centering is the engineering datum.
 */
export function describeContourCoordinateFrames(contour: ProfileContourGeometry): {
  declaredDatumMm: { x: number; y: number; description: string };
  bboxCenterMm: { x: number; y: number };
  mmToCenteredMeters: (p: ContourPointMm) => { x: number; y: number };
  notes: string[];
} {
  const outer = ensureClosedRing(contour.outer);
  const box = bboxOf(outer);
  const bboxCenterMm = {
    x: (box.minX + box.maxX) / 2,
    y: (box.minY + box.maxY) / 2,
  };
  return {
    declaredDatumMm: { ...contour.datum },
    bboxCenterMm,
    mmToCenteredMeters: (p) => ({
      x: (p.x - bboxCenterMm.x) / 1000,
      y: (p.y - bboxCenterMm.y) / 1000,
    }),
    notes: [
      'Declared datum is preserved in contourProvenance; extrusion centers on bbox mid for BAR_BASIS compatibility.',
      'bbox center ≠ declared datum unless they coincide numerically.',
      'Mating surfaces / profile-role placement (future Studio) must reference declaredDatumMm explicitly.',
    ],
  };
}

function toCenteredMeters(
  pointsMm: ContourPointMm[],
  originMm: { x: number; y: number },
): Vector2[] {
  return ensureClosedRing(pointsMm).map(
    (p) => new Vector2((p.x - originMm.x) / 1000, (p.y - originMm.y) / 1000),
  );
}

/**
 * Convert a validated contour into the existing ProfileCrossSection shape/chambers
 * contract (meters, centered on outer bbox — matches gold-tier centering convention).
 */
export function contourToProfileCrossSection(
  contour: ProfileContourGeometry,
  validation: Extract<ContourValidationResult, { ok: true }>,
  profile: Profile,
): ProfileCrossSection {
  const outer = ensureClosedRing(contour.outer);
  const box = bboxOf(outer);
  const center = {
    x: (box.minX + box.maxX) / 2,
    y: (box.minY + box.maxY) / 2,
  };
  const shape = toCenteredMeters(outer, center);
  const chambers = (contour.cavities ?? []).map((cav) => toCenteredMeters(cav, center));

  return {
    shape,
    width: validation.derivedWidthMm / 1000,
    depth: validation.derivedDepthMm / 1000,
    material: profile.material || 'aluminum',
    color: profile.color,
    glassPocket: {
      width: (validation.derivedWidthMm / 1000) * 0.1,
      depth: (validation.derivedDepthMm / 1000) * 0.5,
      offsetZ: 0,
    },
    metadata: {
      chambers,
      gasketGrooves: [],
      glassPocket: [],
      drainageChannels: [],
    },
    representation: 'contour_derived',
    contourProvenance: {
      kind: contour.provenance.kind,
      label: contour.provenance.label,
      revision: contour.revision,
      units: 'mm',
      datum: contour.datum,
      warnings: validation.warnings,
    },
  };
}

/**
 * Extrude a contour-derived section without bevel (prismatic oracle-compatible).
 * Uses existing Three.js ExtrudeGeometry + Path holes.
 */
export function extrudeContourCrossSection(
  section: Pick<ProfileCrossSection, 'shape' | 'metadata'>,
  lengthM: number,
): ExtrudeGeometry {
  const mainShape = new Shape(section.shape);
  for (const chamber of section.metadata?.chambers ?? []) {
    mainShape.holes.push(new Path(chamber));
  }
  const geometry = new ExtrudeGeometry(mainShape, {
    steps: 1,
    depth: lengthM,
    bevelEnabled: false,
  });
  Object.assign(geometry.userData, {
    representation: 'contour_derived',
    hasChambers: (section.metadata?.chambers?.length ?? 0) > 0,
  });
  return geometry;
}

/**
 * Approximate solid volume of a BufferGeometry via signed tetrahedra (m³).
 * Tessellation-sensitive; for prismatic contour fixtures prefer area×length oracle.
 */
export function measureBufferGeometryVolumeM3(geometry: BufferGeometry): number {
  const pos = geometry.getAttribute('position');
  if (!pos) return 0;
  const index = geometry.getIndex();
  let volume = 0;
  const tri = (i0: number, i1: number, i2: number) => {
    const ax = pos.getX(i0);
    const ay = pos.getY(i0);
    const az = pos.getZ(i0);
    const bx = pos.getX(i1);
    const by = pos.getY(i1);
    const bz = pos.getZ(i1);
    const cx = pos.getX(i2);
    const cy = pos.getY(i2);
    const cz = pos.getZ(i2);
    volume +=
      (-cx * by * az + bx * cy * az + cx * ay * bz - ax * cy * bz - bx * ay * cz + ax * by * cz) /
      6;
  };
  if (index) {
    for (let i = 0; i < index.count; i += 3) {
      tri(index.getX(i), index.getX(i + 1), index.getX(i + 2));
    }
  } else {
    for (let i = 0; i < pos.count; i += 3) {
      tri(i, i + 1, i + 2);
    }
  }
  return Math.abs(volume);
}

/** Sample whether a local-section point (meters, centered) is solid material. */
export function sectionContainsMaterial(
  section: Pick<ProfileCrossSection, 'shape' | 'metadata'>,
  xM: number,
  yM: number,
): boolean {
  const toMm = (v: Vector2): ContourPointMm => ({ x: v.x * 1000, y: v.y * 1000 });
  const outer = section.shape.map(toMm);
  const p = { x: xM * 1000, y: yM * 1000 };
  if (!pointInPolygon(p, outer)) return false;
  for (const chamber of section.metadata?.chambers ?? []) {
    if (pointInPolygon(p, chamber.map(toMm))) return false;
  }
  return true;
}

/**
 * Fixture A — Independently defined analytical L-section with one cavity.
 * SYNTHETIC GEOMETRY QUALIFICATION ONLY.
 *
 * Outer L (mm, CCW): (0,0)-(60,0)-(60,20)-(20,20)-(20,60)-(0,60)
 *   Area = 60×20 + 20×40 = 2000 mm²
 * Cavity (mm): (5,5)-(15,5)-(15,15)-(5,15)
 *   Area = 100 mm²
 * Net section area = 1900 mm²
 * Prismatic volume for length L_mm = 1900 × L_mm  mm³
 */
export const SYNTHETIC_L_SECTION_FIXTURE_ID = 'synth_l_section_cavity_v1';

export const SYNTHETIC_L_SECTION_NET_AREA_MM2 = 1900;
export const SYNTHETIC_L_SECTION_OUTER_AREA_MM2 = 2000;
export const SYNTHETIC_L_SECTION_CAVITY_AREA_MM2 = 100;

export function createSyntheticLSectionContour(): ProfileContourGeometry {
  return {
    units: 'mm',
    outer: [
      { x: 0, y: 0 },
      { x: 60, y: 0 },
      { x: 60, y: 20 },
      { x: 20, y: 20 },
      { x: 20, y: 60 },
      { x: 0, y: 60 },
    ],
    cavities: [
      [
        { x: 5, y: 5 },
        { x: 15, y: 5 },
        { x: 15, y: 15 },
        { x: 5, y: 15 },
      ],
    ],
    datum: {
      x: 0,
      y: 0,
      description:
        'Declared profile-local datum at outer bottom-left (mm). Extrusion centers on bbox mid for BAR_BASIS — datum is not redefined.',
    },
    orientation: 'local_xy_extrude_z',
    revision: 'synth-l-v1',
    provenance: {
      kind: 'synthetic_qualification',
      label: 'SYNTHETIC GEOMETRY QUALIFICATION ONLY — analytical L-section with cavity',
      sourceDocumentRevision: null,
      manufacturer: null,
      systemId: null,
      profileId: SYNTHETIC_L_SECTION_FIXTURE_ID,
    },
    representation: 'contour_derived',
  };
}

/** Attach synthetic contour to a frame Profile for qualification / demo packs. */
export function withSyntheticLSectionContour(profile: Profile): Profile {
  return {
    ...profile,
    id: profile.id || SYNTHETIC_L_SECTION_FIXTURE_ID,
    width: profile.width || 60,
    height: profile.height || 60,
    thickness: profile.thickness ?? 2,
    contourGeometry: profile.contourGeometry ?? createSyntheticLSectionContour(),
  };
}

/** Stable digest of contour for fingerprint extension (only when contour present). */
export function contourGeometryDigest(contour: ProfileContourGeometry): string {
  const outer = ensureClosedRing(contour.outer).map((p) => [p.x, p.y]);
  const cavities = (contour.cavities ?? []).map((c) =>
    ensureClosedRing(c).map((p) => [p.x, p.y]),
  );
  return JSON.stringify({
    units: contour.units,
    revision: contour.revision,
    representation: contour.representation,
    provenanceKind: contour.provenance.kind,
    outer,
    cavities,
    datum: contour.datum,
  });
}

/** Commercial Fixture B status for this milestone. */
export const COMMERCIAL_CONTOUR_FIXTURE_STATUS = {
  status: 'BLOCKED' as const,
  reason:
    'No trustworthy manufacturer outer/inner contour polyline is bound in catalog packs or parsed DXF records in this worktree. Available DXFs are simulated, unparsed sheets, or machine-manual text — not qualified commercial section geometry.',
};
