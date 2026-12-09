import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { supabase } from '@/lib/supabase';
import { fabricatorClientV2 } from '@/lib/supabase/fabricatorClientV2';
import { useProjectPositions, useUpsertPose } from './useFabricatorQueries';

vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('@/lib/supabase', () => ({ supabase: { auth: { getUser: vi.fn() } } }));

const getUserMock = supabase.auth.getUser as unknown as ReturnType<typeof vi.fn>;

function ProjectStudioSaveButton({ projectId }: { projectId: string }) {
  const units = useProjectPositions(projectId);
  const upsert = useUpsertPose();
  const save = () => {
    const unit = units[0];
    if (!unit || typeof unit.revision !== 'number' || !Number.isInteger(unit.revision) || unit.revision < 1) return;
    void upsert.mutateAsync({
      mode: 'update',
      expected: { positionId: unit.id, projectId: unit.projectId ?? null, revision: unit.revision },
      windowUnit: { ...unit, status: 'design' },
    });
  };
  return <button onClick={save}>Save unit</button>;
}

const ROW = {
  id: 'posA',
  qc_revision: 3,
  project_id: 'projA',
  owner_user_id: 'u1',
  pos_number: '1',
  overall_width_mm: 1200,
  overall_height_mm: 1400,
  type: 'window',
  grid: { rows: 1, cols: 1, cells: [{ id: '0-0', row: 0, col: 0, type: 'fixed' }] },
  components: [],
  hardware: {},
  glazing: {},
  window_unit: { overallWidth: 1200, overallHeight: 1400 },
  status: 'design',
  quantity: 1,
};

describe('Project Studio save path (useProjectPositions + useUpsertPose)', () => {
  let savePoseSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    getUserMock.mockReset();
    getUserMock.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null });
    savePoseSpy = vi.spyOn(fabricatorClientV2, 'savePose').mockResolvedValue({
      projectId: 'projA', poseId: 'posA', revision: 4, content: { window_unit: { id: 'posA' } },
    });
  });

  afterEach(() => {
    savePoseSpy.mockRestore();
  });

  it('uses the acknowledged revision from the positions cache on a second save without refresh', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    client.setQueryData(['fabricator', 'v2', 'positions', 'projA', 'u1'], [{ ...ROW }]);

    render(<ProjectStudioSaveButton projectId="projA" />, {
      wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Save unit' }));
    await waitFor(() => expect(savePoseSpy).toHaveBeenCalledTimes(1));
    expect(savePoseSpy.mock.calls[0][2].expected.revision).toBe(3);

    // The cache bump advances the positions query; the unit re-renders at rev 4.
    await waitFor(() => {
      const rows = client.getQueryData(['fabricator', 'v2', 'positions', 'projA', 'u1']) as Array<{ qc_revision: number }>;
      expect(rows[0].qc_revision).toBe(4);
    });

    fireEvent.click(screen.getByRole('button', { name: 'Save unit' }));
    await waitFor(() => expect(savePoseSpy).toHaveBeenCalledTimes(2));
    expect(savePoseSpy.mock.calls[1][2].expected.revision).toBe(4);
  });
});
