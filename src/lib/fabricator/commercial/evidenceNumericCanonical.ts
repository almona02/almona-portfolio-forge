/**
 * P1 evidence numeric canonicalization — not a manufacturing tolerance.
 *
 * Both JS and SQL must emit the same 3-decimal half-away-from-zero keys.
 * Final ledger comparison is exact string equality after canonicalize.
 */

export const EVIDENCE_LENGTH_SCALE = 3 as const;

/**
 * Round half away from zero to `scale` decimal places, then format fixed-width.
 * Examples: 1503.0005 → "1503.001"; 1503.0004 → "1503.000".
 */
export function canonicalizeEvidenceLengthMm(lengthMm: number, scale: number = EVIDENCE_LENGTH_SCALE): string {
  if (!Number.isFinite(lengthMm)) {
    throw new Error('evidence length must be finite');
  }
  const factor = 10 ** scale;
  const scaled = lengthMm * factor;
  const rounded =
    scaled >= 0 ? Math.floor(scaled + 0.5) : Math.ceil(scaled - 0.5);
  const value = rounded / factor;
  return value.toFixed(scale);
}

export function canonicalizeEvidenceAngleDeg(angleDeg: number): string {
  if (!Number.isFinite(angleDeg)) {
    throw new Error('evidence angle must be finite');
  }
  // Angles stay exact decimal tokens without forcing 3dp (multiset uses String(angle)).
  // Prefer integer-looking values without trailing noise.
  if (Number.isInteger(angleDeg)) return String(angleDeg);
  return String(angleDeg);
}

/** Multiset cut key aligned with SQL FM999999990.000 length + string angle. */
export function evidenceCutKey(cut: {
  cutId: string;
  profileId: string;
  length: number;
  angle: number;
}): string {
  return [
    cut.cutId,
    cut.profileId,
    canonicalizeEvidenceLengthMm(cut.length),
    canonicalizeEvidenceAngleDeg(cut.angle),
  ].join(':');
}
