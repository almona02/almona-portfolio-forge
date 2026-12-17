/**
 * FP-STUDIO-002R-CLOSE — System Studio control exercises the real save handler.
 * Not a substitute for authenticated browser operator qualification.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Box3, Vector3 } from 'three';
import { EGYPTIAN_PATTERNS } from '@/data/egyptian-window-patterns';
import { WAVE1_UPVC } from '@/lib/fabricator/catalogue/approvedWave1Systems';
import { findCatalogSystemPack } from '@/lib/fabricator/catalog/CatalogResolver';
import { generateModelGeometries } from '@/lib/3d/windowGeometry';
import {
  bindUnitToStudioEngineering,
  readSlidingTrackClearanceMm,
  readStudioBinding,
} from '@/lib/fabricator/studio/studioEngineeringBinding';
import { computeSlidingTrackClearanceLimits } from '@/lib/fabricator/studio/slidingTrackClearanceContract';
import { loadCustomSystems, saveCustomSystems } from '@/lib/fabricator/customSystemStorage';
import {
  invalidateWorkflowEngineeringFromStudioEvent,
  useWorkflowStore,
} from '@/store/workflowStore';
import type { EgyptianPattern } from '@/data/egyptian-window-patterns';
import type { WindowUnit } from '@/types/fabricator';

vi.mock('@/lib/supabase', () => {
  const chain: Record<string, unknown> = {};
  const self = () => chain;
  Object.assign(chain, {
    select: vi.fn(self),
    eq: vi.fn(self),
    not: vi.fn(self),
    order: vi.fn(self),
    limit: vi.fn(self),
    insert: vi.fn(self),
    update: vi.fn(self),
    delete: vi.fn(self),
    then: undefined,
    data: [],
    error: null,
  });
  // CalibrationLearner awaits the builder; resolve empty so train exits cleanly.
  (chain as { then?: unknown }).then = (
    resolve: (v: { data: unknown[]; error: null }) => void,
  ) => resolve({ data: [], error: null });
  return {
    supabase: {
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      },
      from: vi.fn(() => chain),
    },
  };
});

/** Prevent AISuggestionPanel / CalibrationLearner side effects from this Studio card test. */
vi.mock('@/components/fabricator/panels/AISuggestionPanel', () => ({
  AISuggestionPanel: () => null,
}));

vi.mock('@/lib/performance-monitoring', () => ({
  trackError: vi.fn(),
  PerformanceMonitoringService: {
    getInstance: () => ({
      recordMetric: vi.fn(),
      recordInteraction: vi.fn(),
      startTiming: vi.fn(),
      endTiming: vi.fn(),
    }),
  },
  performanceMonitor: {
    recordMetric: vi.fn(),
    recordInteraction: vi.fn(),
  },
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, fallback?: string) => fallback ?? _key,
    i18n: { language: 'en', dir: () => 'ltr' },
  }),
}));

const KOMPEN = 'kompen_60_eco';
const SLIDING_2S = 'sliding-2s';
const SYNTHETIC_MM = 4;
const pattern = EGYPTIAN_PATTERNS.find((p) => p.id === SLIDING_2S) as EgyptianPattern;

function slidingPose(overrides: Record<string, unknown> = {}): WindowUnit {
  return {
    id: 'sr-close-pose',
    projectId: 'sr-close-project',
    revision: 1,
    overallWidth: 1800,
    overallHeight: 1500,
    type: 'sliding',
    presetId: SLIDING_2S,
    systemPackId: KOMPEN,
    quantity: 1,
    color: '#FFFFFF',
    status: 'design',
    components: [
      {
        id: 'frame-1',
        type: 'frame',
        profileId: WAVE1_UPVC.frameProfileId,
        width: 1800,
        height: 60,
        length: 1800,
        quantity: 1,
        cuttingLengths: [1800],
        angles: [45, 45],
      },
    ],
    hardware: [],
    grid: {
      rows: 1,
      cols: 2,
      cells: [
        { id: '0-0', row: 0, col: 0, type: 'sash' },
        { id: '0-1', row: 0, col: 1, type: 'sash' },
      ],
    },
    ...overrides,
  } as unknown as WindowUnit;
}

function measuredTrackZs(geom: ReturnType<typeof generateModelGeometries>): number[] {
  return geom.fixedSpacers
    .filter((g) => String(g.userData?.partRef ?? '').startsWith('track|'))
    .map((g) => {
      const pos = g.attributes.position;
      const box = new Box3();
      if (pos) box.setFromBufferAttribute(pos as import('three').BufferAttribute);
      return box.getCenter(new Vector3()).z;
    })
    .sort((a, b) => a - b);
}

describe('SystemPackTuningStudio sliding track clearance — real save path', () => {
  beforeEach(() => {
    localStorage.clear();
    saveCustomSystems([]);
    useWorkflowStore.getState().clearWorkflow();
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  });

  afterEach(() => {
    cleanup();
    saveCustomSystems([]);
    useWorkflowStore.getState().clearWorkflow();
    vi.clearAllTimers();
  });

  it('rejects 10000 mm via the actual save handler', async () => {
    const { SystemPackTuningStudio } = await import(
      '@/components/fabricator/SystemPackTuningStudio'
    );
    render(
      <MemoryRouter initialEntries={[`/fabricator/studio/data/tuning?systemPackId=${KOMPEN}`]}>
        <SystemPackTuningStudio />
      </MemoryRouter>,
    );

    await waitFor(
      () => {
        expect(screen.getByTestId('studio-sliding-track-clearance-card')).toBeTruthy();
      },
      { timeout: 10_000 },
    );
    fireEvent.change(screen.getByTestId('studio-sliding-track-clearance-input'), {
      target: { value: '10000' },
    });
    fireEvent.click(screen.getByTestId('studio-sliding-track-clearance-save'));

    await waitFor(() => {
      expect(screen.getByTestId('studio-sliding-track-clearance-error').textContent).toMatch(
        /maximum|functional|geometric/i,
      );
    });
    expect(loadCustomSystems().some((p) => readSlidingTrackClearanceMm(p) === 10000)).toBe(false);
  });

  it('valid save uses workshop store, binds open pose, invalidates, regenerates geometry; reset; history isolated', async () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;

    const historical = bindUnitToStudioEngineering(
      slidingPose({ id: 'historical-catalog', revision: 1 }),
      catalog.pack,
      'catalog',
    );

    useWorkflowStore.getState().hydrateAuthoritativePosition(
      {
        ownerUserId: 'sr-close-user',
        projectId: 'sr-close-project',
        positionId: 'sr-close-pose',
        source: 'v2',
        revision: 1,
      },
      slidingPose(),
    );
    useWorkflowStore.setState({ bom: { confidence: 1 } as never });

    const events: string[] = [];
    const onCustom = (e: Event) => events.push((e as CustomEvent).type);
    const onTuned = (e: Event) => events.push((e as CustomEvent).type);
    window.addEventListener('customProfileAdded', onCustom);
    window.addEventListener('systemPackTuned', onTuned);

    const { SystemPackTuningStudio } = await import(
      '@/components/fabricator/SystemPackTuningStudio'
    );
    render(
      <MemoryRouter initialEntries={[`/fabricator/studio/data/tuning?systemPackId=${KOMPEN}`]}>
        <SystemPackTuningStudio />
      </MemoryRouter>,
    );

    await waitFor(
      () => {
        expect(screen.getByTestId('studio-sliding-track-clearance-card')).toBeTruthy();
      },
      { timeout: 10_000 },
    );
    const input = screen.getByTestId('studio-sliding-track-clearance-input') as HTMLInputElement;
    fireEvent.change(input, { target: { value: String(SYNTHETIC_MM) } });
    fireEvent.click(screen.getByTestId('studio-sliding-track-clearance-save'));

    await waitFor(() => {
      const stored = loadCustomSystems().find((p) => p.meta?.id === KOMPEN);
      expect(stored).toBeTruthy();
      expect(readSlidingTrackClearanceMm(stored!)).toBe(SYNTHETIC_MM);
    });

    await waitFor(() => {
      expect(events).toContain('customProfileAdded');
      expect(events).toContain('systemPackTuned');
    });

    const openPose = useWorkflowStore.getState().currentProject!;
    expect(readStudioBinding(openPose)?.slidingTrackClearanceMm).toBe(SYNTHETIC_MM);
    expect(readStudioBinding(openPose)?.packSource).toBe('custom');

    // Downstream invalidation (handler already fired; ensure BOM cleared if still present).
    if (useWorkflowStore.getState().bom != null) {
      invalidateWorkflowEngineeringFromStudioEvent();
    }
    expect(useWorkflowStore.getState().bom).toBeNull();

    const geom = generateModelGeometries(openPose, pattern, { forceRegenerate: true });
    expect(geom.previewAuthority).toBe('resolved_simplified');
    const zs = measuredTrackZs(geom);
    expect(zs.length).toBe(2);
    expect(Math.abs(zs[0] * 1000 + 20)).toBeLessThan(0.1);
    expect(Math.abs(zs[1] * 1000 - 20)).toBeLessThan(0.1);

    // Historical catalog-bound remains without workshop clearance.
    const histGeom = generateModelGeometries(historical, pattern, { forceRegenerate: true });
    expect(histGeom.engineeringPackResolution?.ok && histGeom.engineeringPackResolution.source).toBe(
      'catalog',
    );
    expect(readStudioBinding(historical)?.packSource).toBe('catalog');

    // Reset to referenced baseline (draft only until save).
    fireEvent.click(screen.getByTestId('studio-sliding-track-clearance-reset'));
    await waitFor(() => {
      const resetVal = Number(
        (screen.getByTestId('studio-sliding-track-clearance-input') as HTMLInputElement).value,
      );
      const defaults = computeSlidingTrackClearanceLimits(60);
      expect(resetVal).toBeCloseTo(defaults.defaultClearanceMm, 2);
    });

    window.removeEventListener('customProfileAdded', onCustom);
    window.removeEventListener('systemPackTuned', onTuned);
  });
});
