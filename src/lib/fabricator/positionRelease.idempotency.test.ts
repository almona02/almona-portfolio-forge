import { beforeEach, describe, expect, it, vi } from 'vitest';

const terminal = vi.hoisted(() => ({
  maybeSingle: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock('@/lib/supabase', () => {
  const builder: Record<string, unknown> = {};
  builder.select = vi.fn(() => builder);
  builder.eq = vi.fn(() => builder);
  builder.is = vi.fn(() => builder);
  builder.order = vi.fn(() => builder);
  builder.limit = vi.fn(() => builder);
  builder.maybeSingle = terminal.maybeSingle;
  return { supabase: { from: vi.fn(() => builder), rpc: terminal.rpc } };
});

import {
  buildReleaseIdempotencyKey,
  fingerprintBom,
  fingerprintOptimization,
  fingerprintStock,
  freezePositionRelease,
  supersedePositionRelease,
} from './positionRelease';

const identity = {
  ownerUserId: 'user-1',
  projectId: 'project-1',
  positionId: 'position-1',
  source: 'v2' as const,
  revision: 3,
};

const stockReservation = {
  availabilityOk: true,
  profileIds: ['p1'],
  metersByProfile: { p1: 100 },
  reservedAt: '2026-09-26T00:00:00.000Z',
  identity,
} as never;

const bom = {
  profiles: [
    { id: 'p1', profileCode: 'ORTA', length: 6000, quantity: 2, cuttingLengths: [1000, 2000], angles: [] },
  ],
  hardware: [],
  glazing: [],
  qualification: { catalogueVersion: 'caluminium-ps@1', ruleVersion: 'compat@1' },
} as never;

const optimizationResult = {
  cuttingPlan: [
    { stockLength: 6000, profile: { id: 'p1' }, cuts: [{ cutId: 'c1', length: 1000, angle: 45 }] },
  ],
  wastePercentage: 10,
  materialUsage: 90,
} as never;

const releasedRow = {
  id: 'rel-1',
  project_id: 'project-1',
  position_id: 'position-1',
  position_source: 'v2',
  revision: 3,
  bom_fingerprint: fingerprintBom(bom),
  stock_fingerprint: fingerprintStock(stockReservation),
  optimization_fingerprint: fingerprintOptimization(optimizationResult),
  released_at: '2026-09-26T00:00:00Z',
  superseded_at: null,
};

const input = { identity, bom, stockReservation, optimizationResult };

describe('position release idempotency (W2-E RPC)', () => {
  beforeEach(() => {
    terminal.maybeSingle.mockReset();
    terminal.rpc.mockReset();
  });

  it('builds a deterministic idempotency key for the same release', () => {
    expect(buildReleaseIdempotencyKey(identity)).toBe(buildReleaseIdempotencyKey({ ...identity }));
    expect(buildReleaseIdempotencyKey(identity)).toContain('position-1');
  });

  it('returns the existing row on sequential replay without RPC write', async () => {
    terminal.maybeSingle.mockResolvedValueOnce({ data: releasedRow, error: null });

    await expect(freezePositionRelease(input)).resolves.toMatchObject({
      releaseId: 'rel-1',
      revision: 3,
    });
    expect(terminal.rpc).not.toHaveBeenCalled();
  });

  it('writes via release_fabricator_position RPC', async () => {
    terminal.maybeSingle
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: releasedRow, error: null });
    terminal.rpc.mockResolvedValueOnce({ data: 'rel-1', error: null });

    await expect(freezePositionRelease(input)).resolves.toMatchObject({
      releaseId: 'rel-1',
      revision: 3,
    });
    expect(terminal.rpc).toHaveBeenCalledWith(
      'release_fabricator_position',
      expect.objectContaining({
        p_position_id: 'position-1',
        p_revision: 3,
        p_idempotency_key: buildReleaseIdempotencyKey(identity),
        p_catalogue_version: 'caluminium-ps@1',
        p_rule_version: 'compat@1',
      }),
    );
  });

  it('rejects an existing release with mismatched fingerprints', async () => {
    terminal.maybeSingle.mockResolvedValueOnce({
      data: { ...releasedRow, bom_fingerprint: 'different' },
      error: null,
    });

    await expect(freezePositionRelease(input)).rejects.toThrow(/different fingerprints/);
  });

  it('supersedes via server RPC when design/settings change', async () => {
    terminal.rpc.mockResolvedValueOnce({ data: 1, error: null });
    await expect(supersedePositionRelease(identity, 'design changed')).resolves.toBe(1);
    expect(terminal.rpc).toHaveBeenCalledWith(
      'supersede_fabricator_position_release',
      expect.objectContaining({
        p_position_id: 'position-1',
        p_revision: 3,
        p_reason: 'design changed',
      }),
    );
  });
});
