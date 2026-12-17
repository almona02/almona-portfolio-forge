/**
 * Adaptive Solver
 * Orchestrates algorithm selection based on job complexity and time constraints.
 *
 * FP-016 Option B (AICS-001 Tier 3):
 * Manufacturing truth path uses only deterministic algorithms: greedy | linear.
 * Genetic optimization is advisory/search-only and is never selected for Tier-3 execution.
 */

import {
  expandPhysicalCutsForPoseQuantity,
  poseQuantityOf,
} from '@/lib/fabricator/optimization/physicalCutContract';
import { validateOptimizationReconciliation } from '@/lib/fabricator/validation/WorkflowValidator';
import {
  assertTier3ManufacturingAlgorithm,
  type Tier3ManufacturingAlgorithm,
} from '@/lib/fabricator/manufacturingAuthority';
import {
    AdaptiveSolverConfig,
    Cut,
    CuttingPlan,
    OptimizationResult,
    Profile,
    WindowComponent
} from '@/types/fabricator';
import { GreedyHeuristic } from './greedyHeuristic';
import { LinearProgrammingOptimizer } from './linearProgramming';

/** Tier-3 manufacturing algorithms only (deterministic). Genetic is excluded (FP-016 Option B). */
export type Tier3CuttingAlgorithm = Tier3ManufacturingAlgorithm;

/** Approved-stock binding or owned-inventory violation — fail closed, never retried. */
export class StockBindingError extends Error {
  readonly code = 'STOCK_BINDING_VIOLATION' as const;
  constructor(message: string) {
    super(message);
    this.name = 'StockBindingError';
  }
}

export interface JobComplexity {
  totalCuts: number;
  uniqueProfiles: number;
  averageCutLength: number;
  maxCutLength: number;
  stockLengthConstraints: number[];
  complexityScore: number; // 0-100 scale
}

export interface CuttingJob {
  components: WindowComponent[];
  profiles: Profile[];
  defaultStockLength?: number;
  systemPackId?: string; // Optional system pack ID for calibration lookup
  /**
   * How many identical windows this pose produces. The solver packs the design
   * ledger × this quantity (multiset copies of `componentId:index`), matching
   * server `derive_required_cuts_from_position`. Defaults to 1.
   */
  poseQuantity?: number;
  /**
   * Approved, revision-bound stock per profile (Batch 2). When present it is
   * authoritative: every profile in the job must have a binding (no silent
   * default), and a finite `availableBars` makes the solver fail closed when the
   * plan needs more bars than the owned inventory has.
   */
  stockByProfile?: Record<string, { stockLengthMm: number; availableBars?: number }>;
  /**
   * Pose revision identity (number) from the approved workflow/project.
   * Stamped onto OptimizationResult for F04 export gate binding.
   */
  poseRevision?: number;
  /**
   * Approved manufacturing-settings snapshot from the authority layer.
   * Never invent platform defaults — omit when no authority is approved.
   */
  manufacturingSettings?: { sawKerfMm: number; trimCutMm: number };
}

export class AdaptiveSolver {
  protected config: AdaptiveSolverConfig;

  constructor(config: AdaptiveSolverConfig) {
    this.config = config;
  }

  /**
   * Solve cutting optimization problem with adaptive algorithm selection
   */
  async solve(job: CuttingJob, profiles: Profile[]): Promise<OptimizationResult> {
    const startTime = performance.now();

    // INPUT VALIDATION
    if (!job.components || job.components.length === 0) {
      throw new Error('Invalid job: No components provided');
    }
    if (!profiles || profiles.length === 0) {
      throw new Error('Invalid job: No profiles provided');
    }

    try {
      // Analyze job complexity
      const complexity = this.analyzeComplexity(job, profiles);

      // Select algorithm based on complexity and config
      let algorithm = this.selectAlgorithm(complexity);
      
      // SAFEGUARD: For extremely large datasets, force greedy to avoid memory issues/timeouts
      if (complexity.totalCuts > 2000) {
        console.warn(`Massive dataset detected (${complexity.totalCuts} cuts). Forcing greedy algorithm for performance.`);
        algorithm = 'greedy';
      }

      // Execute optimization
      const cuttingPlan = await this.executeOptimization(
        job,
        profiles,
        algorithm,
        complexity
      );

      // Calculate optimization metrics
      const result = this.calculateOptimizationResult(
        cuttingPlan,
        profiles,
        performance.now() - startTime,
        job
      );

      this.assertPhysicalResult(result, job, profiles);
      this.assertStockAccounting(result, job);
      return result;
    } catch (error) {
      // Stock binding / inventory errors are not algorithm failures — never retry around them.
      if (error instanceof StockBindingError) throw error;
      // Fallback to greedy if primary algorithm fails
      console.warn('Primary algorithm failed, falling back to greedy:', error);
      const fallback = await this.fallbackToGreedy(job, profiles, performance.now() - startTime);
      this.assertPhysicalResult(fallback, job, profiles);
      this.assertStockAccounting(fallback, job);
      return fallback;
    }
  }

  /**
   * Bars consumed per profile must fit the finite owned inventory supplied with the
   * job (Batch 2). Metres-only acknowledgements leave `availableBars` undefined and
   * are not checked here — that readiness is judged before solving.
   */
  private assertStockAccounting(result: OptimizationResult, job: CuttingJob): void {
    if (!job.stockByProfile) return;
    const bars = new Map<string, number>();
    for (const plan of result.cuttingPlan) {
      const binding = job.stockByProfile[plan.profile.id];
      if (!binding) throw new StockBindingError(`No approved stock binding for profile ${plan.profile.id}.`);
      if (plan.stockLength !== binding.stockLengthMm) {
        throw new StockBindingError(`Plan for ${plan.profile.id} uses ${plan.stockLength} mm stock but the approved binding is ${binding.stockLengthMm} mm.`);
      }
      bars.set(plan.profile.id, (bars.get(plan.profile.id) ?? 0) + 1);
    }
    for (const [profileId, used] of bars) {
      const available = job.stockByProfile[profileId]?.availableBars;
      if (available !== undefined && used > available) {
        throw new StockBindingError(
          `Insufficient stock for ${profileId}: plan needs ${used} × ${job.stockByProfile[profileId].stockLengthMm} mm bars, ${available} available.`,
        );
      }
    }
  }

  private assertPhysicalResult(result: OptimizationResult, job: CuttingJob, profiles: Profile[]): void {
    // Reconcile against the same profile data used to generate calibrated cuts.
    const components = job.components.map(component => ({
      ...component,
      profile: profiles.find(profile => profile.id === component.profile.id) || component.profile,
    }));
    const validation = validateOptimizationReconciliation(result, {
      components,
      systemPackId: job.systemPackId,
      quantity: poseQuantityOf({ quantity: job.poseQuantity ?? 1 }),
    } as import('@/types/fabricator').WindowUnit);
    if (!validation.valid) throw new Error(validation.errors[0]?.message || 'Invalid physical cutting result.');
  }

  /**
   * Analyze job complexity to determine optimal algorithm
   */
  protected analyzeComplexity(job: CuttingJob, profiles: Profile[]): JobComplexity {
    // Collect all cuts from all components
    const allCuts: Cut[] = [];
    const profileMap = new Map<string, Profile>();
    const stockLengths = new Set<number>();

    const poseQuantity = poseQuantityOf({ quantity: job.poseQuantity ?? 1 });
    for (const component of job.components) {
      const profile = profiles.find(p => p.id === component.profile.id);
      if (!profile) continue;

      profileMap.set(profile.id, profile);

      // Get stock length for this profile
      const stockLength = this.getStockLength(profile, job);
      stockLengths.add(stockLength);

      // Create cuts from component cutting lengths × pose quantity
      for (let copy = 0; copy < poseQuantity; copy += 1) {
        component.cuttingLengths.forEach((length, index) => {
          const angle = component.angles[index] || 90;
          const allowance = profile.cuttingAllowance || 0;
          const rawLength = length + allowance;

          allCuts.push({
            length: rawLength,
            angle,
            componentId: component.id,
            componentType: component.type,
            waste: allowance,
          });
        });
      }
    }

    const totalCuts = allCuts.length;
    const uniqueProfiles = profileMap.size;
    const cutLengths = allCuts.map(c => c.length);
    const averageCutLength = cutLengths.reduce((sum, len) => sum + len, 0) / totalCuts || 0;
    const maxCutLength = Math.max(...cutLengths, 0);

    // Calculate complexity score (0-100)
    // Factors: number of cuts, profile diversity, cut length variance
    const cutCountScore = Math.min((totalCuts / 1000) * 50, 50); // Max 50 points for cut count
    const profileDiversityScore = Math.min((uniqueProfiles / 10) * 25, 25); // Max 25 points for diversity
    const varianceScore = this.calculateVarianceScore(cutLengths, averageCutLength); // Max 25 points

    const complexityScore = cutCountScore + profileDiversityScore + varianceScore;

    return {
      totalCuts,
      uniqueProfiles,
      averageCutLength,
      maxCutLength,
      stockLengthConstraints: Array.from(stockLengths),
      complexityScore,
    };
  }

  /**
   * Select Tier-3 manufacturing algorithm (greedy | linear only).
   * Genetic is never returned — FP-016 Option B / AICS-001.
   */
  protected selectAlgorithm(complexity: JobComplexity): Tier3CuttingAlgorithm {
    // preferredAlgorithm: genetic is advisory-only → ignore for Tier-3 execution
    if (this.config.preferredAlgorithm === 'genetic') {
      console.warn(
        '[AICS-001 / FP-016] preferredAlgorithm=genetic is advisory-only; selecting Tier-3 deterministic algorithm instead.',
      );
    } else if (this.config.preferredAlgorithm === 'greedy') {
      return 'greedy';
    } else if (this.config.preferredAlgorithm === 'linear') {
      // Prefer linear only when cut count is within a safe band for LP
      if (complexity.totalCuts < this.config.complexityThresholds.medium) {
        return 'linear';
      }
      console.warn(
        '[AICS-001] preferredAlgorithm=linear skipped for large cut counts; using greedy.',
      );
      return 'greedy';
    }

    if (complexity.totalCuts < this.config.complexityThresholds.simple) {
      return 'greedy';
    }
    if (complexity.totalCuts < this.config.complexityThresholds.medium) {
      return 'linear';
    }
    // Complex jobs: deterministic greedy (scales safely). Genetic is advisory-only (FP-016).
    return 'greedy';
  }

  /**
   * Execute optimization with selected Tier-3 algorithm
   */
  protected async executeOptimization(
    job: CuttingJob,
    profiles: Profile[],
    algorithm: string,
    _complexity: JobComplexity
  ): Promise<CuttingPlan[]> {
    // Fail closed: genetic / advisory must never execute as manufacturing truth
    assertTier3ManufacturingAlgorithm(algorithm, 'AdaptiveSolver.executeOptimization');

    await Promise.resolve();
    const allPlans: CuttingPlan[] = [];

    // Group components by profile for optimization
    const componentsByProfile = new Map<string, WindowComponent[]>();
    for (const component of job.components) {
      const profileId = component.profile.id;
      if (!componentsByProfile.has(profileId)) {
        componentsByProfile.set(profileId, []);
      }
      componentsByProfile.get(profileId)!.push(component);
    }

    // Optimize each profile group separately
    for (const [profileId, components] of componentsByProfile.entries()) {
      const profile = profiles.find(p => p.id === profileId);
      if (!profile) continue;

      // Collect all cuts for this profile × pose quantity (server ledger multiset).
      const specs = profile.specifications as { systemPackId?: string } | undefined;
      const systemPackId = job.systemPackId || specs?.systemPackId || '';
      const poseQuantity = poseQuantityOf({ quantity: job.poseQuantity ?? 1 });
      const cuts: Cut[] = expandPhysicalCutsForPoseQuantity(
        components.map((component) => ({ ...component, profile })),
        poseQuantity,
        systemPackId,
      );

      if (cuts.length === 0) continue;

      const stockLength = this.getStockLength(profile, job);

      // Execute selected algorithm (Tier-3: greedy | linear only — asserted above)
      const specsForCutting = profile.specifications || {};
      const kerf = Number(specsForCutting.sawKerf ?? 0);
      const trim = Number(specsForCutting.barEndTrim ?? 0);
      if (![kerf, trim].every(value => Number.isFinite(value) && value >= 0) || trim * 2 >= stockLength) {
        throw new Error('Invalid kerf or bar-end trim.');
      }
      const packingCuts = cuts.map(cut => ({ ...cut, length: cut.length + kerf }));
      const usableLength = stockLength - trim * 2;
      if (packingCuts.some(cut => cut.length > usableLength)) throw new Error('A cut exceeds usable stock after kerf and end trim.');
      let profilePlans: CuttingPlan[];

      switch (algorithm) {
        case 'linear': {
          const lpOptimizer = new LinearProgrammingOptimizer(packingCuts, profile, usableLength);
          profilePlans = lpOptimizer.optimize();
          break;
        }
        case 'greedy':
        default: {
          const greedyOptimizer = new GreedyHeuristic(packingCuts, profile, usableLength);
          profilePlans = greedyOptimizer.optimize();
          break;
        }
      }

      allPlans.push(...profilePlans.map(plan => {
        const physicalCuts = plan.cuts.map(cut => ({ ...cut, length: cut.length - kerf }));
        const physicalLength = physicalCuts.reduce((sum, cut) => sum + cut.length, 0);
        return { ...plan, cuts: physicalCuts, stockLength, totalWaste: stockLength - physicalLength,
          utilization: physicalLength / stockLength * 100 };
      }));
    }

    return allPlans;
  }

  /**
   * Calculate optimization result from cutting plans
   */
  protected calculateOptimizationResult(
    cuttingPlan: CuttingPlan[],
    _profiles: Profile[],
    _durationMs: number,
    job?: Pick<CuttingJob, 'poseRevision' | 'manufacturingSettings'>
  ): OptimizationResult {
    let totalMaterialCost = 0;
    let totalWaste = 0;
    let totalCutLength = 0;

    for (const plan of cuttingPlan) {
      const totalCutLengthInPlan = plan.cuts.reduce((sum, cut) => sum + cut.length, 0);
      totalCutLength += totalCutLengthInPlan;
      totalWaste += plan.totalWaste;

      // Calculate material cost
      const profile = plan.profile;
      const specs = profile.specifications || {};
      let effectiveCostPerMeter = profile.costPerMeter;

      if (
        profile.material === 'aluminum' &&
        typeof specs.costPerKg === 'number' &&
        typeof profile.weightPerMeter === 'number'
      ) {
        effectiveCostPerMeter = specs.costPerKg * profile.weightPerMeter;
      }

      totalMaterialCost += (totalCutLengthInPlan / 1000) * effectiveCostPerMeter;
    }

    const totalLength = totalCutLength + totalWaste;
    const wastePercentage = totalLength === 0 ? 0 : (totalWaste / totalLength) * 100;
    const nestingEfficiency = 100 - wastePercentage;

    // Estimate production time (rough calculation)
    const estimatedProductionTime = cuttingPlan.reduce(
      (sum, plan) => sum + plan.cuts.length * 2.5,
      0
    );

    const laborCost = totalMaterialCost * 0.3;
    const glazingCost = totalMaterialCost * 0.4;
    const hardwareCost = 0; // Hardware cost calculated by HardwareCalculator, not here

    // F04 provenance: stamp pose revision + approved settings when the job
    // carries them from the authority layer. Never invent defaults.
    const revision =
      typeof job?.poseRevision === 'number' && Number.isFinite(job.poseRevision)
        ? job.poseRevision
        : undefined;
    const manufacturingSettings = job?.manufacturingSettings;

    return {
      materialUsage: totalMaterialCost,
      wastePercentage,
      estimatedProductionTime,
      cuttingPlan,
      nestingEfficiency,
      costBreakdown: {
        materialCost: totalMaterialCost,
        laborCost,
        hardwareCost,
        glazingCost,
        totalCost: totalMaterialCost + laborCost + hardwareCost + glazingCost,
      },
      ...(revision !== undefined ? { revision } : {}),
      ...(manufacturingSettings
        ? {
            manufacturingSettings: {
              sawKerfMm: manufacturingSettings.sawKerfMm,
              trimCutMm: manufacturingSettings.trimCutMm,
            },
          }
        : {}),
    };
  }

  /**
   * Fallback to greedy algorithm if primary fails
   */
  private async fallbackToGreedy(
    job: CuttingJob,
    profiles: Profile[],
    durationMs: number
  ): Promise<OptimizationResult> {
    const allPlans = await this.executeOptimization(job, profiles, 'greedy', this.analyzeComplexity(job, profiles));
    return this.calculateOptimizationResult(allPlans, profiles, durationMs, job);
  }

  /**
   * Get stock length for a profile
   */
  private getStockLength(profile: Profile, job: Pick<CuttingJob, 'defaultStockLength' | 'stockByProfile'>): number {
    const MAX_STOCK_LENGTH_MM = 8000;

    // Approved revision-bound stock is authoritative and must cover every profile.
    if (job.stockByProfile) {
      const bound = job.stockByProfile[profile.id]?.stockLengthMm;
      if (!(typeof bound === 'number' && Number.isFinite(bound) && bound > 0)) {
        throw new StockBindingError(`No approved stock length for profile ${profile.id}; refusing to assume a default bar.`);
      }
      return bound;
    }
    const defaultStockLength = job.defaultStockLength;

    const specs = profile.specifications || {};
    const configured = specs.stockLengthMm ?? profile.barLength ?? specs.barLength;
    if (typeof configured === 'number' && Number.isFinite(configured) && configured > 0) {
      return Math.min(configured, MAX_STOCK_LENGTH_MM);
    }
    
    return defaultStockLength || 6000;
  }

  /**
   * Calculate variance score for complexity analysis
   */
  private calculateVarianceScore(cutLengths: number[], average: number): number {
    if (cutLengths.length === 0) return 0;

    const variance = cutLengths.reduce((sum, len) => {
      const diff = len - average;
      return sum + diff * diff;
    }, 0) / cutLengths.length;

    const stdDev = Math.sqrt(variance);
    const coefficientOfVariation = average > 0 ? stdDev / average : 0;

    // Higher variance = more complex (max 25 points)
    return Math.min(coefficientOfVariation * 100, 25);
  }
}

