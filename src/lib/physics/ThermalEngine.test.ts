import { describe, expect, it } from 'vitest';
import { ThermalEngine } from './ThermalEngine';

describe('ThermalEngine (FP-029 W1-D)', () => {
  it('rejects non-finite or non-positive dimensions', () => {
    expect(ThermalEngine.estimateFromDimensions(NaN, 1200, 50).ok).toBe(false);
    expect(ThermalEngine.estimateFromDimensions(1200, 0, 50).ok).toBe(false);
    expect(ThermalEngine.estimateFromDimensions(-100, 1200, 50).ok).toBe(false);
    expect(ThermalEngine.estimateFromDimensions(1200, 1200, -1).ok).toBe(false);
  });

  it('rejects negative-perimeter geometry when frame face consumes the opening', () => {
    // 100×100 mm with 60 mm face → 2f=120 >= min(w,h)=100
    const result = ThermalEngine.estimateFromDimensions(100, 100, 60);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toMatch(/negative glass perimeter/i);
    }
  });

  it('derives positive Ag/Af/Lg for valid dimensions', () => {
    const result = ThermalEngine.estimateFromDimensions(1200, 1400, 50);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.Ag).toBeGreaterThan(0);
      expect(result.value.Af).toBeGreaterThan(0);
      expect(result.value.Lg).toBeGreaterThan(0);
    }
  });

  it('calculateUw rejects negative inputs instead of returning 0', () => {
    expect(() =>
      ThermalEngine.calculateUw({
        Ag: -1,
        Af: 0.5,
        Ug: 1.1,
        Uf: 2.4,
        Lg: 4,
        Psi: 0.04,
      }),
    ).toThrow(/Ag/);
  });

  it('calculateUw returns a finite Uw for a golden valid case', () => {
    const uw = ThermalEngine.calculateUw({
      Ag: 1.2,
      Af: 0.4,
      Ug: 1.1,
      Uf: 2.4,
      Lg: 4.5,
      Psi: 0.04,
    });
    expect(uw).toBeGreaterThan(0);
    expect(Number.isFinite(uw)).toBe(true);
  });
});
