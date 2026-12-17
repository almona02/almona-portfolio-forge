/**
 * FP-029 / F07 — ValidationGate must block the outlet when step validation fails.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PoseWorkflowLayout from '@/layouts/studio/PoseWorkflowLayout';

const mocks = vi.hoisted(() => ({
  dispatch: vi.fn(),
  hydrated: true,
  position: { id: 'pose', revision: 4 },
  bom: null as unknown,
  optimizationResult: null as unknown,
  currentProject: { id: 'pose', components: [] } as unknown,
  measurementData: null as unknown,
}));

vi.mock('@/hooks/useFabricatorQueries', () => ({
  useAuthoritativePosition: () => ({
    data: { position: mocks.position },
    isLoading: false,
    error: null,
    isHydrated: mocks.hydrated,
  }),
}));
vi.mock('@/context/FabricatorWorkspaceContext', () => ({
  useFabricatorWorkspace: () => ({ dispatch: mocks.dispatch }),
}));
vi.mock('@/components/fabricator/SavePoseActions', () => ({ SavePoseActions: () => null }));
vi.mock('@/store/workflowStore', () => ({
  useWorkflowStore: () => ({
    currentProject: mocks.currentProject,
    measurementData: mocks.measurementData,
    bom: mocks.bom,
    optimizationResult: mocks.optimizationResult,
  }),
}));
vi.mock('react-router-dom', () => ({
  useParams: () => ({ projectId: 'project', poseId: 'pose' }),
  useLocation: () => ({ pathname: '/projects/project/positions/pose/commercial' }),
  Outlet: () => <div data-testid="workflow-outlet">outlet</div>,
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.hydrated = true;
  mocks.optimizationResult = null;
  mocks.bom = null;
});
afterEach(cleanup);

describe('ValidationGate outlet block (F07)', () => {
  it('blocks the commercial outlet when optimization is missing', () => {
    render(<PoseWorkflowLayout />);
    expect(screen.getByTestId('workflow-validation-blocked-outlet')).toBeTruthy();
    expect(screen.queryByTestId('workflow-outlet')).toBeNull();
  });
});
