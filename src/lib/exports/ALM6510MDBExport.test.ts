import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OptimizationResult, WindowUnit } from '@/types/fabricator';
import { hashPieceLedger } from '@/lib/fabricator/positionRelease';

vi.mock('@/lib/apiBase', () => ({
  getApiBase: () => 'https://api.example.test',
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: vi.fn(),
    },
  },
}));

vi.mock('@/lib/fabricator/production/machineExportPreflight', () => ({
  assertProductionExportAllowed: vi.fn(),
  buildProductionExportGateContext: (
    _project: WindowUnit,
    optimization: OptimizationResult,
    context: { expectedRevision?: number; artifactRevision?: number; approvedSettings?: unknown },
  ) => ({
    expectedRevision: context.expectedRevision,
    artifactRevision: context.artifactRevision ?? optimization.revision,
    approvedSettings: context.approvedSettings,
    unplacedPhysicalCuts: [],
  }),
}));

import { supabase } from '@/lib/supabase';
import {
  ALM6510MDBExportService,
  canonicalBarsFromCuttingPlan,
  getExportAuthHeaders,
  requiredPieceIdsFromCuttingPlan,
} from './ALM6510MDBExport';

const getSession = supabase.auth.getSession as unknown as ReturnType<typeof vi.fn>;

function optimization(): OptimizationResult {
  return {
    materialUsage: 80,
    wastePercentage: 12,
    estimatedProductionTime: 1,
    nestingEfficiency: 0.8,
    costBreakdown: { materialCost: 1, laborCost: 1, hardwareCost: 1, glazingCost: 1, totalCost: 4 },
    revision: 3,
    cuttingPlan: [
      {
        profile: { id: 'FR60' } as never,
        stockLength: 6000,
        totalWaste: 4800,
        utilization: 0.2,
        cuts: [{ length: 1200, angle: 45, componentId: 'c1', waste: 0, cutId: 'c1:0' }],
      },
    ],
  };
}

function project(): WindowUnit {
  return {
    id: 'pose-1',
    projectId: 'proj-1',
    orderNumber: 'ORDER-1',
    posNumber: '1',
    type: 'window',
    components: [],
    overallWidth: 1000,
    overallHeight: 1000,
    color: 'white',
    glazing: {},
    hardware: [],
    status: 'optimized',
    optimization: null,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    revision: 3,
  } as WindowUnit;
}

describe('ALM6510MDBExport canonical inputs + auth', () => {
  beforeEach(() => {
    getSession.mockReset();
    getSession.mockResolvedValue({ data: { session: { access_token: 'user-jwt' } } });
  });

  it('builds nested bars matching hashPieceLedger inputs', () => {
    const opt = optimization();
    const bars = canonicalBarsFromCuttingPlan(opt.cuttingPlan);
    expect(bars).toEqual([
      {
        stockLength: 6000,
        waste: 4800,
        usage: 0.2,
        profile: { id: 'FR60' },
        cuts: [
          expect.objectContaining({
            id: 'c1:0',
            length: 1200,
            angle: 45,
            profile: 'FR60',
          }),
        ],
      },
    ]);
    expect(requiredPieceIdsFromCuttingPlan(opt.cuttingPlan)).toEqual(['c1:0']);
    expect(hashPieceLedger(opt).length).toBe(64);
    const emptyProfileOpt = {
      ...opt,
      cuttingPlan: [{ ...opt.cuttingPlan[0], profile: {} as never }],
    };
    expect(hashPieceLedger(emptyProfileOpt)).toBe(
      '29510a3a31b9272ae9f28544cfb42b20b0b74368d238cbedee842bb396d5cfcb',
    );
  });

  it('uses getApiBase()/api/v2 and sends Authorization', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ rows: [{ LENGTH: '12000' }] }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const service = new ALM6510MDBExportService();
    await service.generateMDB(project(), optimization(), {
      orderNumber: 'ORDER-1',
      revision: 3,
      approvedSettings: { sawKerfMm: 4, trimCutMm: 2 },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.example.test/api/v2/alm6510/generate-mdb');
    expect(init.headers.Authorization).toBe('Bearer user-jwt');
    const body = JSON.parse(init.body);
    expect(body.revision).toBe(3);
    expect(body.requiredPieceIds).toEqual(['c1:0']);
    expect(body.cuttingPlan[0].stockLength).toBe(6000);
    expect(body.cuttingPlan[0].cuts[0].id).toBe('c1:0');
    vi.unstubAllGlobals();
  });

  it('rejects missing auth token before calling the API', async () => {
    getSession.mockResolvedValue({ data: { session: null } });
    await expect(getExportAuthHeaders()).rejects.toThrow(/Authentication required/);
  });
});
