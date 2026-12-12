/**
 * CostCalculator - Accurate Cost Estimation
 *
 * Calculates accurate costs with:
 * - Material costs (profiles, hardware, glazing)
 * - Labor costs (assembly time)
 * - Egyptian market pricing
 * - Explicit money rounding + price provenance (FP-029 W1-B)
 *
 * @since Phase 2: Preset-Aware BOM System (Week 13)
 * @enhanced Pricing Tuning Studio - Gold Tier Enhancement
 */

import type { FabricationData, WindowUnit } from '@/types/fabricator';
import type { AccessoryItem } from './AccessoriesBOMCalculator';
import type { BomPriceContext } from './bomCacheIdentity';
import type { SystemPricingContext } from './EgyptianPricingEngine';
import { EgyptianPricingEngine } from './EgyptianPricingEngine';
import { ASSEMBLY_TIME_CONFIG } from './assemblyTimeConstants';
import { DEFAULT_QUOTE_CURRENCY, roundMoney } from './moneyRounding';

export type AccurateCostResult = {
  materialCost: number;
  laborCost: number;
  hardwareCost: number;
  glazingCost: number;
  accessoriesCost: number;
  totalCost: number;
  currency: string;
  priceRevision: number | null;
  priceAsOf: string | null;
};

/**
 * CostCalculator - Cost calculation engine
 *
 * Note: System_pricing integration is achieved via EgyptianPricingEngine,
 * which supports SystemPricingContext. FabricationData profiles have virtual IDs,
 * not database UUIDs, so direct SystemPricingService.getSystemPricing() requires
 * database Profile records (not available in this context).
 */
export class CostCalculator {
  private pricingEngine: EgyptianPricingEngine;

  constructor() {
    this.pricingEngine = new EgyptianPricingEngine();
  }

  /**
   * Calculate accurate cost from BOM components.
   * All money fields are rounded half-away-from-zero to 2 dp.
   */
  calculateAccurateCost(
    profiles: FabricationData['profiles'],
    hardware: FabricationData['hardware'],
    glazing: FabricationData['glazing'],
    accessories: AccessoryItem[],
    windowUnit: WindowUnit,
    priceContext: BomPriceContext = {},
  ): AccurateCostResult {
    const systemPricingContext: SystemPricingContext | undefined = undefined;
    void windowUnit.systemPackId;
    void systemPricingContext;

    const materialCost = roundMoney(
      profiles.reduce((sum, p) => sum + p.cost, 0),
    );

    const hardwareCost = roundMoney(
      this.pricingEngine.calculateHardwareCost(
        hardware,
        windowUnit.positionMeta?.buildingBlock,
        systemPricingContext,
      ),
    );

    const glazingCost = roundMoney(
      this.pricingEngine.calculateGlazingCost(
        glazing,
        windowUnit.positionMeta?.buildingBlock,
        systemPricingContext,
      ),
    );

    const accessoriesCost = roundMoney(
      accessories.reduce((sum, a) => sum + a.totalCost, 0),
    );

    const totalAssemblyTime = this.estimateTotalAssemblyTime(profiles, hardware, glazing);
    const laborCost = roundMoney(
      this.pricingEngine.calculateLaborCost(
        totalAssemblyTime,
        windowUnit.positionMeta?.buildingBlock,
      ),
    );

    const totalCost = roundMoney(
      materialCost + hardwareCost + glazingCost + accessoriesCost + laborCost,
    );

    return {
      materialCost,
      laborCost,
      hardwareCost,
      glazingCost,
      accessoriesCost,
      totalCost,
      currency: priceContext.currency || DEFAULT_QUOTE_CURRENCY,
      priceRevision:
        typeof priceContext.priceRevision === 'number' && priceContext.priceRevision >= 1
          ? priceContext.priceRevision
          : null,
      priceAsOf: priceContext.priceAsOf ?? null,
    };
  }

  private estimateTotalAssemblyTime(
    profiles: FabricationData['profiles'],
    hardware: FabricationData['hardware'],
    glazing: FabricationData['glazing'],
  ): number {
    let time = ASSEMBLY_TIME_CONFIG.BASE_TIME_MINUTES;
    time += profiles.reduce((sum, p) => sum + p.quantity, 0) * ASSEMBLY_TIME_CONFIG.TIME_PER_PROFILE_MINUTES;
    time += hardware.reduce((sum, h) => sum + h.quantity, 0) * ASSEMBLY_TIME_CONFIG.TIME_PER_HARDWARE_MINUTES;
    time += glazing.length * ASSEMBLY_TIME_CONFIG.TIME_PER_GLAZING_PANE_MINUTES;
    return time;
  }
}
