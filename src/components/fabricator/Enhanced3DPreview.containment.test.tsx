/**
 * C1 containment: Enhanced3DPreview must remain usable without
 * machine export/send affordances or misleading readiness states.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WindowUnit } from '@/types/fabricator';
import {
  Enhanced3DPreview,
  PREVIEW_MACHINE_UNAVAILABLE_AR,
  PREVIEW_MACHINE_UNAVAILABLE_EN,
} from './Enhanced3DPreview';

vi.mock('./Window3DGenerator', () => ({
  default: () => <div data-testid="window-3d-mock">3D</div>,
}));

vi.mock('@/lib/fabricator/DualOutputGenerator', () => ({
  DualOutputGenerator: class {
    generateForWindowUnit = vi.fn().mockResolvedValue({
      geometry: { frames: [] },
      fabrication: { profiles: [], hardware: [] },
      existingCutList: null,
    });
  },
}));

vi.mock('@/lib/fabricator/constraintValidator', () => ({
  ConstraintValidator: {
    validatePatternConstraints: vi.fn().mockReturnValue({
      isValid: true,
      warnings: [],
    }),
  },
}));

vi.mock('@/lib/fabricator/presetUtils', () => ({
  getPatternById: vi.fn().mockReturnValue(null),
}));

vi.mock('@/lib/fabricator/performanceOptimizer', () => ({
  PerformanceOptimizer: {
    debounce: (fn: (...args: unknown[]) => unknown) => {
      const wrapped = (...args: unknown[]) => fn(...args);
      return wrapped;
    },
    cacheGet: vi.fn().mockReturnValue(null),
    cacheSet: vi.fn(),
    optimizeMemoryUsage: vi.fn(),
    // F-W3-MOCK-1: Enhanced3DPreview calls these; missing methods caused TypeError noise.
    setIdentityScope: vi.fn(),
    getIdentityScope: vi.fn().mockReturnValue('test'),
    scopedKey: (parts: Array<string | number | null | undefined>) =>
      `test:${parts.map((p) => String(p ?? '')).join('|')}`,
  },
}));

const generateProductionFile = vi.fn();
const sendToMachine = vi.fn();

vi.mock('@/lib/machines/yilmaz', () => ({
  createYilmazDriver: vi.fn(() => ({
    machineName: 'ALM 6510',
    getModel: () => 'ALM-6510',
    generateProductionFile,
    sendToMachine,
  })),
}));

vi.mock('@/lib/machines/core', async () => {
  const actual = await vi.importActual<typeof import('@/lib/machines/core')>(
    '@/lib/machines/core'
  );
  return {
    ...actual,
    quickMachineCheck: vi.fn().mockReturnValue({
      anyCompatible: true,
      bestMachine: {
        machineModel: 'ALM 6510',
        machineName: 'ALM 6510',
        compatible: true,
        summary: 'Compatible',
        violations: [],
      },
      allResults: [
        {
          machineModel: 'ALM 6510',
          machineName: 'ALM 6510',
          compatible: true,
          summary: 'Compatible',
          violations: [],
        },
      ],
    }),
  };
});

function makePreviewUnit(): WindowUnit {
  const now = new Date('2026-01-15T12:00:00.000Z');
  return {
    id: 'preview-unit-id',
    orderNumber: 'PREV-001',
    posNumber: 'P1',
    type: 'aluminum',
    components: [],
    overallWidth: 1200,
    overallHeight: 1400,
    color: 'RAL 9016',
    glazing: { type: 'double', thickness: 24 } as WindowUnit['glazing'],
    hardware: [],
    status: 'measuring',
    optimization: null,
    createdAt: now,
    updatedAt: now,
  };
}

describe('Enhanced3DPreview containment (C1)', () => {
  beforeEach(() => {
    generateProductionFile.mockReset();
    sendToMachine.mockReset();
  });

  it('mounts preview UI and shows bilingual unavailable copy', async () => {
    render(<Enhanced3DPreview windowUnit={makePreviewUnit()} />);

    expect(await screen.findByTestId('preview-machine-unavailable')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /^3D Visualization$/i })).toBeInTheDocument();
    expect(screen.getByText(PREVIEW_MACHINE_UNAVAILABLE_EN)).toBeInTheDocument();
    expect(screen.getByText(PREVIEW_MACHINE_UNAVAILABLE_AR)).toBeInTheDocument();
  });

  it('does not render Export/Send machine actions or success states in Operator View', async () => {
    render(<Enhanced3DPreview windowUnit={makePreviewUnit()} />);

    fireEvent.click(await screen.findByRole('button', { name: /Operator View/i }));

    expect(screen.queryByRole('button', { name: /Export for/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Send to Machine/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Exported!/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Sent to/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Transfer Failed/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Production-Ready Data/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/99\.8% Accuracy/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Factory-ready/i)).not.toBeInTheDocument();

    expect(generateProductionFile).not.toHaveBeenCalled();
    expect(sendToMachine).not.toHaveBeenCalled();
  });
});
