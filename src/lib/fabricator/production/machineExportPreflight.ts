/**
 * FP-024A / FP-029 F04 — Machine-export preflight (AICS-001 Tier 3)
 *
 * Blocks production export when physical cuts are unplaced or when the
 * requested format is not implemented. NCW is unsupported until a legitimate
 * encoder exists — do not fake success.
 *
 * `evaluateProductionExportGate` is the shared production caller: every
 * machine-file and document export must pass it before generating or
 * downloading anything.
 *
 * Wave 0 revision criterion (narrowed — not a content hash):
 *   Bind pose revision identity (project.revision number) to artifact revision
 *   identity (optimization.revision number). Content-hash chaining is Wave 1
 *   (BOM cache) / Wave 2-E (release record) — do not invent a half-baked hash here.
 *
 * Wave 0 settings criterion (narrowed):
 *   Enforce approvedSettings when present on the optimization artifact or when
 *   the caller sets requireApprovedSettings=true. Never inject platform defaults.
 */

import type { OptimizationResult, WindowUnit } from '@/types/fabricator';
import {
  expandPhysicalCutsForPoseQuantity,
  poseQuantityOf,
} from '@/lib/fabricator/optimization/physicalCutContract';
import { validateOptimizationReconciliation } from '@/lib/fabricator/validation/WorkflowValidator';

export type ImplementedMachineExportFormat = 'mdb' | 'gcode' | 'pdf' | 'splitpo' | 'csv' | 'dxf';
export type MachineExportFormat = ImplementedMachineExportFormat | 'ncw';

export const IMPLEMENTED_MACHINE_EXPORT_FORMATS: readonly ImplementedMachineExportFormat[] = [
  'mdb',
  'gcode',
  'pdf',
  'splitpo',
  'csv',
  'dxf',
];

export interface UnplacedPhysicalCut {
  pieceId: string;
}

export interface MachineExportPreflightInput {
  unplacedPhysicalCuts: UnplacedPhysicalCut[];
  requestedFormat: MachineExportFormat;
}

export interface MachineExportPreflightResult {
  allowed: boolean;
  ncwSupported: boolean;
  blockingReasons: string[];
}

/** Optional revision / settings / stock inputs for the F04 release gate. */
export interface ProductionExportGateContext {
  /** Unplaced physical cuts that must block export. */
  unplacedPhysicalCuts?: UnplacedPhysicalCut[];
  /** Approved pose revision identity (number). */
  expectedRevision?: number | null;
  /** Optimization artifact revision identity (number). */
  artifactRevision?: number | null;
  /** Approved manufacturing settings snapshot. When provided, both fields required. */
  approvedSettings?: { sawKerfMm?: number; trimCutMm?: number } | null;
  /** When true, missing approvedSettings blocks export. */
  requireApprovedSettings?: boolean;
}

export function isImplementedMachineExportFormat(
  format: MachineExportFormat
): format is ImplementedMachineExportFormat {
  return (IMPLEMENTED_MACHINE_EXPORT_FORMATS as readonly string[]).includes(format);
}

/**
 * Derive unplaced piece identities by comparing the design ledger to the
 * optimization placement multiset. Real source — not a caller-supplied stub.
 *
 * When placed cuts carry cutId/occurrenceIndex, match by physical identity.
 * When they do not (legacy plans), fall back to componentId multiset counts so
 * we do not invent false unplaced pieces that reconciliation already accepted.
 */
export function deriveUnplacedPhysicalCuts(
  project: WindowUnit | null,
  optimization: OptimizationResult | null
): UnplacedPhysicalCut[] {
  if (!project?.components?.length || !optimization?.cuttingPlan) {
    return [];
  }
  try {
    const required = expandPhysicalCutsForPoseQuantity(
      project.components,
      poseQuantityOf(project),
      project.systemPackId
    );
    let placedHaveIdentity = false;
    const placedCounts = new Map<string, number>();
    for (const plan of optimization.cuttingPlan) {
      for (const cut of plan.cuts) {
        if (cut.cutId !== undefined || cut.occurrenceIndex !== undefined) {
          placedHaveIdentity = true;
          const id = cut.cutId ?? `${cut.componentId}:${cut.occurrenceIndex}`;
          placedCounts.set(id, (placedCounts.get(id) ?? 0) + 1);
        } else {
          placedCounts.set(cut.componentId, (placedCounts.get(cut.componentId) ?? 0) + 1);
        }
      }
    }
    const requiredCounts = new Map<string, number>();
    for (const cut of required) {
      const id = placedHaveIdentity
        ? (cut.cutId ?? `${cut.componentId}:${cut.occurrenceIndex}`)
        : cut.componentId;
      requiredCounts.set(id, (requiredCounts.get(id) ?? 0) + 1);
    }
    const unplaced: UnplacedPhysicalCut[] = [];
    for (const [pieceId, need] of requiredCounts) {
      const have = placedCounts.get(pieceId) ?? 0;
      for (let i = have; i < need; i += 1) {
        unplaced.push({ pieceId });
      }
    }
    return unplaced;
  } catch {
    // Pose-quantity / ledger defects are reported by reconciliation.
    return [];
  }
}

/**
 * Build gate context from project + optimization artifacts.
 * Always derives unplaced cuts; binds revision identities when present;
 * forwards artifact-carried manufacturing settings without inventing defaults.
 */
export function buildProductionExportGateContext(
  project: WindowUnit | null,
  optimization: OptimizationResult | null,
  overrides: ProductionExportGateContext = {}
): ProductionExportGateContext {
  const artifactSettings = optimization?.manufacturingSettings ?? null;
  const approvedSettings =
    overrides.approvedSettings !== undefined
      ? overrides.approvedSettings
      : artifactSettings;

  return {
    unplacedPhysicalCuts:
      overrides.unplacedPhysicalCuts ?? deriveUnplacedPhysicalCuts(project, optimization),
    expectedRevision:
      overrides.expectedRevision !== undefined
        ? overrides.expectedRevision
        : (project?.revision ?? null),
    artifactRevision:
      overrides.artifactRevision !== undefined
        ? overrides.artifactRevision
        : (optimization?.revision ?? project?.revision ?? null),
    approvedSettings,
    // Wave 0 fail-closed: approved settings are required for export unless a
    // caller explicitly opts out (tests). Missing stamp → gate blocks.
    requireApprovedSettings: overrides.requireApprovedSettings !== false,
  };
}

export function evaluateMachineExportPreflight(
  input: MachineExportPreflightInput
): MachineExportPreflightResult {
  const blockingReasons: string[] = [];
  const ncwSupported = false;

  if (input.unplacedPhysicalCuts.length > 0) {
    const ids = input.unplacedPhysicalCuts.map((cut) => cut.pieceId).join(', ');
    blockingReasons.push(`Unplaced physical cuts prevent export: ${ids}`);
  }

  if (!isImplementedMachineExportFormat(input.requestedFormat)) {
    blockingReasons.push(
      `Format ${input.requestedFormat} is unsupported. Implemented: ${IMPLEMENTED_MACHINE_EXPORT_FORMATS.join(', ')}.`
    );
  }

  return {
    allowed: blockingReasons.length === 0,
    ncwSupported,
    blockingReasons,
  };
}

function assertBothEndAngles(
  optimization: OptimizationResult,
  project: WindowUnit,
  blockingReasons: string[]
): void {
  for (const plan of optimization.cuttingPlan) {
    for (const cut of plan.cuts) {
      const angle = cut.angle;
      if (!Number.isFinite(angle) || angle <= 0 || angle > 180) {
        blockingReasons.push(
          `Cut ${cut.cutId ?? cut.componentId} is missing a valid end angle (both ends required).`
        );
        continue;
      }
      const component = project.components.find((c) => c.id === cut.componentId);
      if (component?.angles && cut.occurrenceIndex !== undefined) {
        const authored = component.angles[cut.occurrenceIndex];
        if (authored === undefined || !Number.isFinite(authored)) {
          blockingReasons.push(
            `Cut ${cut.cutId ?? cut.componentId} has no authored design end angle at occurrence ${cut.occurrenceIndex}.`
          );
        }
      }
    }
  }
}

function assertStockBalance(
  optimization: OptimizationResult,
  blockingReasons: string[]
): void {
  for (const [planIndex, plan] of optimization.cuttingPlan.entries()) {
    const placed = plan.cuts.reduce((sum, cut) => sum + cut.length, 0);
    const accounted = placed + (Number.isFinite(plan.totalWaste) ? plan.totalWaste : NaN);
    if (!Number.isFinite(plan.stockLength) || plan.stockLength <= 0) {
      blockingReasons.push(`Bar ${planIndex + 1} has invalid stock length.`);
      continue;
    }
    if (!Number.isFinite(accounted) || Math.abs(accounted - plan.stockLength) > 0.01) {
      blockingReasons.push(
        `Bar ${planIndex + 1} stock balance failed: placed+waste=${accounted} ≠ stock=${plan.stockLength}.`
      );
    }
  }
}

/**
 * Production release gate for machine-file and document exports.
 *
 * Fails closed: reconciliation, format, end angles, stock balance, unplaced
 * cuts, revision-identity mismatch, and (when applicable) approved settings.
 */
export function evaluateProductionExportGate(
  project: WindowUnit | null,
  optimization: OptimizationResult | null,
  requestedFormat: MachineExportFormat,
  context: ProductionExportGateContext = {}
): MachineExportPreflightResult {
  const blockingReasons: string[] = [];
  const ncwSupported = false;
  const resolved = buildProductionExportGateContext(project, optimization, context);

  const reconciliation = validateOptimizationReconciliation(optimization, project);
  if (!reconciliation.valid) {
    for (const error of reconciliation.errors) {
      blockingReasons.push(`Cut list does not reconcile to the saved design: ${error.message}`);
    }
  }

  if (!isImplementedMachineExportFormat(requestedFormat)) {
    blockingReasons.push(
      `Format ${requestedFormat} is unsupported. Implemented: ${IMPLEMENTED_MACHINE_EXPORT_FORMATS.join(', ')}.`
    );
  }

  const unplaced = resolved.unplacedPhysicalCuts ?? [];
  if (unplaced.length > 0) {
    blockingReasons.push(
      `Unplaced physical cuts prevent export: ${unplaced.map((c) => c.pieceId).join(', ')}`
    );
  }

  if (optimization && project && reconciliation.valid) {
    assertBothEndAngles(optimization, project, blockingReasons);
    assertStockBalance(optimization, blockingReasons);
  }

  // Revision identity (number), not a content hash — Wave 0 scope.
  if (
    resolved.expectedRevision != null &&
    resolved.artifactRevision != null &&
    Number(resolved.expectedRevision) !== Number(resolved.artifactRevision)
  ) {
    blockingReasons.push(
      `Artifact revision identity does not match the approved pose revision (${resolved.artifactRevision} ≠ ${resolved.expectedRevision}).`
    );
  }

  if (resolved.requireApprovedSettings === true || resolved.approvedSettings != null) {
    const settings = resolved.approvedSettings;
    if (
      !settings ||
      !Number.isFinite(settings.sawKerfMm) ||
      !Number.isFinite(settings.trimCutMm) ||
      (settings.sawKerfMm as number) < 0 ||
      (settings.trimCutMm as number) < 0
    ) {
      blockingReasons.push(
        'Approved manufacturing settings (sawKerfMm, trimCutMm) are required before export.'
      );
    }
  }

  return {
    allowed: blockingReasons.length === 0,
    ncwSupported,
    blockingReasons,
  };
}

/** Throw when the shared production export gate blocks. */
export function assertProductionExportAllowed(
  project: WindowUnit | null,
  optimization: OptimizationResult | null,
  requestedFormat: MachineExportFormat,
  context: ProductionExportGateContext = {}
): void {
  const gate = evaluateProductionExportGate(project, optimization, requestedFormat, context);
  if (!gate.allowed) {
    throw new Error(gate.blockingReasons.join('; '));
  }
}
