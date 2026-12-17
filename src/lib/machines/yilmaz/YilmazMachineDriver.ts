/**
 * YilmazMachineDriver — Adapter implementing MachineInterface
 *
 * Wires existing Yilmaz subsystems through the unified contract:
 *
 *   validate()               → MachineCompatibilityChecker (design-time)
 *   generateProductionFile() → YilmazCutListAdapter (CSV only on this path)
 *   sendToMachine()          → fail-closed TransferStatus (transport not available)
 *
 * Preview callers must not treat this driver as a live machine pipeline.
 * Direct WebSocket upload is intentionally unavailable; see MACHINE_SEND_STATUS.
 *
 * IMPORTANT: This class does NOT duplicate logic. It delegates to existing
 * code that has been tested independently. It is the "glue" layer.
 *
 * @since Defragmentation Phase 2 — 2026-02-08
 */

import { YilmazCutListAdapter, type YilmazExportOptions } from '@/integrations/yilmaz/YilmazCutListAdapter';
import type { YilmazMachineModel } from '@/integrations/yilmaz/YilmazGCodeGenerator';
import { MACHINE_SEND_STATUS } from '@/lib/fabricator/production/machineSendAvailability';
import {
    YILMAZ_AIM_3410,
    YILMAZ_ALM_6510,
    YILMAZ_DC_421_PBS,
    YILMAZ_PIM_6509,
    checkMachineCompatibility,
} from '@/lib/machines/core/MachineCompatibilityChecker';
import type {
    MachineDefinition,
    MachineInterface,
    MachineValidationResult,
    TransferStatus,
} from '@/lib/machines/core/MachineInterface';
import { YilmazNetworkProtocol, type YilmazNetworkConfig } from '@/machine-connectors/YilmazNetworkProtocol';
import type { CuttingPlan, WindowUnit } from '@/types/fabricator';

// ─── Model → Definition mapping ─────────────────────────────────────

const MODEL_TO_DEFINITION: Record<string, MachineDefinition> = {
  'ALM-6510': YILMAZ_ALM_6510,
  'PIM-6509': YILMAZ_PIM_6509,
  'DC-421-PBS': YILMAZ_DC_421_PBS,
  'AIM-3410': YILMAZ_AIM_3410,
};

const MODEL_TO_SERIES: Record<string, 'dc' | 'cnc'> = {
  'ALM-6510': 'cnc',
  'ALM-7510': 'cnc',
  'AIM-3410': 'cnc',
  'AIM-7510': 'cnc',
  'PIM-6509': 'cnc',
  'PIM-7510': 'cnc',
  'DC-421-PBS': 'dc',
  'DC-421-PSD': 'dc',
  'DC-550-PB': 'dc',
};

// ─── The driver ─────────────────────────────────────────────────────

export class YilmazMachineDriver implements MachineInterface {
  readonly machineId: string;
  readonly machineName: string;
  readonly machineBrand = 'yilmaz' as const;

  private definition: MachineDefinition;
  private model: YilmazMachineModel;
  private networkProtocol: YilmazNetworkProtocol | null = null;
  private cutListAdapter: YilmazCutListAdapter;

  constructor(
    model: YilmazMachineModel,
    networkConfig?: YilmazNetworkConfig
  ) {
    this.model = model;
    this.definition = MODEL_TO_DEFINITION[model] || YILMAZ_ALM_6510;
    this.machineId = this.definition.machineId;
    this.machineName = this.definition.machineName;
    this.cutListAdapter = new YilmazCutListAdapter();

    // Network protocol may be constructed for compatibility with callers that
    // supply config, but sendToMachine never invokes transport.
    if (networkConfig) {
      this.networkProtocol = new YilmazNetworkProtocol(networkConfig);
    }
  }

  // ─── 1. VALIDATE ────────────────────────────────────────────────

  /**
   * "Can this design be manufactured on this machine?"
   *
   * Delegates to MachineCompatibilityChecker which checks:
   *   - Profile dimensions (min/max)
   *   - Material compatibility
   *   - Angle capabilities
   *   - Clamp zone dead-zones
   *   - Batch feasibility
   */
  validate(unit: WindowUnit): MachineValidationResult {
    return checkMachineCompatibility(unit, this.definition);
  }

  // ─── 2. GENERATE PRODUCTION FILE ───────────────────────────────

  /**
   * Create a machine file from a present cutting plan only.
   *
   * Requires non-empty unit.optimization.cuttingPlan. A present plan is not
   * an approved or released plan — this guard only checks presence.
   * Synthetic Path B / absolute dimension fallbacks are disabled.
   * MDB is rejected before the adapter; supported CSV proceeds.
   */
  async generateProductionFile(unit: WindowUnit): Promise<Blob> {
    // ─── GHOST DATA CHECK ──────────────────────────────────────────
    // Sending an empty CSV header to older CNC controllers can crash the
    // firmware or hang the UI. Fail fast here.
    if (!unit || unit.overallWidth <= 0 || unit.overallHeight <= 0) {
      throw new Error(
        `[SAFETY] Cannot generate production file: WindowUnit has invalid dimensions ` +
        `(${unit?.overallWidth ?? 0} × ${unit?.overallHeight ?? 0}mm). ` +
        `Design must have positive width and height.`
      );
    }

    // Present-plan guard (before extraction). Presence ≠ approved/released.
    const presentPlan = unit.optimization?.cuttingPlan;
    if (!presentPlan || presentPlan.length === 0) {
      throw new Error(
        `[SAFETY] Cannot generate production file: WindowUnit "${unit?.id ?? 'unknown'}" ` +
        `has no present cutting plan. Synthetic component/dimension cut fallbacks are ` +
        `disabled. A present plan is required and is not an approved or released plan.`
      );
    }

    // MDB is unsupported on this driver path — reject before adapter invocation.
    // Do not silently substitute CSV. Do not claim an unverified binary writer.
    if (this.definition.exportFormat === 'mdb') {
      throw new Error(
        `[SAFETY] MDB export is not supported on this driver path for ${this.machineName}. ` +
        `Use a CSV-capable machine definition on this driver. This path does not emit a ` +
        `controller-ready MDB file.`
      );
    }

    // Step 1: Extract cutting plans (Path A only — present plan)
    const cuttingPlans = this.extractCuttingPlans(unit);

    // Step 2: CSV only (non-mdb definitions map here)
    const series = MODEL_TO_SERIES[this.model] || 'cnc';
    const exportOptions: YilmazExportOptions = {
      format: 'csv',
      machineSeries: series,
      includeBarcodes: true,
      includeMetadata: true,
      decimalSeparator: '.',
    };

    const data = {
      orderNumber: unit.orderNumber || unit.projectCode || `ALM-${Date.now()}`,
      projectName: unit.customer || 'Almona Export',
      date: new Date(),
      cuttingPlans,
      metadata: {
        operator: 'Almona Studio',
        machineModel: this.model,
        notes: `Generated for ${this.machineName} via MachineInterface`,
      },
    };

    // Step 3: Generate via adapter (CSV only reaches here)
    const result = await this.cutListAdapter.export(data, exportOptions);

    // Step 4: Convert to Blob
    if (typeof result === 'string') {
      return new Blob([result], { type: 'text/csv;charset=utf-8' });
    }

    throw new Error(
      `[SAFETY] Unexpected non-CSV adapter result for ${this.machineName}.`
    );
  }

  // ─── 3. SEND TO MACHINE ────────────────────────────────────────

  /**
   * Direct machine send is unavailable. Always returns a failed TransferStatus
   * using MACHINE_SEND_STATUS.reason and never invokes network transport,
   * whether or not networkConfig was supplied at construction.
   */
  sendToMachine(_file: Blob): Promise<TransferStatus> {
    return Promise.resolve({
      success: false,
      error: MACHINE_SEND_STATUS.reason,
    });
  }

  // ─── Helpers ──────────────────────────────────────────────────────

  /**
   * Extract CuttingPlan[] from a WindowUnit.
   *
   * Only Path A is supported: a present non-empty optimization.cuttingPlan.
   * Path B (component synthesis) and absolute dimension fallbacks are disabled.
   */
  private extractCuttingPlans(unit: WindowUnit): CuttingPlan[] {
    if (unit.optimization?.cuttingPlan && unit.optimization.cuttingPlan.length > 0) {
      return unit.optimization.cuttingPlan;
    }

    throw new Error(
      `[SAFETY] No present cutting plan on WindowUnit "${unit.id}". ` +
      `Synthetic cut construction is disabled.`
    );
  }

  /**
   * Get the underlying machine definition (for UI display).
   */
  getDefinition(): MachineDefinition {
    return this.definition;
  }

  /**
   * Get the Yilmaz model identifier.
   */
  getModel(): YilmazMachineModel {
    return this.model;
  }

  /**
   * Check if network configuration was supplied at construction.
   * Does not imply send transport is available.
   */
  isNetworkAvailable(): boolean {
    return this.networkProtocol !== null;
  }

  /**
   * Check if currently connected to the physical machine.
   */
  isConnected(): boolean {
    return this.networkProtocol?.isConnectedToMachine() ?? false;
  }
}

// ─── Factory ────────────────────────────────────────────────────────

/**
 * Create a driver for a specific Yilmaz machine.
 *
 * Usage:
 *   const driver = createYilmazDriver('DC-421-PBS');
 *   const result = driver.validate(windowUnit);
 *   const file = await driver.generateProductionFile(windowUnit);
 *   // sendToMachine always fail-closes with MACHINE_SEND_STATUS
 */
export function createYilmazDriver(
  model: YilmazMachineModel,
  networkConfig?: YilmazNetworkConfig
): YilmazMachineDriver {
  return new YilmazMachineDriver(model, networkConfig);
}

/**
 * Pre-configured drivers for common machines.
 * Offline-only (no network config). sendToMachine fail-closes for all instances.
 */
export const DRIVERS = {
  ALM_6510: new YilmazMachineDriver('ALM-6510'),
  PIM_6509: new YilmazMachineDriver('PIM-6509'),
  AIM_3410: new YilmazMachineDriver('AIM-3410'),
} as const;
