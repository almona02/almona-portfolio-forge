/* eslint-disable @typescript-eslint/unbound-method, @typescript-eslint/no-misused-promises, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-assignment */
import { describe, expect, it, vi, beforeEach } from 'vitest';

vi.mock('../supabase', () => ({ supabase: { from: vi.fn() } }));

import { supabase } from '../supabase';
import { fabricatorClientV2, PoseConflictError } from './fabricatorClientV2';

type Result = { data: unknown; error: unknown };

interface Chain {
  calls: Array<[string, ...unknown[]]>;
  update: (p: unknown) => Chain;
  insert: (p: unknown) => Chain;
  eq: (c: string, v: unknown) => Chain;
  is: (c: string, v: unknown) => Chain;
  select: (c?: string) => Chain;
  maybeSingle: () => Promise<Result>;
  single: () => Promise<Result>;
  then: (resolve: (v: unknown) => void) => void;
}

function makeChain(finalize: () => Result): Chain {
  const calls: Array<[string, ...unknown[]]> = [];
  const q = {} as Chain;
  q.calls = calls;
  q.update = (p) => { calls.push(['update', p]); return q; };
  q.insert = (p) => { calls.push(['insert', p]); return q; };
  q.eq = (c, v) => { calls.push(['eq', c, v]); return q; };
  q.is = (c, v) => { calls.push(['is', c, v]); return q; };
  q.select = (c) => { calls.push(['select', c]); return q; };
  q.maybeSingle = () => { calls.push(['maybeSingle']); return Promise.resolve(finalize()); };
  q.single = () => { calls.push(['single']); return Promise.resolve(finalize()); };
  q.then = (resolve) => { resolve(finalize()); };
  return q;
}

const fromMock = supabase.from as unknown as ReturnType<typeof vi.fn>;

function unit(overrides: Record<string, unknown> = {}) {
  return {
    id: '11111111-1111-1111-1111-111111111111',
    projectId: '22222222-2222-2222-2222-222222222222',
    revision: 3,
    orderNumber: 'ORD-1',
    posNumber: '1',
    type: 'window',
    overallWidth: 1200,
    overallHeight: 1400,
    components: [],
    hardware: [],
    glazing: {},
    grid: { rows: 1, cols: 1, cells: [{ id: '0-0', row: 0, col: 0, type: 'fixed' }] },
    positionMeta: {},
    systemPackId: 'rock60',
    status: 'design',
    quantity: 1,
    ...overrides,
  } as never;
}

const expected = {
  positionId: '11111111-1111-1111-1111-111111111111',
  projectId: '22222222-2222-2222-2222-222222222222',
  revision: 3,
};

describe('fabricatorClientV2.savePose update path (identity integrity)', () => {
  beforeEach(() => {
    fromMock.mockReset();
  });

  it('requires an explicit mode', async () => {
    await expect(
      fabricatorClientV2.savePose(unit(), 'u1'),
    ).rejects.toThrow(/explicit mode/);
  });

  it('rejects an invalid expected revision (no silent 0 substitution)', async () => {
    await expect(
      fabricatorClientV2.savePose(unit(), 'u1', {
        mode: 'update',
        expected: { ...expected, revision: 0 },
      }),
    ).rejects.toThrow(/Invalid expected revision/);
    expect(fromMock).not.toHaveBeenCalled();
  });

  it('rejects a conflicting submitted position id before writing', async () => {
    await expect(
      fabricatorClientV2.savePose(unit({ id: '99999999-9999-9999-9999-999999999999' }), 'u1', {
        mode: 'update',
        expected,
      }),
    ).rejects.toBeInstanceOf(PoseConflictError);
    expect(fromMock).not.toHaveBeenCalled();
  });

  it('rejects a conflicting submitted parent id before writing', async () => {
    await expect(
      fabricatorClientV2.savePose(unit({ projectId: '88888888-8888-8888-8888-888888888888' }), 'u1', {
        mode: 'update',
        expected,
      }),
    ).rejects.toBeInstanceOf(PoseConflictError);
    expect(fromMock).not.toHaveBeenCalled();
  });

  it('fails (never creates) when the update matches zero rows', async () => {
    const existingChain = makeChain(() => ({ data: null, error: null }));
    const updateChain = makeChain(() => ({ data: [], error: null }));
    fromMock.mockImplementation(() => (fromMock.mock.calls.length === 1 ? existingChain : updateChain));

    await expect(
      fabricatorClientV2.savePose(unit(), 'u1', { mode: 'update', expected }),
    ).rejects.toBeInstanceOf(PoseConflictError);

    const insertCalls = updateChain.calls.filter(([op]) => op === 'insert');
    expect(insertCalls).toHaveLength(0);
  });

  it('updates with atomic predicates, excludes identity columns from payload, and returns the new revision', async () => {
    const existingChain = makeChain(() => ({ data: null, error: null }));
    const updateChain = makeChain(() => ({ data: [{ qc_revision: 4 }], error: null }));
    fromMock.mockImplementation(() => (fromMock.mock.calls.length === 1 ? existingChain : updateChain));

    const result = await fabricatorClientV2.savePose(unit(), 'u1', { mode: 'update', expected });

    expect(result.projectId).toBe(expected.projectId);
    expect(result.poseId).toBe(expected.positionId);
    expect(result.revision).toBe(4);
    expect(result.content).toBeDefined();

    const updateOp = updateChain.calls.find(([op]) => op === 'update') as [string, Record<string, unknown>];
    const payload = updateOp[1];
    expect(payload).not.toHaveProperty('project_id');
    expect(payload).not.toHaveProperty('owner_user_id');
    expect(payload).not.toHaveProperty('id');
    expect(payload).not.toHaveProperty('qc_revision');

    const eqs = updateChain.calls.filter(([op]) => op === 'eq').map(([, c, v]) => [c, v]);
    expect(eqs).toContainEqual(['id', expected.positionId]);
    expect(eqs).toContainEqual(['owner_user_id', 'u1']);
    expect(eqs).toContainEqual(['qc_revision', expected.revision]);
    expect(eqs).toContainEqual(['project_id', expected.projectId]);
  });

  it('uses .is for a null parent', async () => {
    const existingChain = makeChain(() => ({ data: null, error: null }));
    const updateChain = makeChain(() => ({ data: [{ qc_revision: 4 }], error: null }));
    fromMock.mockImplementation(() => (fromMock.mock.calls.length === 1 ? existingChain : updateChain));

    await fabricatorClientV2.savePose(unit({ projectId: null }), 'u1', {
      mode: 'update',
      expected: { ...expected, projectId: null },
    });

    const isCalls = updateChain.calls.filter(([op]) => op === 'is').map(([, c, v]) => [c, v]);
    expect(isCalls).toContainEqual(['project_id', null]);
  });
});
