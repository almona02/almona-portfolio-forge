/**
 * FP-DXF-002 — Shared millimetre coordinate space for source overlay + candidates.
 * Source preview entities and candidate rings are both in mm after extraction.
 * Do not mix untransformed drawing units with local profile coordinates.
 */

import type { DxfExtractedPoint, DxfExtractResponse, DxfProfileCandidate } from '@/lib/fabricator/dxf/dxfContourBridge';

export type ViewBoxMm = { minX: number; minY: number; width: number; height: number };

export function pointsToPath(points: DxfExtractedPoint[], closed = true): string {
  if (!points.length) return '';
  const [first, ...rest] = points;
  let d = `M ${first.x} ${-first.y}`;
  for (const p of rest) d += ` L ${p.x} ${-p.y}`;
  if (closed) d += ' Z';
  return d;
}

export function computeDrawingViewBox(extract: DxfExtractResponse | null): ViewBoxMm {
  const pts: DxfExtractedPoint[] = [];
  for (const e of extract?.source_preview?.entities ?? []) {
    pts.push(...(e.points_mm ?? []));
  }
  for (const c of extract?.candidates ?? []) {
    pts.push(...c.outer.points_mm);
    for (const cav of c.cavities) pts.push(...cav.points_mm);
  }
  if (!pts.length) return { minX: 0, minY: 0, width: 100, height: 100 };
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const pad = Math.max(2, 0.05 * Math.max(maxX - minX, maxY - minY, 1));
  return {
    minX: minX - pad,
    minY: minY - pad,
    width: Math.max(1, maxX - minX + 2 * pad),
    height: Math.max(1, maxY - minY + 2 * pad),
  };
}

export function candidateViewBox(candidate: DxfProfileCandidate): ViewBoxMm {
  const pts = [...candidate.outer.points_mm, ...candidate.cavities.flatMap((c) => c.points_mm)];
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const pad = Math.max(1, 0.08 * Math.max(maxX - minX, maxY - minY, 1));
  return {
    minX: minX - pad,
    minY: minY - pad,
    width: Math.max(1, maxX - minX + 2 * pad),
    height: Math.max(1, maxY - minY + 2 * pad),
  };
}

/** SVG viewBox string — Y flipped so engineering +Y is up visually. */
export function toSvgViewBox(box: ViewBoxMm): string {
  // After flipping Y in path construction (y → -y), viewBox uses negated maxY as origin.
  return `${box.minX} ${-(box.minY + box.height)} ${box.width} ${box.height}`;
}

export function handlesForCandidate(candidate: DxfProfileCandidate): Set<string> {
  const set = new Set<string>();
  for (const h of candidate.outer.source_entity_handles ?? []) set.add(h);
  for (const cav of candidate.cavities) {
    for (const h of cav.source_entity_handles ?? []) set.add(h);
  }
  return set;
}
