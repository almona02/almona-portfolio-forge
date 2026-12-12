/**
 * FabricatorQuoteService - Quote generation for pose-centric workflow
 *
 * Bridges CompleteBOM + OptimizationResult → WorkflowQuote.
 * Uses QuotingEngine when optimization exists; falls back to BOM cost when not.
 *
 * FP-029 W1-B: persist source BOM/optimization hashes, currency, dated price
 * inputs, and explicit money rounding on every quote.
 *
 * @since Phase 1.3: Core Pipeline
 */

import type { CompleteBOM } from '@/lib/fabricator/PresetAwareBOMGenerator';
import { QuotingEngine, type Quote } from '@/modules/commercial/QuotingEngine';
import type { OptimizationResult, WindowUnit } from '@/types/fabricator';
import type { WorkflowQuote } from '@/store/workflowStore';
import { roundMoney, roundQuoteMoney } from '@/lib/fabricator/bom/moneyRounding';
import { sha256HexSync } from '@/lib/fabricator/bom/preserveCutLedger';

const DEFAULT_TAX_RATE = 14; // Egyptian VAT
const DEFAULT_MARKUP = 35; // %

export interface FabricatorQuoteOptions {
  markupPercent?: number;
  taxRate?: number;
  currency?: string;
  /** Dated price snapshot (ISO). Defaults to now when omitted. */
  priceAsOf?: string;
  priceRevision?: number | null;
}

function optimizationSourceHash(optimization: OptimizationResult | null): string | null {
  if (!optimization) return null;
  return sha256HexSync(
    JSON.stringify({
      revision: optimization.revision ?? null,
      manufacturingSettings: optimization.manufacturingSettings ?? null,
      wastePercentage: optimization.wastePercentage,
      nestingEfficiency: optimization.nestingEfficiency,
      cuttingPlan: (optimization.cuttingPlan ?? []).map((bar) => ({
        profileId: bar.profile?.id ?? null,
        stockLength: bar.stockLength,
        cuts: (bar.cuts ?? []).map((c) => ({
          componentId: c.componentId,
          cutId: c.cutId ?? null,
          length: c.length,
          angle: c.angle,
        })),
      })),
    }),
  );
}

/**
 * Generate WorkflowQuote from BOM + OptimizationResult (or BOM alone)
 */
export function generateFabricatorQuote(
  project: WindowUnit,
  optimization: OptimizationResult | null,
  bom: CompleteBOM | null,
  options: FabricatorQuoteOptions = {}
): WorkflowQuote {
  const {
    markupPercent = DEFAULT_MARKUP,
    taxRate = DEFAULT_TAX_RATE,
    currency = bom?.cost?.currency || 'EGP',
    priceAsOf = new Date().toISOString(),
    priceRevision = bom?.cost?.priceRevision ?? null,
  } = options;

  const sourceBomHash = bom?.metadata?.checksum ?? null;
  const sourceOptimizationHash = optimizationSourceHash(optimization);
  const catalogueVersion = bom?.qualification?.catalogueVersion ?? null;
  const ruleVersion = bom?.qualification?.ruleVersion ?? null;

  const attachProvenance = (quote: WorkflowQuote): WorkflowQuote => ({
    ...quote,
    currency,
    sourceBomHash: sourceBomHash ?? undefined,
    sourceOptimizationHash: sourceOptimizationHash ?? undefined,
    catalogueVersion: catalogueVersion ?? undefined,
    ruleVersion: ruleVersion ?? undefined,
    priceRevision: priceRevision ?? undefined,
    priceAsOf,
    moneyRounding: { policy: 'half-away-from-zero', decimals: 2 },
  });

  if (optimization && project) {
    const engine = new QuotingEngine({
      materialMarkup: markupPercent,
      laborMarkup: markupPercent,
      hardwareMarkup: markupPercent,
      glazingMarkup: markupPercent,
      defaultTaxRate: taxRate,
    });
    const quote: Quote = engine.generateQuote(project, optimization);
    const rounded = roundQuoteMoney({
      subtotal: quote.subtotal,
      taxRate: taxRate / 100,
      currency,
    });
    return attachProvenance({
      subtotal: rounded.subtotal,
      tax: rounded.tax,
      total: rounded.total,
      currency,
      markupPercentage: markupPercent,
      lineItems: quote.lineItems.map((item) => ({
        description: item.description,
        quantity: item.quantity,
        unitPrice: roundMoney(item.unitPrice),
        total: roundMoney(item.totalPrice),
      })),
    });
  }

  // Fallback: use BOM cost when no optimization
  if (bom?.cost) {
    const applyMarkup = (cost: number) => roundMoney(cost * (1 + markupPercent / 100));
    const lineItems = [
      { description: 'Profiles & Materials', quantity: 1, unitPrice: applyMarkup(bom.cost.materialCost), total: applyMarkup(bom.cost.materialCost) },
      { description: 'Hardware', quantity: 1, unitPrice: applyMarkup(bom.cost.hardwareCost), total: applyMarkup(bom.cost.hardwareCost) },
      { description: 'Glazing', quantity: 1, unitPrice: applyMarkup(bom.cost.glazingCost), total: applyMarkup(bom.cost.glazingCost) },
      { description: 'Labor', quantity: 1, unitPrice: applyMarkup(bom.cost.laborCost), total: applyMarkup(bom.cost.laborCost) },
      { description: 'Accessories', quantity: 1, unitPrice: applyMarkup(bom.cost.accessoriesCost ?? 0), total: applyMarkup(bom.cost.accessoriesCost ?? 0) },
    ].filter((i) => i.total > 0);
    const rawSubtotal = lineItems.reduce((s, i) => s + i.total, 0);
    const rounded = roundQuoteMoney({
      subtotal: rawSubtotal,
      taxRate: taxRate / 100,
      currency,
    });

    return attachProvenance({
      subtotal: rounded.subtotal,
      tax: rounded.tax,
      total: rounded.total,
      currency,
      markupPercentage: markupPercent,
      lineItems,
    });
  }

  return attachProvenance({
    subtotal: 0,
    tax: 0,
    total: 0,
    currency,
  });
}
