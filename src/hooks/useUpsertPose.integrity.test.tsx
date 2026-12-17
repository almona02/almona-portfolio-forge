/* eslint-disable @typescript-eslint/unbound-method, @typescript-eslint/no-misused-promises, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-assignment */
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi, beforeEach } from 'vitest';

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'u1' } }),
}));
vi.mock('@/lib/supabase', () => ({
  supabase: { auth: { getUser: vi.fn() } },
}));
vi.mock('@/lib/supabase/fabricatorClientV2', () => ({
  fabricatorClientV2: { savePose: vi.fn() },
  mapPositionRowToWindowUnit: vi.fn(() => null),
}));

import { supabase } from '@/lib/supabase';
import { fabricatorClientV2 } from '@/lib/supabase/fabricatorClientV2';
import { useUpsertPose } from './useFabricatorQueries';
import { useWorkflowStore } from '@/store/workflowStore';

const savePoseMock = fabricatorClientV2.savePose as unknown as ReturnType<typeof vi.fn>;
const getUserMock = supabase.auth.getUser as unknown as ReturnType<typeof vi.fn>;

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((res) => { resolve = res; });
  return { promise, resolve };
}

const identity = (revision: number) => ({ ownerUserId: 'u1', projectId: 'projA', positionId: 'posA', source: 'v2' as const, revision });

function project(overrides: Record<string, unknown> = {}) {
  return {
    id: 'posA',
    projectId: 'projA',
    revision: 3,
    overallWidth: 1200,
    overallHeight: 1400,
    type: 'window',
    systemPackId: 'rock60',
    color: '#fff',
    glazing: {},
    grid: { rows: 1, cols: 1, cells: [{ id: '0-0', row: 0, col: 0, type: 'fixed' }] },
    components: [],
    hardware: [],
    positionMeta: {},
    quantity: 1,
    status: 'design',
    ...overrides,
  } as never;
}

const payload = (revision: number) => ({
  mode: 'update' as const,
  expected: { positionId: 'posA', projectId: 'projA', revision },
  windowUnit: project({ revision }),
});

function makeClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
}

describe('useUpsertPose acknowledgement integrity', () => {
  beforeEach(() => {
    savePoseMock.mockReset();
    getUserMock.mockReset();
    useWorkflowStore.getState().clearWorkflow();
    getUserMock.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null });
  });

  it('preserves edits made during an in-flight save and keeps them dirty', async () => {
    useWorkflowStore.getState().hydrateAuthoritativePosition(identity(3), project());
    // Submit-time dirtying edit (bumps editGeneration) before the save is issued.
    useWorkflowStore.getState().setDesignData(project({ overallWidth: 1250 }));

    const d = deferred<{ projectId: string | null; poseId: string; revision: number; content: Record<string, unknown> }>();
    savePoseMock.mockReturnValue(d.promise);

    const client = makeClient();
    const { result } = renderHook(() => useUpsertPose(), {
      wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
    });

    let mutationPromise: Promise<unknown>;
    await act(async () => {
      mutationPromise = result.current.mutateAsync(payload(3)).catch((e) => e);
      // Flush so the mutation function runs after the call-site snapshot.
      await new Promise((r) => setTimeout(r, 0));
    });

    // An edit lands while the save is in flight.
    act(() => useWorkflowStore.getState().setDesignData(project({ overallWidth: 1300 })));

    await act(async () => {
      d.resolve({ projectId: 'projA', poseId: 'posA', revision: 4, content: {} });
      await mutationPromise!;
    });

    const s = useWorkflowStore.getState();
    expect(s.currentProject?.revision).toBe(4); // acknowledged revision advanced
    expect(s.currentProject?.overallWidth).toBe(1300); // in-flight edit preserved
    expect(s.workflowDraftDirty).toBe(true); // newer edit still dirty
  });

  it('preserves edits that land immediately after mutateAsync without a timer flush', async () => {
    useWorkflowStore.getState().hydrateAuthoritativePosition(identity(3), project());
    const genBefore = useWorkflowStore.getState().editGeneration;

    const d = deferred<{ projectId: string | null; poseId: string; revision: number; content: Record<string, unknown> }>();
    savePoseMock.mockReturnValue(d.promise);

    const client = makeClient();
    const { result } = renderHook(() => useUpsertPose(), {
      wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
    });

    let mutationPromise: Promise<unknown>;
    // No setTimeout flush: edit in the same turn as scheduling the mutation.
    act(() => {
      mutationPromise = result.current.mutateAsync(payload(3)).catch((e) => e);
      useWorkflowStore.getState().setDesignData(project({ overallWidth: 7777 }));
    });

    expect(useWorkflowStore.getState().editGeneration).toBeGreaterThan(genBefore);

    await act(async () => {
      d.resolve({ projectId: 'projA', poseId: 'posA', revision: 4, content: { overall_width_mm: 1200 } });
      await mutationPromise!;
    });

    const s = useWorkflowStore.getState();
    expect(s.currentProject?.overallWidth).toBe(7777);
    expect(s.workflowDraftDirty).toBe(true);
    // Revision may advance (same session, newer generation) without clearing dirty.
    expect(s.currentProject?.revision).toBe(4);
  });

  it('advances server caches after A→B→A without stamping or replacing the reopened dirty draft', async () => {
    useWorkflowStore.getState().hydrateAuthoritativePosition(identity(3), project());
    useWorkflowStore.getState().setDesignData(project());

    const d = deferred<{ projectId: string | null; poseId: string; revision: number; content: Record<string, unknown> }>();
    savePoseMock.mockReturnValue(d.promise);

    const client = makeClient();
    client.setQueryData(['fabricator', 'v2', 'positions', 'projA', 'u1'], [
      { id: 'posA', qc_revision: 3, overall_width_mm: 1200, project_id: 'projA', owner_user_id: 'u1' },
    ]);

    const { result } = renderHook(() => useUpsertPose(), {
      wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
    });

    let mutationPromise: Promise<unknown>;
    await act(async () => {
      mutationPromise = result.current.mutateAsync(payload(3)).catch((e) => e);
      await new Promise((r) => setTimeout(r, 0));
    });

    // A→B→A reopen, then a local edit on the new session.
    act(() => useWorkflowStore.getState().hydrateAuthoritativePosition(
      { ownerUserId: 'u1', projectId: 'projB', positionId: 'posB', source: 'v2' as const, revision: 1 },
      project({ id: 'posB', projectId: 'projB', revision: 1 }),
    ));
    act(() => useWorkflowStore.getState().hydrateAuthoritativePosition(identity(3), project()));
    act(() => useWorkflowStore.getState().setDesignData(project({ overallWidth: 7777 })));

    await act(async () => {
      d.resolve({
        projectId: 'projA',
        poseId: 'posA',
        revision: 4,
        content: { overall_width_mm: 9999, window_unit: { id: 'posA', overallWidth: 9999 } },
      });
      await mutationPromise!;
    });

    const s = useWorkflowStore.getState();
    // Draft must keep reopened-session content and must NOT inherit revision 4.
    expect(s.workflowIdentity?.revision).toBe(3);
    expect(s.currentProject?.revision).toBe(3);
    expect(s.currentProject?.overallWidth).toBe(7777);
    expect(s.workflowDraftDirty).toBe(true);

    // Server cache still advances monotonically with the committed write payload.
    const rows = client.getQueryData(['fabricator', 'v2', 'positions', 'projA', 'u1']) as Array<{
      qc_revision: number; overall_width_mm: number;
    }>;
    expect(rows[0].qc_revision).toBe(4);
    expect(rows[0].overall_width_mm).toBe(9999);

    // Harmful downstream previously: authoritative hydrate at rev 4 would replace the draft.
    act(() => useWorkflowStore.getState().hydrateAuthoritativePosition(
      identity(4),
      project({ revision: 4, overallWidth: 9999 }),
    ));
    const afterHydrate = useWorkflowStore.getState();
    expect(afterHydrate.currentProject?.overallWidth).toBe(7777);
    expect(afterHydrate.currentProject?.revision).toBe(3);
    expect(afterHydrate.workflowDraftDirty).toBe(true);
  });

  it('does not acknowledge after navigating to another position', async () => {
    useWorkflowStore.getState().hydrateAuthoritativePosition(identity(3), project());
    useWorkflowStore.getState().setDesignData(project());

    const d = deferred<{ projectId: string | null; poseId: string; revision: number; content: Record<string, unknown> }>();
    savePoseMock.mockReturnValue(d.promise);

    const client = makeClient();
    const { result } = renderHook(() => useUpsertPose(), {
      wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
    });

    let mutationPromise: Promise<unknown>;
    act(() => {
      mutationPromise = result.current.mutateAsync(payload(3)).catch((e) => e);
    });

    // Navigate to position B while the save is in flight.
    act(() => useWorkflowStore.getState().alignShellProject(project({ id: 'posB', projectId: 'projB', revision: 1 })));

    await act(async () => {
      d.resolve({ projectId: 'projA', poseId: 'posA', revision: 4, content: {} });
      await mutationPromise!;
    });

    const s = useWorkflowStore.getState();
    expect(s.currentProject?.id).toBe('posB');
    expect(s.currentProject?.revision).toBe(1); // untouched by stale ack
  });

  it('prevents acknowledgement after an account change', async () => {
    useWorkflowStore.getState().hydrateAuthoritativePosition(identity(3), project());
    useWorkflowStore.getState().setDesignData(project());

    const d = deferred<{ projectId: string | null; poseId: string; revision: number; content: Record<string, unknown> }>();
    savePoseMock.mockReturnValue(d.promise);
    // Server reports a different authenticated owner than the submit-time user.
    getUserMock.mockResolvedValue({ data: { user: { id: 'u2' } }, error: null });

    const client = makeClient();
    const { result } = renderHook(() => useUpsertPose(), {
      wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
    });

    let mutationPromise: Promise<unknown>;
    act(() => {
      mutationPromise = result.current.mutateAsync(payload(3)).catch((e) => e);
    });

    await act(async () => {
      d.resolve({ projectId: 'projA', poseId: 'posA', revision: 4, content: {} });
      await mutationPromise!;
    });

    const s = useWorkflowStore.getState();
    expect(s.workflowIdentity?.revision).toBe(3); // ack skipped
    expect(s.currentProject?.revision).toBe(3);
  });

  it('does not decrease the revision when an older response arrives after newer hydration', async () => {
    useWorkflowStore.getState().hydrateAuthoritativePosition(identity(3), project());

    const d = deferred<{ projectId: string | null; poseId: string; revision: number; content: Record<string, unknown> }>();
    savePoseMock.mockReturnValue(d.promise);

    const client = makeClient();
    const { result } = renderHook(() => useUpsertPose(), {
      wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
    });

    let mutationPromise: Promise<unknown>;
    act(() => {
      mutationPromise = result.current.mutateAsync(payload(3)).catch((e) => e);
    });

    // Clean re-hydration to a newer revision (new editing session) before the older response returns.
    // A dirty draft would be preserved instead; this case asserts session-guarded ack against a
    // successfully installed newer baseline.
    act(() => useWorkflowStore.getState().hydrateAuthoritativePosition(identity(5), project({ revision: 5 })));

    await act(async () => {
      d.resolve({ projectId: 'projA', poseId: 'posA', revision: 4, content: {} }); // stale (older than 5)
      await mutationPromise!;
    });

    const s = useWorkflowStore.getState();
    expect(s.workflowIdentity?.revision).toBe(5); // not decreased to 4
    expect(s.currentProject?.revision).toBe(5);
  });

  it('does not advance a new session from an old response whose revision exceeds the fresh hydration (A→B→A)', async () => {
    useWorkflowStore.getState().hydrateAuthoritativePosition(identity(3), project());
    useWorkflowStore.getState().setDesignData(project());

    const d = deferred<{ projectId: string | null; poseId: string; revision: number; content: Record<string, unknown> }>();
    savePoseMock.mockReturnValue(d.promise);

    const client = makeClient();
    const { result } = renderHook(() => useUpsertPose(), {
      wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
    });

    let mutationPromise: Promise<unknown>;
    await act(async () => {
      mutationPromise = result.current.mutateAsync(payload(3)).catch((e) => e);
      await new Promise((r) => setTimeout(r, 0));
    });

    // Navigate A→B→A: hydrate B (new session, clears the A draft), then re-hydrate A.
    act(() => useWorkflowStore.getState().hydrateAuthoritativePosition(
      { ownerUserId: 'u1', projectId: 'projB', positionId: 'posB', source: 'v2' as const, revision: 1 },
      project({ id: 'posB', projectId: 'projB', revision: 1 }),
    ));
    act(() => useWorkflowStore.getState().hydrateAuthoritativePosition(identity(3), project()));

    // Old response (rev 4) exceeds the freshly hydrated rev 3.
    await act(async () => {
      d.resolve({ projectId: 'projA', poseId: 'posA', revision: 4, content: {} });
      await mutationPromise!;
    });

    const s = useWorkflowStore.getState();
    expect(s.workflowIdentity?.revision).toBe(3); // NOT advanced to 4
    expect(s.currentProject?.revision).toBe(3);
  });

  it('advances the positions query cache with the canonical persisted content and revision', async () => {
    useWorkflowStore.getState().hydrateAuthoritativePosition(identity(3), project());
    useWorkflowStore.getState().setDesignData(project());

    // Canonical persisted content (resolved grid + merged preset) differs from the
    // raw submitted unit (1x1 grid, no preset) — the cache must reflect the write.
    savePoseMock.mockResolvedValue({
      projectId: 'projA',
      poseId: 'posA',
      revision: 4,
      content: {
        overall_width_mm: 1200,
        overall_height_mm: 1400,
        grid: { rows: 2, cols: 2, cells: [] },
        selected_preset: 'merged-preset',
        components: [],
        window_unit: { id: 'posA', overallWidth: 1200, overallHeight: 1400, grid: { rows: 1, cols: 1 }, presetId: undefined },
      },
    });

    const client = makeClient();
    client.setQueryData(['fabricator', 'v2', 'positions', 'all', 'u1'], [
      { id: 'posA', qc_revision: 3, overall_width_mm: 999, grid: { rows: 1, cols: 1 }, selected_preset: null, project_id: 'projA', owner_user_id: 'u1' },
    ]);

    const { result } = renderHook(() => useUpsertPose(), {
      wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
    });

    await act(async () => {
      await result.current.mutateAsync(payload(3));
    });

    const rows = client.getQueryData(['fabricator', 'v2', 'positions', 'all', 'u1']) as Array<{
      id: string; qc_revision: number; overall_width_mm: number; grid: { rows: number; cols: number }; selected_preset: string | null;
    }>;
    expect(rows?.[0]?.qc_revision).toBe(4);
    expect(rows?.[0]?.overall_width_mm).toBe(1200); // canonical content, not stale 999
    expect(rows?.[0]?.grid?.rows).toBe(2);           // resolved grid, not submitted 1x1
    expect(rows?.[0]?.selected_preset).toBe('merged-preset'); // merged preset, not submitted
  });

  it('does not overwrite newer cached content with a delayed older save response', async () => {
    useWorkflowStore.getState().hydrateAuthoritativePosition(identity(3), project());
    useWorkflowStore.getState().setDesignData(project());

    savePoseMock.mockResolvedValue({
      projectId: 'projA',
      poseId: 'posA',
      revision: 4,
      content: { overall_width_mm: 1111, window_unit: { id: 'posA' } },
    });

    const client = makeClient();
    // Cache is already at revision 5 with its own content.
    client.setQueryData(['fabricator', 'v2', 'positions', 'all', 'u1'], [
      { id: 'posA', qc_revision: 5, overall_width_mm: 5555, project_id: 'projA', owner_user_id: 'u1' },
    ]);

    const { result } = renderHook(() => useUpsertPose(), {
      wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
    });

    await act(async () => {
      await result.current.mutateAsync(payload(3));
    });

    const rows = client.getQueryData(['fabricator', 'v2', 'positions', 'all', 'u1']) as Array<{ id: string; qc_revision: number; overall_width_mm: number }>;
    expect(rows?.[0]?.qc_revision).toBe(5);        // newer revision preserved
    expect(rows?.[0]?.overall_width_mm).toBe(5555); // newer content preserved
  });

  it('does not invalidate an in-flight save on a routine same-revision refetch', async () => {
    useWorkflowStore.getState().hydrateAuthoritativePosition(identity(3), project());
    useWorkflowStore.getState().setDesignData(project());

    const d = deferred<{ projectId: string | null; poseId: string; revision: number; content: Record<string, unknown> }>();
    savePoseMock.mockReturnValue(d.promise);

    const client = makeClient();
    const { result } = renderHook(() => useUpsertPose(), {
      wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
    });

    let mutationPromise: Promise<unknown>;
    await act(async () => {
      mutationPromise = result.current.mutateAsync(payload(3)).catch((e) => e);
      await new Promise((r) => setTimeout(r, 0));
    });

    // Routine same-revision refetch while the store is dirty: hydrate early-returns,
    // so the editing session is unchanged and the ack should still apply.
    act(() => useWorkflowStore.getState().hydrateAuthoritativePosition(identity(3), project()));

    await act(async () => {
      d.resolve({ projectId: 'projA', poseId: 'posA', revision: 4, content: {} });
      await mutationPromise!;
    });

    const s = useWorkflowStore.getState();
    expect(s.workflowIdentity?.revision).toBe(4); // ack applied
    expect(s.currentProject?.revision).toBe(4);
  });
});
