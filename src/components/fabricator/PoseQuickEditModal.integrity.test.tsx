/* eslint-disable @typescript-eslint/unbound-method */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { useState, type ReactNode } from 'react';
import { supabase } from '@/lib/supabase';
import { fabricatorClientV2 } from '@/lib/supabase/fabricatorClientV2';
import type { WindowUnit } from '@/types/fabricator';
import { PoseQuickEditModal } from './PoseQuickEditModal';

vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('@/lib/supabase', () => ({ supabase: { auth: { getUser: vi.fn() } } }));
vi.mock('@/lib/supabase/fabricatorClientV2', () => ({
  fabricatorClientV2: { savePose: vi.fn() },
  mapPositionRowToWindowUnit: vi.fn(() => null),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const savePoseMock = fabricatorClientV2.savePose as unknown as ReturnType<typeof vi.fn>;
const getUserMock = supabase.auth.getUser as unknown as ReturnType<typeof vi.fn>;

function pose(revision: number, overrides: Partial<WindowUnit> = {}): WindowUnit {
  return {
    id: 'posA',
    projectId: 'projA',
    revision,
    posNumber: '1',
    orderNumber: 'ORD-1',
    overallWidth: 1200,
    overallHeight: 1400,
    status: 'design',
    quantity: 1,
    color: '#fff',
    systemPackId: 'rock60',
    glazing: {},
    positionMeta: {},
    components: [],
    hardware: [],
    ...overrides,
  } as unknown as WindowUnit;
}

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}
    >
      {children}
    </QueryClientProvider>
  );
}

function ParentPoseEditor({ initial }: { initial: WindowUnit }) {
  const [unit, setUnit] = useState(initial);
  const [open, setOpen] = useState(true);
  return (
    <div>
      <div data-testid="parent-revision">{unit.revision}</div>
      <div data-testid="parent-quantity">{unit.quantity}</div>
      <button type="button" onClick={() => setOpen(true)}>Open editor</button>
      <PoseQuickEditModal pose={unit} open={open} onOpenChange={setOpen} onSaved={setUnit} />
    </div>
  );
}

describe('PoseQuickEditModal save path (parent integration)', () => {
  beforeEach(() => {
    savePoseMock.mockReset();
    getUserMock.mockReset();
    getUserMock.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null });
  });

  it('propagates the acknowledged revision through onSaved for a second save without refresh', async () => {
    savePoseMock
      .mockResolvedValueOnce({
        projectId: 'projA',
        poseId: 'posA',
        revision: 4,
        content: { quantity: 1, status: 'design', window_unit: { id: 'posA' } },
      })
      .mockResolvedValueOnce({
        projectId: 'projA',
        poseId: 'posA',
        revision: 5,
        content: { quantity: 1, status: 'design', window_unit: { id: 'posA' } },
      });

    render(<ParentPoseEditor initial={pose(3)} />, { wrapper });

    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => expect(savePoseMock).toHaveBeenCalledTimes(1));
    expect(savePoseMock.mock.calls[0][2].expected.revision).toBe(3);
    await waitFor(() => expect(screen.getByTestId('parent-revision')).toHaveTextContent('4'));

    fireEvent.click(screen.getByRole('button', { name: 'Open editor' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => expect(savePoseMock).toHaveBeenCalledTimes(2));
    expect(savePoseMock.mock.calls[1][2].expected.revision).toBe(4);
    await waitFor(() => expect(screen.getByTestId('parent-revision')).toHaveTextContent('5'));
  });

  it('keeps newer local form edits after an in-flight save acknowledges a prior revision', async () => {
    let resolve!: (v: unknown) => void;
    savePoseMock.mockImplementation(() => new Promise((r) => { resolve = r; }));

    render(<ParentPoseEditor initial={pose(3, { quantity: 1 })} />, { wrapper });

    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => expect(savePoseMock).toHaveBeenCalledTimes(1));

    const quantityInput = screen.getByDisplayValue('1');
    fireEvent.change(quantityInput, { target: { value: '7' } });
    expect(screen.getByDisplayValue('7')).toBeTruthy();

    await act(async () => {
      resolve({
        projectId: 'projA',
        poseId: 'posA',
        revision: 4,
        content: { quantity: 1, status: 'design', window_unit: { id: 'posA', quantity: 1 } },
      });
      await Promise.resolve();
    });

    await waitFor(() => expect(screen.getByTestId('parent-revision')).toHaveTextContent('4'));
    // Local edit survived; modal stays open and form is not reset to saved quantity 1.
    expect(screen.getByDisplayValue('7')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save Changes' })).toBeTruthy();
  });
});
