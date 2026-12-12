import { describe, expect, it } from 'vitest';
import { roundMoney, roundQuoteMoney } from './moneyRounding';

describe('moneyRounding (FP-029 W1-B)', () => {
  it('rounds half away from zero to 2 dp', () => {
    expect(roundMoney(1.005)).toBe(1.01);
    expect(roundMoney(1.004)).toBe(1.0);
    expect(roundMoney(-1.005)).toBe(-1.01);
  });

  it('builds tax and total from rounded subtotal', () => {
    const result = roundQuoteMoney({ subtotal: 100.005, taxRate: 0.14, currency: 'EGP' });
    expect(result.subtotal).toBe(100.01);
    expect(result.tax).toBe(14.0);
    expect(result.total).toBe(114.01);
    expect(result.rounding.policy).toBe('half-away-from-zero');
  });
});
