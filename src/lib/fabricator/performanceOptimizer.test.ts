import { afterEach, describe, expect, it, vi } from 'vitest';
import { PerformanceOptimizer } from './performanceOptimizer';
import { CACHE_CONFIG } from './performanceConstants';

describe('PerformanceOptimizer (FP-029 W3-C)', () => {
  afterEach(() => {
    PerformanceOptimizer.cacheClear();
    PerformanceOptimizer.setIdentityScope('global');
    PerformanceOptimizer.disposeWorkers();
  });

  it('cacheSet enforces the 50-entry limit on write (evict oldest)', () => {
    for (let i = 0; i < CACHE_CONFIG.MAX_SIZE + 10; i += 1) {
      PerformanceOptimizer.cacheSet(`k-${i}`, { i });
    }
    expect(PerformanceOptimizer.getCacheStats().size).toBe(CACHE_CONFIG.MAX_SIZE);
    expect(PerformanceOptimizer.cacheGet('k-0')).toBeNull();
    expect(PerformanceOptimizer.cacheGet(`k-${CACHE_CONFIG.MAX_SIZE + 9}`)).toEqual({
      i: CACHE_CONFIG.MAX_SIZE + 9,
    });
  });

  it('scoped keys clear on identity change', () => {
    PerformanceOptimizer.setIdentityScope('pose-A');
    const key = PerformanceOptimizer.scopedKey(['bom', 1]);
    PerformanceOptimizer.cacheSet(key, { ok: true });
    expect(PerformanceOptimizer.cacheGet(key)).toEqual({ ok: true });

    PerformanceOptimizer.setIdentityScope('pose-B');
    expect(PerformanceOptimizer.cacheGet(key)).toBeNull();
    expect(PerformanceOptimizer.getCacheStats().size).toBe(0);
  });

  it('debounce settles the latest caller and cancels superseded ones', async () => {
    const fn = vi.fn(async (n: number) => n * 2);
    const debounced = PerformanceOptimizer.debounce(fn, 30);
    const p1 = debounced(1);
    const p2 = debounced(2);
    const p3 = debounced(3);
    const [r1, r2, r3] = await Promise.all([p1, p2, p3]);
    expect(r1).toEqual({ status: 'cancelled', reason: 'superseded' });
    expect(r2).toEqual({ status: 'cancelled', reason: 'superseded' });
    expect(r3).toEqual({ status: 'settled', value: 6 });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith(3);
  });
});
