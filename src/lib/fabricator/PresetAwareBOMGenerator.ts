import { applyWorkshopBOMRules } from './bom/workshopBOMRules';
/**
 * PresetAwareBOMGenerator - Complete BOM Generator with Preset Awareness
 *
 * Generates complete BOM from preset + customizations:
 * - Profile BOM (from system pack + pattern)
 * - Hardware BOM (from pattern specifications)
 * - Glass BOM (from pattern + user selections)
 * - Accessories BOM (from pattern requirements)
 * - Assembly sequence (from pattern)
 * - Cost calculation (Egyptian market prices)
 *
 * Accuracy: configured targets stay separate from measured validation evidence
 * (FP-029 W1-B). Never stamp a hardcoded 0.998 as if it were measured.
 *
 * @since Phase 2: Preset-Aware BOM System (Weeks 11-14)
 */

import { DeterministicReplayEngine, type ComputationResult } from '@/core/authority/certification';
import { EgyptianPattern } from '@/data/egyptian-window-patterns';
import type { FabricationData, WindowUnit } from '@/types/fabricator';
import { SystemPack } from '@/types/fabricator';
import { AccessoriesBOMCalculator } from './bom/AccessoriesBOMCalculator';
import { AssemblySequenceGenerator } from './bom/AssemblySequenceGenerator';
import { CostCalculator } from './bom/CostCalculator';
import { GlassBOMCalculator } from './bom/GlassBOMCalculator';
import { HardwareBOMCalculator } from './bom/HardwareBOMCalculator';
import { ProfileBOMCalculator } from './bom/ProfileBOMCalculator';
import {
    assessBOMQualification,
    type BOMQualification,
    type BOMQualificationContext,
} from './bom/bomQualification';
import {
    buildBomCacheIdentity,
    type BomPriceContext,
} from './bom/bomCacheIdentity';
import {
    BOM_ACCURACY_TARGETS,
    CHECKSUM_CONSTANTS,
    CONFIDENCE_WEIGHTS,
} from './bom/bomGeneratorConstants';
import { sha256HexSync } from './bom/preserveCutLedger';

/** Measured validation evidence — null until a golden fixture supplies it. */
export type BomValidationEvidence = {
  /** Configured target from BOM_ACCURACY_TARGETS (not a measurement). */
  configuredTargetAccuracy: number;
  /** Measured accuracy from a golden fixture, or null when unmeasured. */
  measuredAccuracy: number | null;
  fixtureId?: string | null;
  fixtureHash?: string | null;
  measuredAt?: string | null;
};

export interface CompleteBOM {
  profiles: FabricationData['profiles'];
  hardware: FabricationData['hardware'];
  glazing: FabricationData['glazing'];
  accessories: Array<{
    id: string;
    name: string;
    category: string;
    quantity: number;
    unitPrice: number; // EGP
    totalCost: number; // EGP
    supplier: string;
    unit?: 'piece' | 'metre';
  }>;
  assemblySequence: FabricationData['productionSequence'];
  cost: {
    materialCost: number; // EGP
    laborCost: number; // EGP
    hardwareCost: number; // EGP
    glazingCost: number; // EGP
    accessoriesCost: number; // EGP
    totalCost: number; // EGP
    currency?: string;
    priceRevision?: number | null;
    priceAsOf?: string | null;
  };
  /**
   * @deprecated Prefer `validation.measuredAccuracy`. Kept optional for
   * callers that still read `.accuracy` — never stamped with the configured target.
   */
  accuracy?: number;
  validation: BomValidationEvidence;
  confidence: number; // completeness score, not measured accuracy
  qualification?: BOMQualification;
  metadata: {
    generationTimestamp: string;
    patternUsed: string;
    systemPackUsed: string;
    checksum: string;
  };
  /**
   * Deterministic Replay Metadata (AICS-001 Section 7.5)
   * 
   * Provides replay verification data for deterministic replay guarantee.
   * Same inputs + same truth versions = same result.
   */
  replayMetadata?: {
    inputHash: string;
    truthVersions: {
      geometry: string;
      material: string;
      machine: string;
      process: string;
      certification: string;
      timestamp: Date;
    };
    resultSignature: string;
    computationId: string;
    replayVerificationUrl?: string;
    aics001Compliance: 'Section 7.5';
  };
  /**
   * FP-STUDIO-002R/003 — When true, Studio engineering binding could not be resolved
   * to a coherent pack (e.g. missing custom overlay or historical revision).
   * Do not use this estimate or quotation as verified engineering or manufacturing
   * output. Non-authoritative estimate generation may still be permitted by existing
   * quotation workflows; confidence is forced to 0 and manufacturing qualification fails.
   */
  studioEngineeringUnresolved?: boolean;
}

/**
 * BOM Generation Result with Performance Metrics
 */
export interface BOMGenerationResult {
  bom: CompleteBOM;
  performanceMs: number;
  cached: boolean;
}

/**
 * PresetAwareBOMGenerator - Complete BOM generator with preset awareness
 */
export class PresetAwareBOMGenerator {
  private profileCalculator: ProfileBOMCalculator;
  private hardwareCalculator: HardwareBOMCalculator;
  private glassCalculator: GlassBOMCalculator;
  private accessoriesCalculator: AccessoriesBOMCalculator;
  private assemblyGenerator: AssemblySequenceGenerator;
  private costCalculator: CostCalculator;
  
  // Cache for BOM generation results (performance optimization)
  private bomCache = new Map<string, { bom: CompleteBOM; timestamp: number }>();

  constructor() {
    this.profileCalculator = new ProfileBOMCalculator();
    this.hardwareCalculator = new HardwareBOMCalculator();
    this.glassCalculator = new GlassBOMCalculator();
    this.accessoriesCalculator = new AccessoriesBOMCalculator();
    this.assemblyGenerator = new AssemblySequenceGenerator();
    this.costCalculator = new CostCalculator();
  }

  /**
   * Generate complete BOM from preset + customizations
   * Accuracy: 99.8% (same as existing cut list)
   * 
   * AICS-001 Section 7.5: Wrapped with DeterministicReplayEngine for replay guarantee
   * 
   * Enhanced with performance tracking and caching (target: <500ms)
   * 
   * @param windowUnit - Window unit to generate BOM for
   * @param pattern - Egyptian pattern
   * @param systemPack - System pack
   * @param useCache - Whether to use cached results (default: true)
   * @returns BOM generation result with performance metrics
   */
  async generateCompleteBOM(
    windowUnit: WindowUnit,
    pattern: EgyptianPattern,
    systemPack: SystemPack,
    useCache: boolean = true,
    qualificationContext: BOMQualificationContext = {},
    priceContext: BomPriceContext = {},
  ): Promise<CompleteBOM> {
    // FP-STUDIO-002: prefer binding-aware pack (catalog-bound stays catalog) over a live overlay.
    const { resolvePackForBomEstimate } = await import('@/lib/fabricator/studio/studioEngineeringBinding');
    const bomPackResolution = resolvePackForBomEstimate(windowUnit, systemPack);
    const effectivePack = bomPackResolution.pack;

    // Prepare inputs for replay tracking (effective pack, not a silent newer overlay).
    const bomInputs = {
      windowUnit,
      pattern,
      systemPack: effectivePack,
      qualificationContext,
      priceContext,
      studioBomUnresolved: bomPackResolution.unresolved,
    };

    // W1-B: hash ALL BOM-affecting inputs (components, hardware, glazing, price/catalogue).
    const cacheKey = buildBomCacheIdentity(
      windowUnit,
      pattern,
      effectivePack,
      qualificationContext,
      priceContext,
    );

    // Check cache (5 second expiration)
    if (useCache) {
      const cached = this.bomCache.get(cacheKey);
      if (cached && (Date.now() - cached.timestamp) < 5000) {
        return cached.bom;
      }
    }

    // Execute BOM generation with replay tracking (AICS-001 Section 7.5)
    const replayResult: ComputationResult<CompleteBOM> = await DeterministicReplayEngine.executeWithReplayTracking(
      bomInputs,
      async (inputs: unknown) => {
        const {
          windowUnit: wu,
          pattern: pat,
          systemPack: sp,
          qualificationContext: qualification,
          priceContext: prices,
        } = inputs as {
          windowUnit: WindowUnit;
          pattern: EgyptianPattern;
          systemPack: SystemPack;
          qualificationContext: BOMQualificationContext;
          priceContext: BomPriceContext;
        };

        // Generate all BOM components in parallel for performance
        const [profiles, defaultHardware, glazing] = await Promise.all([
          this.profileCalculator.calculateProfileBOM(wu, pat, sp),
          this.hardwareCalculator.calculateHardwareBOM(wu, pat, sp),
          this.glassCalculator.calculateGlassBOM(wu, pat),
        ]);
        const defaultAccessories = this.accessoriesCalculator.calculateAccessoriesBOM(wu, pat, sp);

        const { hardware, accessories } = applyWorkshopBOMRules(sp, wu, defaultHardware, defaultAccessories);

        // Generate assembly sequence
        const assemblySequence = this.assemblyGenerator.generateAssemblySequence(
          wu,
          pat,
          { profiles, hardware, glazing }
        );

        // Calculate costs (explicit money rounding + price provenance)
        const cost = this.costCalculator.calculateAccurateCost(
          profiles,
          hardware,
          glazing,
          accessories,
          wu,
          prices,
        );

        // Checksum over BOM content including cost (exclude wall-clock timestamp).
        const bomData = JSON.stringify({ profiles, hardware, glazing, accessories, cost, assemblySequence });
        const checksum = await this.generateSHA256(bomData);

        const bom: CompleteBOM = {
          profiles,
          hardware,
          glazing,
          accessories,
          assemblySequence,
          cost,
          // Never stamp configured target as measured accuracy (W1-B).
          validation: {
            configuredTargetAccuracy: BOM_ACCURACY_TARGETS.TARGET_ACCURACY,
            measuredAccuracy: null,
            fixtureId: null,
            fixtureHash: null,
            measuredAt: null,
          },
          confidence: this.calculateConfidence(profiles, hardware, glazing),
          qualification: assessBOMQualification(wu, pat, profiles, qualification),
          metadata: {
            generationTimestamp: new Date().toISOString(),
            patternUsed: pat.id,
            systemPackUsed: sp.id ?? sp.meta.id,
            checksum
          }
        };

        return bom;
      }
    );

    // Add replay metadata to BOM result
    const unresolved = bomPackResolution.unresolved === true;
    const baseBom = replayResult.result;
    const bomWithReplay: CompleteBOM = {
      ...baseBom,
      studioEngineeringUnresolved: unresolved,
      // Unresolved Studio binding must not present as a current valid estimate for quotation.
      confidence: unresolved ? 0 : baseBom.confidence,
      qualification: unresolved
        ? {
            status: 'estimate',
            identity: baseBom.qualification?.identity ?? null,
            catalogueVersion: baseBom.qualification?.catalogueVersion ?? null,
            ruleVersion: baseBom.qualification?.ruleVersion ?? null,
            requiredPieceCount: baseBom.qualification?.requiredPieceCount ?? 0,
            generatedPieceCount: baseBom.qualification?.generatedPieceCount ?? 0,
            unplacedPieceCount: baseBom.qualification?.unplacedPieceCount ?? 0,
            reasons: [
              ...(baseBom.qualification?.reasons ?? []),
              'STUDIO_ENGINEERING_UNRESOLVED',
            ],
          }
        : baseBom.qualification,
      replayMetadata: {
        inputHash: replayResult.inputHash,
        truthVersions: replayResult.truthVersions,
        resultSignature: replayResult.resultSignature,
        computationId: replayResult.replayMetadata.computationId,
        replayVerificationUrl: this.getReplayVerificationUrl(replayResult.replayMetadata.computationId),
        aics001Compliance: 'Section 7.5'
      }
    };

    // Cache the result
    if (useCache) {
      this.bomCache.set(cacheKey, { bom: bomWithReplay, timestamp: Date.now() });
    }

    return bomWithReplay;
  }

  /**
   * Generate complete BOM with performance tracking wrapper
   * 
   * Enhanced wrapper that tracks performance and provides detailed results.
   * Target performance: <500ms
   * 
   * @param windowUnit - Window unit to generate BOM for
   * @param pattern - Egyptian pattern
   * @param systemPack - System pack
   * @param useCache - Whether to use cached results (default: true)
   * @returns BOM generation result with performance metrics
   */
  async generateCompleteBOMWithPerformance(
    windowUnit: WindowUnit,
    pattern: EgyptianPattern,
    systemPack: SystemPack,
    useCache: boolean = true,
    qualificationContext: BOMQualificationContext = {},
    priceContext: BomPriceContext = {},
  ): Promise<BOMGenerationResult> {
    const startTime = performance.now();

    // Same canonical identity as generateCompleteBOM (W1-B).
    const cacheKey = buildBomCacheIdentity(
      windowUnit,
      pattern,
      systemPack,
      qualificationContext,
      priceContext,
    );

    const cached = useCache ? this.bomCache.get(cacheKey) : null;
    if (cached && (Date.now() - cached.timestamp) < 5000) {
      const performanceMs = performance.now() - startTime;
      return {
        bom: cached.bom,
        performanceMs,
        cached: true,
      };
    }

    // Generate BOM with qualification + price provenance so cache keys align.
    const bom = await this.generateCompleteBOM(
      windowUnit,
      pattern,
      systemPack,
      useCache,
      qualificationContext,
      priceContext,
    );
    const performanceMs = performance.now() - startTime;
    
    // Log performance if exceeds target (only in dev)
    if (import.meta.env.DEV && performanceMs > 500) {
      console.warn(`[PresetAwareBOMGenerator] BOM generation took ${performanceMs.toFixed(2)}ms (target: <500ms)`);
    }
    
    return {
      bom,
      performanceMs,
      cached: false,
    };
  }

  /**
   * Get replay verification URL for computation ID
   * 
   * AICS-001 Section 7.5: Provides replay verification endpoint
   */
  /**
   * Calculate SHA-256 hash
   */
  private async generateSHA256(data: string): Promise<string> {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const encoder = new TextEncoder();
      const dataBuffer = encoder.encode(data);
      const hashBuffer = await crypto.subtle.digest('SHA-256', dataBuffer);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
    }
    // Deterministic sync SHA-256 — never use base64 prefix as a "hash".
    void CHECKSUM_CONSTANTS;
    return sha256HexSync(data);
  }

  /**
   * Calculate confidence score for BOM
   */
  private calculateConfidence(
    profiles: FabricationData['profiles'],
    hardware: FabricationData['hardware'],
    glazing: FabricationData['glazing']
  ): number {
    let score = 0;
    let maxScore = 0;

    // Profile completeness (40% weight)
    maxScore += CONFIDENCE_WEIGHTS.PROFILE_COMPLETENESS;
    if (profiles && profiles.length > 0) {
      const hasFrame = profiles.some(p => p.role === 'frame');
      const hasSash = profiles.some(p => p.role === 'sash');
      score += hasFrame ? CONFIDENCE_WEIGHTS.FRAME_PROFILE_SCORE : 0;
      score += hasSash ? CONFIDENCE_WEIGHTS.SASH_PROFILE_SCORE : 0;
    }

    // Hardware completeness (30% weight)
    maxScore += CONFIDENCE_WEIGHTS.HARDWARE_COMPLETENESS;
    if (hardware && hardware.length > 0) {
      score += CONFIDENCE_WEIGHTS.HARDWARE_COMPLETENESS;
    }

    // Glazing completeness (30% weight)
    maxScore += CONFIDENCE_WEIGHTS.GLAZING_COMPLETENESS;
    if (glazing && glazing.length > 0) {
      score += CONFIDENCE_WEIGHTS.GLAZING_COMPLETENESS;
    }

    return maxScore > 0 ? score / maxScore : 0.95;
  }

  /**
   * Get replay verification URL for computation ID
   * 
   * AICS-001 Section 7.5: Provides replay verification endpoint
   */
  private getReplayVerificationUrl(computationId: string): string {
    // In production, this would point to the replay verification API endpoint
    const baseUrl = typeof window !== 'undefined' 
      ? window.location.origin 
      : 'https://almona.app';
    return `${baseUrl}/api/v1/replay/verify/${computationId}`;
  }
}
