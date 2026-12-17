/**
 * Hand-calculated expectations for distributeSpanByWeights (G1).
 * Oracles are fixture-declared — not helper self-consistency alone.
 */
import { describe, expect, it } from 'vitest';
import {
  distributeSpanByWeights,
  DistributeSpanByWeightsError,
} from './distributeSpanByWeights';

describe('distributeSpanByWeights', () => {
  it('uniform [1,1] on 1200 → sizes 600,600 origins 0,600,1200', () => {
    // 1200 * 1/2 = 600
    const r = distributeSpanByWeights(1200, 2, [1, 1]);
    expect(r.sizes).toEqual([600, 600]);
    expect(r.origins).toEqual([0, 600, 1200]);
  });

  it('unequal [1,2] on 1200 → sizes 400,800 origins 0,400,1200', () => {
    // M=2, u=[0.5,1], U=1.5 → 1200*0.5/1.5=400, assign-last=800
    const r = distributeSpanByWeights(1200, 2, [1, 2]);
    expect(r.sizes[0]).toBe(400);
    expect(r.sizes[1]).toBe(800);
    expect(r.origins).toEqual([0, 400, 1200]);
  });

  it('scale invariance: [1,2] and [10,20] same sizes on 1200', () => {
    const a = distributeSpanByWeights(1200, 2, [1, 2]);
    const b = distributeSpanByWeights(1200, 2, [10, 20]);
    expect(a.sizes).toEqual(b.sizes);
    expect(a.origins).toEqual(b.origins);
  });

  it('resize: same weights on 1500 scale proportionally', () => {
    // [1,2] on 1500 → 500,1000
    const r = distributeSpanByWeights(1500, 2, [1, 2]);
    expect(r.sizes[0]).toBe(500);
    expect(r.sizes[1]).toBe(1000);
    expect(r.origins).toEqual([0, 500, 1500]);
  });

  it('omitted weights → equal divisions', () => {
    const r = distributeSpanByWeights(900, 3);
    expect(r.sizes).toEqual([300, 300, 300]);
    expect(r.origins).toEqual([0, 300, 600, 900]);
  });

  it('assign-last pins decimal span 999.99 / 3 equal weights', () => {
    const span = 999.99;
    const r = distributeSpanByWeights(span, 3, [1, 1, 1]);
    expect(r.origins[0]).toBe(0);
    expect(r.origins[3]).toBe(span);
    expect(r.sizes[0]! + r.sizes[1]! + r.sizes[2]!).toBe(span);
    expect(r.sizes[2]).toBe(span - r.origins[2]!);
    expect(r.origins[1]).toBeGreaterThan(0);
    expect(r.origins[2]).toBeGreaterThan(r.origins[1]!);
  });

  it('rejects malformed weights and invalid span/count', () => {
    expect(() => distributeSpanByWeights(1200, 2, [1])).toThrow(DistributeSpanByWeightsError);
    expect(() => distributeSpanByWeights(1200, 2, [1, 0])).toThrow(/weight/i);
    expect(() => distributeSpanByWeights(1200, 2, [1, -1])).toThrow(/weight/i);
    expect(() => distributeSpanByWeights(1200, 2, [1, NaN])).toThrow(/weight/i);
    expect(() => distributeSpanByWeights(1200, 2, [])).toThrow(/empty/i);
    expect(() => distributeSpanByWeights(0, 2)).toThrow(/span/i);
    expect(() => distributeSpanByWeights(1200, 0)).toThrow(/count/i);
    expect(() => distributeSpanByWeights(1200, 1.5)).toThrow(/count/i);
    expect(() => distributeSpanByWeights(1200, Number.MAX_SAFE_INTEGER + 1)).toThrow(
      /count/i
    );
  });

  it('rejects extreme ratio that collapses a share', () => {
    // Tiny weight relative to max may underflow u_i to 0 in IEEE-754
    expect(() =>
      distributeSpanByWeights(1000, 2, [Number.MIN_VALUE, 1e308])
    ).toThrow(DistributeSpanByWeightsError);
  });

  it('determinism: identical inputs → identical outputs', () => {
    const a = distributeSpanByWeights(999.99, 3, [2, 3, 5]);
    const b = distributeSpanByWeights(999.99, 3, [2, 3, 5]);
    expect(a).toEqual(b);
  });
});
