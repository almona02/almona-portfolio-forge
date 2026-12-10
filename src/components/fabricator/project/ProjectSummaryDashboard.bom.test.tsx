import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WindowUnit } from '@/types/fabricator';
import { ProjectSummaryDashboard } from './ProjectSummaryDashboard';

const mocks = vi.hoisted(() => ({
  generate: vi.fn(),
  save: vi.fn(),
  upsert: vi.fn().mockResolvedValue({}),
  resolveLedger: vi.fn(),
  packs: [{ meta: { id: 'owned-pack' } }],
}));
vi.mock('@/hooks/fabricator/useEngineeringSystemPacks', () => ({ useEngineeringSystemPacks: () => mocks.packs }));
vi.mock('@/hooks/useFabricatorQueries', () => ({ useDeletePose: () => ({}), useUpsertPose: () => ({ mutateAsync: mocks.upsert }), useUpdateProject: () => ({ mutate: mocks.save }) }));
vi.mock('@/components/fabricator/project/PoseLayoutPreview', () => ({ PoseLayoutPreview: () => null }));
vi.mock('@/pages/fabricator/workflow/MeasuringPage', () => ({ nextPoseNumber: () => '2' }));
vi.mock('@/lib/fabricator/PresetAwareBOMGenerator', () => ({ PresetAwareBOMGenerator: class { generateCompleteBOM = mocks.generate; } }));
vi.mock('@/lib/fabricator/bom/ledgerParity', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/fabricator/bom/ledgerParity')>(),
  resolveExpectedDesignLedger: (...args: unknown[]) => mocks.resolveLedger(...args),
}));

const pose = {
  id: 'pose',
  projectId: 'project',
  revision: 1,
  systemPackId: 'owned-pack',
  quantity: 1,
  overallWidth: 1200,
  overallHeight: 1400,
  grid: { rows: 1, cols: 1, cells: [{ id: 'cell', row: 0, col: 0, type: 'fixed' }] },
} as WindowUnit;
function renderProject(positions: WindowUnit[]) {
  render(<MemoryRouter><ProjectSummaryDashboard projectId="project" projectMeta={undefined} positions={positions} onOpenStudio={() => {}} /></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: 'Aggregate Project BOM' }));
}

describe('project BOM failures', () => {
  beforeEach(() => {
    mocks.generate.mockReset();
    mocks.save.mockReset();
    mocks.upsert.mockReset().mockResolvedValue({});
    mocks.resolveLedger.mockReset().mockResolvedValue([
      { id: 'frame', type: 'frame', profile: { id: 'FRAME' },
        cuttingLengths: [1200, 1400, 1200, 1400], angles: [45, 45, 45, 45] },
    ]);
  });
  it('restores a saved BOM after remount and invalidates changed quantities', async () => {
    const view = render(<MemoryRouter><ProjectSummaryDashboard projectId="project" projectMeta={{ id: 'project' }} positions={[pose]} onOpenStudio={() => {}} /></MemoryRouter>);
    mocks.generate.mockResolvedValueOnce({ qualification: { requiredPieceCount: 4, generatedPieceCount: 4 },
      profiles: [{ cuttingLengths: [1200, 1200, 1400, 1400] }], hardware: [], glazing: [], accessories: [],
      cost: { materialCost: 100, hardwareCost: 0, glazingCost: 0, accessoriesCost: 0, laborCost: 0 } });
    fireEvent.click(screen.getByRole('button', { name: 'Aggregate Project BOM' }));
    await waitFor(() => expect(screen.getByText('Project estimate total')).toBeVisible());
    const meta = mocks.save.mock.calls.at(-1)![0].updates.meta;
    view.unmount();
    const restored = render(<MemoryRouter><ProjectSummaryDashboard projectId="project" projectMeta={{ id: 'project', meta }} positions={[pose]} onOpenStudio={() => {}} /></MemoryRouter>);
    expect(screen.getByText('Project estimate total')).toBeVisible();
    restored.rerender(<MemoryRouter><ProjectSummaryDashboard projectId="project" projectMeta={{ id: 'project', meta }} positions={[{ ...pose, quantity: 3 }]} onOpenStudio={() => {}} /></MemoryRouter>);
    expect(screen.queryByText('Project estimate total')).toBeNull();
  });
  it('distinguishes ten positions from eighteen units and totals 30.24 square metres', () => {
    const positions = Array.from({ length: 10 }, (_, index) => ({ ...pose, id: String(index), posNumber: String(index + 1), quantity: index < 8 ? 2 : 1 }));
    render(<MemoryRouter><ProjectSummaryDashboard projectId="project" projectMeta={undefined} positions={positions} onOpenStudio={() => {}} /></MemoryRouter>);
    expect(screen.getByText('18')).toBeVisible();
    expect(screen.getByText('30.24 m²')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Positions (10)' })).toBeVisible();
  });
  it('saves quantity without discarding the design grid or system pack', async () => {
    render(<MemoryRouter><ProjectSummaryDashboard projectId="project" projectMeta={undefined} positions={[{ ...pose, posNumber: '1' }]} onOpenStudio={() => {}} /></MemoryRouter>);
    const input = screen.getByRole('spinbutton', { name: 'Quantity for pose 1' });
    fireEvent.change(input, { target: { value: '2' } });
    fireEvent.blur(input);
    await waitFor(() => expect(mocks.upsert).toHaveBeenCalled());
    const write = mocks.upsert.mock.calls.at(-1)![0];
    expect(write.mode).toBe('update');
    expect(write.expected).toEqual({ positionId: 'pose', projectId: 'project', revision: 1 });
    expect(write.windowUnit.quantity).toBe(2);
    expect(write.windowUnit.systemPackId).toBe('owned-pack');
    expect(write.grid).toEqual(pose.grid);
  });
  it('shows the owner pack failure and no zero-cost total when all positions fail', async () => {
    renderProject([{ ...pose, systemPackId: 'missing' }]);
    await waitFor(() => expect(screen.getByText(/Partial estimate only/)).toBeVisible());
    expect(screen.getByText('Saved system pack is unavailable to the signed-in owner.')).toBeVisible();
    expect(screen.queryByText(/Project estimate total|Partial estimate subtotal|Estimated Cost Breakdown|0 EGP/)).toBeNull();
  });
  it('rejects a returned BOM with missing profile pieces rather than counting it resolved', async () => {
    mocks.generate.mockResolvedValueOnce({ qualification: { requiredPieceCount: 5, generatedPieceCount: 4 } });
    renderProject([pose]);
    await waitFor(() => expect(screen.getByText(/Incomplete profile ledger: 4\/5/)).toBeVisible());
    expect(screen.getByText(/0\/1 positions/)).toBeVisible();
    expect(screen.queryByText('Project estimate total')).toBeNull();
  });
  it('saves the failure audit as estimate-only data and preserves existing project metadata', async () => {
    render(<MemoryRouter><ProjectSummaryDashboard projectId="project" projectMeta={{ id: 'project', meta: { customerReference: 'retained' } }} positions={[{ ...pose, systemPackId: 'missing' }]} onOpenStudio={() => {}} /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Aggregate Project BOM' }));
    await waitFor(() => expect(mocks.save).toHaveBeenCalled());
    const snapshot = mocks.save.mock.calls.at(-1)![0].updates.meta;
    expect(snapshot.customerReference).toBe('retained');
    expect(snapshot.bom_estimate.manufacturingEligible).toBe(false);
    expect(snapshot.bom_estimate.isPartialEstimate).toBe(true);
    expect(snapshot.bom_estimate.positionBOMs).toEqual([]);
    expect(snapshot.bom_estimate.failures).toHaveLength(1);
  });

  it('prices the canonical ledger without modifying an empty saved pose', async () => {
    const designLedger = [
      { id: 'frame', type: 'frame', profile: { id: 'FRAME' }, angles: [45, 45, 45, 45], cuttingLengths: [1200, 1400, 1200, 1400] },
    ];
    mocks.resolveLedger.mockResolvedValueOnce(designLedger);
    mocks.generate.mockResolvedValueOnce({
      qualification: { requiredPieceCount: 4, generatedPieceCount: 4 },
      profiles: [{ cuttingLengths: [1200, 1200, 1400, 1400] }],
      hardware: [],
      glazing: [],
      accessories: [],
      cost: { materialCost: 100, hardwareCost: 0, glazingCost: 0, accessoriesCost: 0, laborCost: 0 },
    });
    render(<MemoryRouter><ProjectSummaryDashboard projectId="project" projectMeta={{ id: 'project' }} positions={[{ ...pose, components: [] }]} onOpenStudio={() => {}} /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Aggregate Project BOM' }));
    await waitFor(() => expect(screen.getByText('Project estimate total')).toBeVisible());
    expect(mocks.upsert).not.toHaveBeenCalled();
    expect(mocks.generate.mock.calls[0][0].components).toEqual(designLedger);
  });

  it('does not overwrite a pose whose saved cut ledger already matches the expected multiset', async () => {
    mocks.upsert.mockClear();
    mocks.resolveLedger.mockClear();
    const saved = [{ id: 'frame', type: 'frame', profile: { id: 'FRAME' }, angles: [45, 45, 45, 45], cuttingLengths: [1200, 1400, 1200, 1400] }];
    mocks.resolveLedger.mockResolvedValueOnce(saved);
    mocks.generate.mockResolvedValueOnce({
      qualification: { requiredPieceCount: 4, generatedPieceCount: 4 },
      profiles: [{ cuttingLengths: [1200, 1200, 1400, 1400] }],
      hardware: [],
      glazing: [],
      accessories: [],
      cost: { materialCost: 100, hardwareCost: 0, glazingCost: 0, accessoriesCost: 0, laborCost: 0 },
    });
    render(<MemoryRouter><ProjectSummaryDashboard projectId="project" projectMeta={{ id: 'project' }} positions={[{ ...pose, components: saved as never }]} onOpenStudio={() => {}} /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Aggregate Project BOM' }));
    await waitFor(() => expect(screen.getByText('Project estimate total')).toBeVisible());
    expect(mocks.resolveLedger).toHaveBeenCalled();
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it('rejects same-count saved-cut drift without pricing or changing the pose', async () => {
    renderProject([{ ...pose, components: [{ id: 'frame', type: 'frame', profile: { id: 'FRAME' }, cuttingLengths: [1217, 1400, 1200, 1400], angles: [45, 45, 45, 45] }] } as WindowUnit]);
    await waitFor(() => expect(screen.getByText(/Saved cuts differ from the design/)).toBeVisible());
    expect(mocks.generate).not.toHaveBeenCalled();
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it('cancels pricing and publication when quantities change during ledger resolution', async () => {
    let resolve!: (value: unknown) => void;
    mocks.resolveLedger.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    const view = render(<MemoryRouter><ProjectSummaryDashboard projectId="project" projectMeta={undefined} positions={[pose]} onOpenStudio={() => {}} /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Aggregate Project BOM' }));
    await waitFor(() => expect(mocks.resolveLedger).toHaveBeenCalled());
    view.rerender(<MemoryRouter><ProjectSummaryDashboard projectId="project" projectMeta={undefined} positions={[{ ...pose, quantity: 2 }]} onOpenStudio={() => {}} /></MemoryRouter>);
    resolve([]);
    await new Promise(done => setTimeout(done, 0));
    expect(mocks.generate).not.toHaveBeenCalled();
    expect(mocks.upsert).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
  });});
