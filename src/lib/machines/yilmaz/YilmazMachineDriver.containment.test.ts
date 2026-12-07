/**
 * C1 containment tests for YilmazMachineDriver.
 *
 * Independently declared fixtures — not “did not throw” alone.
 * No real sockets or equipment.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockInstance } from 'vitest';
import type { CuttingPlan, WindowUnit } from '@/types/fabricator';
import type { YilmazMachineModel } from '@/integrations/yilmaz/YilmazGCodeGenerator';
import type { YilmazCutListData, YilmazExportOptions } from '@/integrations/yilmaz/YilmazCutListAdapter';
import { MACHINE_SEND_STATUS } from '@/lib/fabricator/production/machineSendAvailability';
import { YilmazCutListAdapter } from '@/integrations/yilmaz/YilmazCutListAdapter';

/** Runtime-supported DC model; not yet in YilmazMachineModel union. */
const DC_CSV_MODEL = 'DC-421-PBS' as YilmazMachineModel;

const connect = vi.fn().mockResolvedValue(true);
const uploadCuttingList = vi.fn().mockResolvedValue(true);
const isConnectedToMachine = vi.fn().mockReturnValue(false);

vi.mock('@/machine-connectors/YilmazNetworkProtocol', () => ({
  YilmazNetworkProtocol: class {
    connect = connect;
    uploadCuttingList = uploadCuttingList;
    isConnectedToMachine = isConnectedToMachine;
    disconnect = vi.fn().mockResolvedValue(true);
    constructor(_config: unknown) {}
  },
}));

import { createYilmazDriver, YilmazMachineDriver } from './YilmazMachineDriver';

/** Independently declared cutting-plan fixture for positive CSV. */
const CSV_FIXTURE_ORDER = 'ORD-C1-001';
const CSV_FIXTURE_PROFILE_ID = 'PROF-A';
const CSV_FIXTURE_PROFILE_NAME = 'Frame Profile';
const CSV_FIXTURE_MATERIAL = 'aluminum';
const CSV_FIXTURE_COLOR = 'RAL 9016';
const CSV_FIXTURE_STOCK = 6000;
const CSV_FIXTURE_CUT_LENGTH = 1200;
const CSV_FIXTURE_ANGLE = 45;

/**
 * Hand-declared expected DC CSV lines for the fixture above
 * (header + one grouped cut row with 45° mitre left/right = 45).
 */
const EXPECTED_CSV_HEADER =
  'Row,Profile Code,Profile Name,Material,Color,Stock Length (mm),Cut Length (mm),Angle,Left Angle,Right Angle,Quantity,Order Number,Position,Barcode';
const EXPECTED_CSV_DATA_ROW =
  `1,${CSV_FIXTURE_PROFILE_ID},${CSV_FIXTURE_PROFILE_NAME},${CSV_FIXTURE_MATERIAL},${CSV_FIXTURE_COLOR},${CSV_FIXTURE_STOCK},${CSV_FIXTURE_CUT_LENGTH},${CSV_FIXTURE_ANGLE},45,45,1,${CSV_FIXTURE_ORDER},P1-1,ORD-${CSV_FIXTURE_ORDER}-0001`;

function makePresentCuttingPlan(): CuttingPlan {
  return {
    profile: {
      id: CSV_FIXTURE_PROFILE_ID,
      name: CSV_FIXTURE_PROFILE_NAME,
      material: CSV_FIXTURE_MATERIAL as 'aluminum',
      color: CSV_FIXTURE_COLOR,
      width: 60,
      height: 50,
      thickness: 2,
      costPerMeter: 0,
      cuttingAllowance: 0,
      stockQuantity: 0,
      minStockLevel: 0,
      supplier: 'Almona',
    },
    stockLength: CSV_FIXTURE_STOCK,
    cuts: [
      {
        length: CSV_FIXTURE_CUT_LENGTH,
        angle: CSV_FIXTURE_ANGLE,
        componentId: 'frame-top',
        waste: 0,
      },
    ],
    totalWaste: 0,
    utilization: 0,
  };
}

function makeOptimization(cuttingPlan: CuttingPlan[]): NonNullable<WindowUnit['optimization']> {
  return {
    materialUsage: 0,
    wastePercentage: 0,
    estimatedProductionTime: 0,
    cuttingPlan,
    nestingEfficiency: 0,
    costBreakdown: {
      materialCost: 0,
      laborCost: 0,
      hardwareCost: 0,
      glazingCost: 0,
      totalCost: 0,
    },
  };
}

function makeUnit(overrides: Partial<WindowUnit> = {}): WindowUnit {
  const now = new Date('2026-01-15T12:00:00.000Z');
  return {
    id: 'unit-c1-fixture',
    orderNumber: CSV_FIXTURE_ORDER,
    posNumber: 'P-001',
    type: 'aluminum',
    components: [],
    overallWidth: 1200,
    overallHeight: 1400,
    color: CSV_FIXTURE_COLOR,
    glazing: { type: 'double', thickness: 24 } as WindowUnit['glazing'],
    hardware: [],
    status: 'design',
    optimization: makeOptimization([makePresentCuttingPlan()]),
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('YilmazMachineDriver containment (C1)', () => {
  let exportSpy: MockInstance<
    (data: YilmazCutListData, options: YilmazExportOptions) => Promise<string | Buffer>
  >;

  beforeEach(() => {
    connect.mockClear();
    uploadCuttingList.mockClear();
    isConnectedToMachine.mockClear();
    exportSpy = vi.spyOn(YilmazCutListAdapter.prototype, 'export');
  });

  afterEach(() => {
    exportSpy.mockRestore();
  });

  it('generates fixture-declared CSV from a present cutting plan (DC-421-PBS)', async () => {
    const driver = createYilmazDriver(DC_CSV_MODEL);

    const blob = await driver.generateProductionFile(makeUnit());
    expect(blob.type).toContain('text/csv');

    expect(exportSpy).toHaveBeenCalledTimes(1);
    const [, options] = exportSpy.mock.calls[0]!;
    expect(options.format).toBe('csv');

    // Independently declared CSV content from the live adapter result
    // (avoids incomplete jsdom Blob.text/arrayBuffer).
    const csv = await exportSpy.mock.results[0]!.value;
    expect(typeof csv).toBe('string');
    const lines = (csv as string).split('\n');
    expect(lines[0]).toBe(EXPECTED_CSV_HEADER);
    expect(lines[1]).toBe(EXPECTED_CSV_DATA_ROW);
  });

  it('rejects MDB before adapter invocation (ALM-6510)', async () => {
    const driver = createYilmazDriver('ALM-6510');

    await expect(driver.generateProductionFile(makeUnit())).rejects.toThrow(
      /MDB export is not supported/i
    );
    expect(exportSpy).not.toHaveBeenCalled();

    const message = await driver
      .generateProductionFile(makeUnit())
      .catch((err: Error) => err.message);
    expect(message).not.toMatch(/commissioned/i);
    expect(message).not.toMatch(/binary writer/i);
    expect(message).not.toMatch(/ALM 6510 production export workflow/i);
    expect(message).toMatch(/CSV-capable machine definition/i);
    expect(message).toMatch(/controller-ready MDB/i);
  });

  it('rejects component-only input (no present cutting plan)', async () => {
    const driver = createYilmazDriver(DC_CSV_MODEL);
    const profile = makePresentCuttingPlan().profile;
    const unit = makeUnit({
      optimization: null,
      components: [
        {
          id: 'comp-1',
          type: 'frame',
          profile,
          width: 1200,
          height: 50,
          quantity: 1,
          cuttingLengths: [1200],
          angles: [45],
          machiningOperations: [],
          glazingType: 'none',
          hardware: [],
        },
      ],
    });

    await expect(driver.generateProductionFile(unit)).rejects.toThrow(
      /no present cutting plan/i
    );
  });

  it('rejects dimensions-only input (no plan, no components)', async () => {
    const driver = createYilmazDriver(DC_CSV_MODEL);
    const unit = makeUnit({
      optimization: null,
      components: [],
      overallWidth: 1800,
      overallHeight: 2100,
    });

    await expect(driver.generateProductionFile(unit)).rejects.toThrow(
      /no present cutting plan/i
    );
  });

  it('rejects empty cuttingPlan array as absent plan', async () => {
    const driver = createYilmazDriver(DC_CSV_MODEL);
    const unit = makeUnit({
      optimization: makeOptimization([]),
    });

    await expect(driver.generateProductionFile(unit)).rejects.toThrow(
      /no present cutting plan/i
    );
  });

  it('sendToMachine fail-closes unconfigured without transport', async () => {
    const driver = createYilmazDriver(DC_CSV_MODEL);
    const result = await driver.sendToMachine(new Blob(['x'], { type: 'text/csv' }));

    expect(result.success).toBe(false);
    if (result.success) {
      throw new Error('expected fail-closed TransferStatus');
    }
    expect(result.error).toBe(MACHINE_SEND_STATUS.reason);
    expect(connect).not.toHaveBeenCalled();
    expect(uploadCuttingList).not.toHaveBeenCalled();
  });

  it('sendToMachine fail-closes configured without invoking transport', async () => {
    const driver = new YilmazMachineDriver(DC_CSV_MODEL, {
      host: '192.0.2.10',
      port: 9000,
      timeout: 1000,
      retryAttempts: 1,
      retryDelay: 100,
    });

    expect(driver.isNetworkAvailable()).toBe(true);

    const result = await driver.sendToMachine(new Blob(['x'], { type: 'text/csv' }));

    expect(result.success).toBe(false);
    if (result.success) {
      throw new Error('expected fail-closed TransferStatus');
    }
    expect(result.error).toBe(MACHINE_SEND_STATUS.reason);
    expect(connect).not.toHaveBeenCalled();
    expect(uploadCuttingList).not.toHaveBeenCalled();
  });
});
