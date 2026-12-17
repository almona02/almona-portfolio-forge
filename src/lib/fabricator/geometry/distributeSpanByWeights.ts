/**
 * distributeSpanByWeights — pure relative-weight span distribution.
 *
 * Overflow-safe max-normalization (equals sum-normalization when Σw is finite):
 *   M = max(w_i), u_i = w_i / M, U = Σ u_i, size_i = span * u_i / U
 *
 * Endpoint rule: assign-last.
 *   origins[0] = 0
 *   for i in 0..count-2: sizes[i] from formula; origins[i+1] = origins[i] + sizes[i]
 *   origins[count] = span
 *   sizes[count-1] = span - origins[count-1]
 *
 * This is not manufacturing quantization and does not rewrite interior sizes
 * after ad-hoc rounding. The last segment absorbs IEEE-754 residual so the
 * final boundary equals the caller span (e.g. 999.99 / 3 equal weights).
 */

export type DistributeSpanByWeightsErrorCode =
  | 'INVALID_SPAN'
  | 'INVALID_COUNT'
  | 'WEIGHTS_LENGTH_MISMATCH'
  | 'INVALID_WEIGHT'
  | 'EMPTY_WEIGHTS'
  | 'COLLAPSE';

export class DistributeSpanByWeightsError extends Error {
  readonly code: DistributeSpanByWeightsErrorCode;

  constructor(code: DistributeSpanByWeightsErrorCode, message: string) {
    super(message);
    this.name = 'DistributeSpanByWeightsError';
    this.code = code;
  }
}

export interface DistributedSpan {
  /** Boundary positions of length count+1; origins[0]=0, origins[count]=span. */
  origins: number[];
  /** Segment sizes of length count; last size is assign-last. */
  sizes: number[];
}

/**
 * Distribute `span` into `count` segments using optional relative weights.
 *
 * @param span Positive finite length in the caller's unit (e.g. mm).
 * @param count Positive safe-integer segment count.
 * @param weights Optional relative weights; omitted → equal ones. Must match count when provided.
 */
export function distributeSpanByWeights(
  span: number,
  count: number,
  weights?: number[]
): DistributedSpan {
  if (!Number.isFinite(span) || span <= 0) {
    throw new DistributeSpanByWeightsError(
      'INVALID_SPAN',
      `span must be a positive finite number (received ${String(span)})`
    );
  }

  if (!Number.isSafeInteger(count) || count <= 0) {
    throw new DistributeSpanByWeightsError(
      'INVALID_COUNT',
      `count must be a positive safe integer (received ${String(count)})`
    );
  }

  let resolved: number[];
  if (weights === undefined) {
    resolved = Array.from({ length: count }, () => 1);
  } else if (weights.length === 0) {
    throw new DistributeSpanByWeightsError(
      'EMPTY_WEIGHTS',
      'weights must not be an empty array when provided'
    );
  } else if (weights.length !== count) {
    throw new DistributeSpanByWeightsError(
      'WEIGHTS_LENGTH_MISMATCH',
      `weights length ${weights.length} does not match count ${count}`
    );
  } else {
    resolved = weights;
  }

  for (let i = 0; i < resolved.length; i++) {
    const w = resolved[i]!;
    if (!Number.isFinite(w) || w <= 0) {
      throw new DistributeSpanByWeightsError(
        'INVALID_WEIGHT',
        `weight at index ${i} must be a positive finite number (received ${String(w)})`
      );
    }
  }

  const maxWeight = Math.max(...resolved);
  const normalized = resolved.map((w) => w / maxWeight);
  if (normalized.some((u) => u === 0 || !Number.isFinite(u))) {
    throw new DistributeSpanByWeightsError(
      'COLLAPSE',
      'normalized weight share underflowed to 0 (extreme ratio)'
    );
  }

  const sumNormalized = normalized.reduce((acc, u) => acc + u, 0);
  if (!Number.isFinite(sumNormalized) || sumNormalized <= 0) {
    throw new DistributeSpanByWeightsError(
      'COLLAPSE',
      'normalized weight sum is not positive and finite'
    );
  }

  const origins: number[] = Array.from({ length: count + 1 }, () => 0);
  const sizes: number[] = Array.from({ length: count }, () => 0);
  origins[0] = 0;

  for (let i = 0; i < count - 1; i++) {
    const size = (span * normalized[i]!) / sumNormalized;
    if (!Number.isFinite(size) || size <= 0) {
      throw new DistributeSpanByWeightsError(
        'COLLAPSE',
        `computed size at index ${i} is not positive and finite`
      );
    }
    sizes[i] = size;
    origins[i + 1] = origins[i]! + size;
  }

  // Assign-last: pin final boundary to caller span; last size absorbs residual.
  origins[count] = span;
  const lastSize = span - origins[count - 1]!;
  if (!Number.isFinite(lastSize) || lastSize <= 0) {
    throw new DistributeSpanByWeightsError(
      'COLLAPSE',
      'assign-last size is not positive and finite'
    );
  }
  sizes[count - 1] = lastSize;

  for (let i = 0; i < count; i++) {
    if (!(origins[i + 1]! > origins[i]!)) {
      throw new DistributeSpanByWeightsError(
        'COLLAPSE',
        `boundaries are not strictly increasing at index ${i}`
      );
    }
  }

  return { origins, sizes };
}
