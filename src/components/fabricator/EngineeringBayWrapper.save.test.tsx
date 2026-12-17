import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  save: vi.fn(),
  navigate: vi.fn(),
  complete: vi.fn(),
  error: vi.fn(),
  project: {
    id: '22222222-2222-4222-8222-222222222222',
    projectId: '11111111-1111-4111-8111-111111111111',
    components: [],
  },
  identity: {
    ownerUserId: 'u1',
    projectId: '11111111-1111-4111-8111-111111111111',
    positionId: '22222222-2222-4222-8222-222222222222',
    source: 'v2' as const,
    revision: 3,
  },
  identityEnabled: true,
  lastComplete: null as null | ((payload: Record<string, unknown>) => Promise<unknown>),
}));

vi.mock('react-router-dom', () => ({
  useNavigate: () => mocks.navigate,
  useParams: () => ({ projectId: mocks.project.projectId, poseId: mocks.project.id }),
  Link: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('@/context/FabricatorWorkspaceContext', () => ({
  useFabricatorWorkspace: () => ({ state: {}, dispatch: vi.fn() }),
}));
vi.mock('@/hooks/useFabricatorQueries', () => ({
  useProjectPositions: () => [],
  useUpsertPose: () => ({ mutateAsync: mocks.save }),
}));
vi.mock('@/store/jobsStore', () => ({ useJobsStore: () => ({ jobs: [], setSelectedJob: vi.fn() }) }));
vi.mock('@/store/workflowStore', () => ({
  useWorkflowStore: () => ({
    currentProject: mocks.project,
    setCurrentProject: vi.fn(),
    setDesignData: vi.fn(),
    completeStep: mocks.complete,
    workflowIdentity: mocks.identityEnabled ? mocks.identity : null,
  }),
}));
vi.mock('@/lib/fabricator/catalog/CatalogResolver', () => ({ catalogProfilesOrEmpty: () => [] }));
vi.mock('@/lib/featureFlags', () => ({ FeatureFlags: {} }));
vi.mock('@/lib/supabase/fabricatorClientV2', () => ({
  isFabricatorUuid: () => true,
  persistenceErrorMessage: (error: Error) => error.message,
}));
vi.mock('sonner', () => ({ toast: { error: mocks.error } }));
vi.mock('./shell/DesignWorkspaceShell', () => ({
  DesignWorkspaceShell: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('./EngineeringBay', () => ({
  EngineeringBay: ({
    onDesignComplete,
  }: {
    onDesignComplete: (payload: Record<string, unknown>) => Promise<unknown> | void;
  }) => {
    mocks.lastComplete = (payload) => Promise.resolve(onDesignComplete(payload));
    const fire = (payload: Record<string, unknown>) => {
      // Fire-and-forget UI path (matches validate()); swallow so Vitest
      // does not treat intentional fail-closed throws as unhandled.
      void Promise.resolve(onDesignComplete(payload)).catch(() => undefined);
    };
    return (
      <>
        <button
          onClick={() =>
            fire({
              components: [],
              grid: { rows: 1 },
              systemPackId: 'custom',
              presetId: 'sliding-2s',
            })
          }
        >
          Review BOM
        </button>
        <button
          onClick={() =>
            fire({
              components: [],
              grid: { rows: 1 },
              systemPackId: 'custom',
              presetId: 'sliding-2s',
              persistOnly: true,
            })
          }
        >
          Persist Only
        </button>
      </>
    );
  },
}));

import { EngineeringBayWrapper } from './EngineeringBayWrapper';

describe('authoritative design completion', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.identityEnabled = true;
    mocks.lastComplete = null;
  });

  it('awaits persistence with expected identity and prevents duplicate saves before advancing', async () => {
    let resolve!: () => void;
    mocks.save.mockImplementation(() => new Promise<void>((done) => { resolve = done; }));
    render(<EngineeringBayWrapper />);
    fireEvent.click(screen.getByRole('button', { name: 'Review BOM' }));
    fireEvent.click(screen.getByRole('button', { name: 'Review BOM' }));
    expect(mocks.save).toHaveBeenCalledTimes(1);
    expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({
      mode: 'update',
      expected: {
        positionId: mocks.identity.positionId,
        projectId: mocks.identity.projectId,
        revision: mocks.identity.revision,
      },
      selectedPreset: 'sliding-2s',
      grid: { rows: 1 },
    }));
    expect(mocks.navigate).not.toHaveBeenCalled();
    await act(() => { resolve(); return Promise.resolve(); });
    expect(mocks.complete).toHaveBeenCalledWith('design');
    expect(mocks.navigate).toHaveBeenCalledWith(expect.stringContaining('/bom'));
  });

  it('keeps a failed save in design without completing the step', async () => {
    mocks.save.mockRejectedValue(new Error('Database unavailable'));
    render(<EngineeringBayWrapper />);
    fireEvent.click(screen.getByRole('button', { name: 'Review BOM' }));
    await waitFor(() => expect(mocks.error).toHaveBeenCalledWith('Failed to save design: Database unavailable'));
    expect(mocks.complete).not.toHaveBeenCalled();
    expect(mocks.navigate).not.toHaveBeenCalled();
  });

  it('prevents a write when authoritative identity is missing', async () => {
    mocks.identityEnabled = false;
    render(<EngineeringBayWrapper />);
    fireEvent.click(screen.getByRole('button', { name: 'Review BOM' }));
    await waitFor(() => expect(mocks.error).toHaveBeenCalledWith(
      'Cannot save design: authoritative position identity is unavailable.',
    ));
    expect(mocks.save).not.toHaveBeenCalled();
    expect(mocks.complete).not.toHaveBeenCalled();
    expect(mocks.navigate).not.toHaveBeenCalled();
  });

  it('rejects persistOnly when upsert fails so awaiters fail closed', async () => {
    mocks.save.mockRejectedValue(new Error('Database unavailable'));
    render(<EngineeringBayWrapper />);
    expect(mocks.lastComplete).toBeTruthy();
    await expect(
      mocks.lastComplete!({
        components: [],
        grid: { rows: 1 },
        systemPackId: 'custom',
        presetId: 'sliding-2s',
        persistOnly: true,
      }),
    ).rejects.toThrow('Database unavailable');
    expect(mocks.error).toHaveBeenCalledWith('Failed to save design: Database unavailable');
    expect(mocks.complete).not.toHaveBeenCalled();
    expect(mocks.navigate).not.toHaveBeenCalled();
  });

  it('rejects persistOnly when authoritative identity is missing', async () => {
    mocks.identityEnabled = false;
    render(<EngineeringBayWrapper />);
    expect(mocks.lastComplete).toBeTruthy();
    await expect(
      mocks.lastComplete!({
        components: [],
        grid: { rows: 1 },
        persistOnly: true,
      }),
    ).rejects.toThrow(/authoritative position identity/);
    expect(mocks.save).not.toHaveBeenCalled();
    expect(mocks.complete).not.toHaveBeenCalled();
    expect(mocks.navigate).not.toHaveBeenCalled();
  });

  it('resolves persistOnly after successful upsert without advancing workflow', async () => {
    mocks.save.mockResolvedValue(undefined);
    render(<EngineeringBayWrapper />);
    expect(mocks.lastComplete).toBeTruthy();
    await expect(
      mocks.lastComplete!({
        components: [],
        grid: { rows: 1 },
        systemPackId: 'custom',
        presetId: 'sliding-2s',
        persistOnly: true,
      }),
    ).resolves.toBeUndefined();
    expect(mocks.save).toHaveBeenCalledTimes(1);
    expect(mocks.complete).not.toHaveBeenCalled();
    expect(mocks.navigate).not.toHaveBeenCalled();
  });
});
