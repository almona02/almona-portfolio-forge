/**
 * FP-STUDIO-002R / 002R-CLOSE — Sliding track Z clearance contract (DESIGN / SIMULATION ONLY).
 *
 * Parameter: slidingTrackClearanceMm
 * Units: millimetres
 * Meaning: inward clearance from each face of the (safe) frame depth envelope
 *          before placing sliding-track rail centers on the depth (Z) axis.
 * Datum: frame cross-section depth centerline (Three.js Z); overall window
 *        width/height are unaffected.
 *
 * Default (when unset): min(10, safeDepthMm * 0.15) mm
 *   For kompen_60_eco frame depth 60 mm → safeDepth 60 → default 9 mm → track
 *   centers at approximately ±15 mm (Muse-verified).
 * Synthetic 4 mm → track centers at approximately ±20 mm (Muse-verified).
 *
 * Ordering vs functional feasibility (2-track):
 *   - Ordering max = (safeDepth − trackDepth) / 2 → both rail centers coincide at Z=0.
 *     Coincident tracks are NOT a valid functional sliding assembly.
 *   - Functional max = (safeDepth − 2·trackDepth) / 2 → rail centers remain separated
 *     by at least trackDepth (non-overlapping track envelopes from layout algebra).
 *   - Sash envelope nesting / manufacturer stacking clearances are NOT available as
 *     certified inputs here; without those, operator release above functional max
 *     remains blocked (experimental preview only).
 *
 * This is NOT CuttingCalibration.variations.assemblyClearance (cut-length only).
 * Synthetic / experimental values are never manufacturer-certified clearances.
 */

export type SlidingTrackClearanceLimits = {
  frameDepthMm: number;
  safeDepthMm: number;
  trackDepthMm: number;
  defaultClearanceMm: number;
  /** Inclusive geometric minimum (mm). */
  minClearanceMm: number;
  /**
   * Inclusive ordering maximum (mm): clearance where two track centers coincide at Z=0.
   * Mathematical ordering only — not a functional two-track operating limit.
   */
  maxOrderingClearanceMm: number;
  /**
   * Inclusive functional maximum (mm) for a two-track assembly: centers remain at least
   * trackDepth apart. Feasibility from available frame/track layout algebra — not a
   * supplier certificate. Operator save/apply uses this limit.
   */
  maxFunctionalClearanceMm: number;
  /**
   * @deprecated Prefer maxFunctionalClearanceMm for operator validation.
   * Retained as alias of maxFunctionalClearanceMm so callers that still read
   * maxClearanceMm reject coincident tracks.
   */
  maxClearanceMm: number;
};

export type SlidingTrackClearanceValidation =
  | { ok: true; valueMm: number; limits: SlidingTrackClearanceLimits; usedDefault: boolean }
  | { ok: false; errors: string[]; limits: SlidingTrackClearanceLimits };

/** Same safe-depth / track-depth algebra as getSlidingTrackLayout (mm domain). */
export function computeSlidingTrackClearanceLimits(frameDepthMm: number): SlidingTrackClearanceLimits {
  const depth = Number.isFinite(frameDepthMm) && frameDepthMm > 0 ? frameDepthMm : 40;
  const safeDepthMm = Math.max(depth, 40);
  const trackDepthMm = Math.min(15, safeDepthMm * 0.2);
  const defaultClearanceMm = Math.min(10, safeDepthMm * 0.15);
  /** Coincident centers at Z=0 — ordering boundary, not functional. */
  const maxOrderingClearanceMm = Math.max(0, (safeDepthMm - trackDepthMm) / 2);
  /**
   * Non-overlapping track envelopes: center separation >= trackDepth
   * ⇒ clearance <= (safeDepth - 2*trackDepth) / 2
   */
  const maxFunctionalClearanceMm = Math.max(0, (safeDepthMm - 2 * trackDepthMm) / 2);
  return {
    frameDepthMm: depth,
    safeDepthMm,
    trackDepthMm,
    defaultClearanceMm,
    minClearanceMm: 0,
    maxOrderingClearanceMm,
    maxFunctionalClearanceMm,
    maxClearanceMm: maxFunctionalClearanceMm,
  };
}

/**
 * Expected track center Z positions (mm) for a 2-track layout — contract algebra,
 * not a call into getSlidingTrackLayout. Mathematical verification only.
 */
export function expectedTrackCenterZsMm(
  frameDepthMm: number,
  clearanceMm: number,
  trackCount: number = 2,
): number[] {
  const limits = computeSlidingTrackClearanceLimits(frameDepthMm);
  const safe = limits.safeDepthMm;
  const trackDepth = limits.trackDepthMm;
  if (trackCount <= 1) return [0];
  const zStart = -safe / 2 + clearanceMm + trackDepth / 2;
  const zEnd = safe / 2 - clearanceMm - trackDepth / 2;
  const step = (zEnd - zStart) / (trackCount - 1);
  return Array.from({ length: trackCount }, (_, i) => zStart + step * i);
}

/** True when a clearance places both rails at the same Z (coincident / non-functional). */
export function isCoincidentTrackClearanceMm(frameDepthMm: number, clearanceMm: number): boolean {
  const limits = computeSlidingTrackClearanceLimits(frameDepthMm);
  if (!Number.isFinite(clearanceMm)) return false;
  return clearanceMm >= limits.maxOrderingClearanceMm - 1e-9;
}

export function validateSlidingTrackClearanceMm(
  value: unknown,
  frameDepthMm: number,
  options: { allowUnsetAsDefault?: boolean } = {},
): SlidingTrackClearanceValidation {
  const limits = computeSlidingTrackClearanceLimits(frameDepthMm);

  if (value === null || value === undefined || value === '') {
    if (options.allowUnsetAsDefault) {
      return { ok: true, valueMm: limits.defaultClearanceMm, limits, usedDefault: true };
    }
    return { ok: false, errors: ['sliding_track_clearance_required'], limits };
  }

  if (typeof value === 'boolean') {
    return { ok: false, errors: ['sliding_track_clearance_not_boolean'], limits };
  }

  const n =
    typeof value === 'number'
      ? value
      : typeof value === 'string'
        ? Number(value.trim())
        : Number.NaN;
  if (!Number.isFinite(n)) {
    return { ok: false, errors: ['sliding_track_clearance_not_finite'], limits };
  }
  if (n < limits.minClearanceMm) {
    return { ok: false, errors: ['sliding_track_clearance_negative_or_below_min'], limits };
  }
  // Reject coincident / ordering-only values — not a functional two-track assembly.
  if (n > limits.maxOrderingClearanceMm + 1e-9) {
    return {
      ok: false,
      errors: [
        `sliding_track_clearance_exceeds_geometric_max:${limits.maxOrderingClearanceMm}`,
      ],
      limits,
    };
  }
  if (n > limits.maxFunctionalClearanceMm + 1e-9) {
    return {
      ok: false,
      errors: [
        `sliding_track_clearance_exceeds_functional_max:${limits.maxFunctionalClearanceMm}`,
      ],
      limits,
    };
  }

  return { ok: true, valueMm: n, limits, usedDefault: false };
}

/** Human-readable validation message for Studio UI (EN; callers may translate). */
export function formatSlidingTrackClearanceError(
  result: Extract<SlidingTrackClearanceValidation, { ok: false }>,
): string {
  const functionalMax = result.limits.maxFunctionalClearanceMm;
  const orderingMax = result.limits.maxOrderingClearanceMm;
  const code = result.errors[0] ?? 'invalid';
  if (code.startsWith('sliding_track_clearance_exceeds_functional_max')) {
    return `Track clearance exceeds functional two-track maximum of ${functionalMax.toFixed(1)} mm (rail centers would be closer than track depth). Values up to the ordering limit ${orderingMax.toFixed(1)} mm coincide at Z=0 and are not a valid functional sliding assembly. Feasibility limit — not a manufacturer certificate.`;
  }
  if (code.startsWith('sliding_track_clearance_exceeds_geometric_max')) {
    return `Track clearance exceeds geometric ordering maximum of ${orderingMax.toFixed(1)} mm for this frame depth (feasibility limit — not a manufacturer certificate).`;
  }
  if (code === 'sliding_track_clearance_negative_or_below_min') {
    return 'Track clearance cannot be negative.';
  }
  if (code === 'sliding_track_clearance_not_finite' || code === 'sliding_track_clearance_not_boolean') {
    return 'Enter a finite numeric track clearance in millimetres.';
  }
  if (code === 'sliding_track_clearance_required') {
    return 'Track clearance is required, or reset to the system default.';
  }
  return 'Invalid sliding track clearance.';
}
