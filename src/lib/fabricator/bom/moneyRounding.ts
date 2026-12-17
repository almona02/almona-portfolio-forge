/**
 * FP-029 W1-B — Explicit money rounding for quotes and cost totals.
 *
 * Policy: half-away-from-zero to minor units (2 decimal places for EGP/USD/EUR).
 * Line items are rounded first; tax is computed on the rounded subtotal;
 * total = rounded(subtotal) + rounded(tax).
 */

export const DEFAULT_QUOTE_CURRENCY = 'EGP';
export const MONEY_MINOR_UNITS = 2;

/**
 * Round half away from zero to `decimals` places.
 * Uses decimal-string inspection so binary float artifacts (e.g. 1.005) do not
 * collapse the half-up decision.
 */
export function roundMoney(
  value: number,
  decimals: number = MONEY_MINOR_UNITS,
): number {
  if (!Number.isFinite(value)) {
    throw new Error('roundMoney requires a finite number');
  }
  if (!Number.isInteger(decimals) || decimals < 0) {
    throw new Error('roundMoney decimals must be a non-negative integer');
  }

  const negative = value < 0;
  const abs = Math.abs(value);
  const factor = 10 ** decimals;
  // Expand to decimals+1 places without IEEE half-edge surprises.
  const expanded = abs.toFixed(decimals + 1);
  const [intPart, fracPart = ''] = expanded.split('.');
  const keep = fracPart.slice(0, decimals).padEnd(decimals, '0');
  const nextDigit = Number(fracPart[decimals] ?? '0');
  let asInt = Number(intPart) * factor + Number(keep);
  if (nextDigit >= 5) {
    asInt += 1;
  }
  const rounded = asInt / factor;
  const result = Number(rounded.toFixed(decimals));
  return negative ? -result : result;
}

export type RoundedMoneyBreakdown = {
  currency: string;
  subtotal: number;
  tax: number;
  total: number;
  rounding: {
    policy: 'half-away-from-zero';
    decimals: number;
  };
};

export function roundQuoteMoney(input: {
  subtotal: number;
  taxRate: number;
  currency?: string;
}): RoundedMoneyBreakdown {
  const currency = input.currency || DEFAULT_QUOTE_CURRENCY;
  const subtotal = roundMoney(input.subtotal);
  const tax = roundMoney(subtotal * input.taxRate);
  const total = roundMoney(subtotal + tax);
  return {
    currency,
    subtotal,
    tax,
    total,
    rounding: { policy: 'half-away-from-zero', decimals: MONEY_MINOR_UNITS },
  };
}
