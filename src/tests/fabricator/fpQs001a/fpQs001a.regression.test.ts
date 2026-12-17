/**
 * FP-QS-001A/B — Canonical synchronization regression corpus.
 *
 * Software qualification only — not physical manufacturing certification.
 * Fixture: sliding-2s + kompen_60_eco (UPVC Wave-1; DESIGN/SIMULATION ONLY).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { EGYPTIAN_PATTERNS } from '@/data/egyptian-window-patterns';
import { WAVE1_UPVC, WAVE1_ALUMINIUM } from '@/lib/fabricator/catalogue/approvedWave1Systems';
import { buildBomCacheIdentity } from '@/lib/fabricator/bom/bomCacheIdentity';
import { isPatternCertifiedForPack } from '@/lib/fabricator/patternPackCompatibility';
import { resolveSystemPackProfiles } from '@/lib/fabricator/engineering/resolveSystemPackProfiles';
import {
  cadToCanonical,
  isManufacturingEligibleCanonical,
  parseCanonicalDimension,
} from '@/lib/workflow/dataConverters';
import { mapPositionRowToWindowUnit } from '@/lib/supabase/fabricatorClientV2';
import { generateModelGeometries } from '@/lib/3d/windowGeometry';
import { useWorkflowStore, type WorkflowIdentity } from '@/store/workflowStore';
import type { EgyptianPattern } from '@/data/egyptian-window-patterns';
import type { SystemPack, WindowUnit, Profile } from '@/types/fabricator';
import type { Database } from '@/types/database';

type PositionV2Row = Database['public']['Tables']['fabricator_positions_v2']['Row'];

const SLIDING_2S = 'sliding-2s';
const KOMPEN = 'kompen_60_eco';

function baseIdentity(revision: number): WorkflowIdentity {
  return {
    ownerUserId: 'qs-user',
    projectId: 'qs-project',
    positionId: 'qs-pose-1',
    source: 'v2',
    revision,
  };
}

function slidingPose(overrides: Record<string, unknown> = {}): WindowUnit {
  return {
    id: 'qs-pose-1',
    projectId: 'qs-project',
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
        role: 'frame',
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

function fixedControlPose(): WindowUnit {
  return {
    ...slidingPose({
      id: 'qs-fixed-1',
      type: 'fixed',
      presetId: 'fixed-1',
      systemPackId: WAVE1_ALUMINIUM.systemPackId,
      overallWidth: 1200,
      overallHeight: 1400,
      grid: {
        rows: 1,
        cols: 1,
        cells: [{ id: '0-0', row: 0, col: 0, type: 'fixed' }],
      },
      components: [
        {
          id: 'frame-f',
          type: 'frame',
          profileId: WAVE1_ALUMINIUM.frameProfileId,
          quantity: 1,
          cuttingLengths: [1200],
          angles: [45, 45],
        },
      ],
    }),
  } as WindowUnit;
}

function packWithProfiles(
  profiles: Array<Partial<Profile> & { id: string; role: string }>,
): SystemPack {
  return {
    id: KOMPEN,
    meta: { id: KOMPEN, version: 1, name: 'Kompen 60 Eco' },
    profiles: profiles as Profile[],
  } as unknown as SystemPack;
}

/** Build a positions_v2-shaped row for serialize→hydrate without live Supabase. */
function positionRowFromUnit(unit: WindowUnit, revision: number): PositionV2Row {
  return {
    id: unit.id,
    project_id: unit.projectId ?? null,
    owner_user_id: 'qs-user',
    order_number: unit.orderNumber ?? 'FP-QS',
    pos_number: unit.posNumber ?? '1',
    type: unit.type,
    overall_width_mm: unit.overallWidth,
    overall_height_mm: unit.overallHeight,
    color: unit.color ?? '#FFFFFF',
    glazing: (unit.glazing ?? {}) as PositionV2Row['glazing'],
    system_pack_id: unit.systemPackId ?? null,
    status: unit.status ?? 'draft',
    quantity: unit.quantity ?? 1,
    position_meta: (unit.positionMeta ?? {}) as PositionV2Row['position_meta'],
    meta: {},
    optimization: null,
    grid: (unit.grid ?? {}) as PositionV2Row['grid'],
    components: unit.components as unknown as PositionV2Row['components'],
    hardware: (unit.hardware ?? {}) as unknown as PositionV2Row['hardware'],
    selected_preset: unit.presetId ?? null,
    window_unit: unit as unknown as PositionV2Row['window_unit'],
    tier: '3',
    deterministic: true,
    constitutional_hash: null,
    audit_trail: [],
    last_validated_at: null,
    created_at: '2026-12-14T00:00:00.000Z',
    updated_at: '2026-12-14T00:00:00.000Z',
    qc_revision: revision,
  } as PositionV2Row;
}

describe('FP-QS-001A fixture identity (DESIGN/SIMULATION ONLY)', () => {
  it('binds sliding-2s to UPVC kompen_60_eco — not aluminium', () => {
    expect(WAVE1_UPVC.systemPackId).toBe(KOMPEN);
    expect(WAVE1_UPVC.materialFamily).toBe('upvc');
    expect(WAVE1_ALUMINIUM.systemPackId).not.toBe(KOMPEN);
    expect(WAVE1_UPVC.manufacturingAuthorityStatus).toBe('unavailable');
    expect(isPatternCertifiedForPack(SLIDING_2S, KOMPEN)).toBe(true);
    const pattern = EGYPTIAN_PATTERNS.find((p) => p.id === SLIDING_2S);
    expect(pattern?.id).toBe(SLIDING_2S);
    expect(pattern?.compatibleSystems).toContain(KOMPEN);
  });
});

describe('QS-T01 revision propagation', () => {
  beforeEach(() => useWorkflowStore.getState().clearWorkflow());

  it('clears BOM/opt/quote when design dimensions change via setDesignData', () => {
    const id = baseIdentity(1);
    const pose = slidingPose({ revision: 1 });
    useWorkflowStore.getState().hydrateAuthoritativePosition(id, pose);
    useWorkflowStore.setState({
      bom: { confidence: 1 } as never,
      optimizationResult: { cuttingPlan: [] } as never,
      quote: { total: 99, currency: 'EGP' },
      completedSteps: new Set(['design', 'bom', 'optimization', 'commercial']),
      qualityApproval: { approvalId: 'qa-1' } as never,
    });

    useWorkflowStore.getState().setDesignData({
      ...pose,
      overallWidth: 1900,
      revision: 1,
    });

    const state = useWorkflowStore.getState();
    expect(state.bom).toBeNull();
    expect(state.optimizationResult).toBeNull();
    expect(state.quote).toBeNull();
    expect(state.qualityApproval).toBeNull();
    expect(state.completedSteps.has('bom')).toBe(false);
    expect(state.currentProject?.overallWidth).toBe(1900);
  });

  it('clears downstream when revision identity changes on hydrate', () => {
    useWorkflowStore.getState().hydrateAuthoritativePosition(baseIdentity(1), slidingPose({ revision: 1 }));
    useWorkflowStore.setState({
      bom: { confidence: 1 } as never,
      quote: { total: 1, currency: 'EGP' },
      completedSteps: new Set(['bom', 'commercial']),
    });
    useWorkflowStore.getState().hydrateAuthoritativePosition(
      baseIdentity(2),
      slidingPose({ revision: 2, overallWidth: 2000 }),
    );
    expect(useWorkflowStore.getState().bom).toBeNull();
    expect(useWorkflowStore.getState().quote).toBeNull();
    expect(useWorkflowStore.getState().currentProject?.overallWidth).toBe(2000);
    expect(useWorkflowStore.getState().workflowIdentity?.revision).toBe(2);
  });
});

describe('QS-T06 stale-output prevention', () => {
  beforeEach(() => useWorkflowStore.getState().clearWorkflow());

  it('rapid consecutive design edits keep downstream null (no stale promotion)', () => {
    const pose = slidingPose();
    useWorkflowStore.getState().hydrateAuthoritativePosition(baseIdentity(1), pose);
    useWorkflowStore.setState({
      bom: { confidence: 1 } as never,
      optimizationResult: { nestingEfficiency: 50 } as never,
      quote: { total: 10, currency: 'EGP' },
      completedSteps: new Set(['design', 'bom', 'optimization', 'commercial']),
    });

    useWorkflowStore.getState().setDesignData({ ...pose, overallWidth: 1810 });
    useWorkflowStore.getState().setDesignData({ ...pose, overallWidth: 1820 });
    useWorkflowStore.getState().setDesignData({ ...pose, overallWidth: 1830 });

    const state = useWorkflowStore.getState();
    expect(state.bom).toBeNull();
    expect(state.optimizationResult).toBeNull();
    expect(state.quote).toBeNull();
    expect(state.currentProject?.overallWidth).toBe(1830);
  });

  it('systemPackId change via measuring invalidates design-downstream artifacts', () => {
    const pose = slidingPose();
    useWorkflowStore.getState().hydrateAuthoritativePosition(baseIdentity(1), pose);
    useWorkflowStore.setState({
      bom: { confidence: 1 } as never,
      quote: { total: 5, currency: 'EGP' },
      completedSteps: new Set(['measuring', 'design', 'bom', 'commercial']),
    });
    useWorkflowStore.getState().setMeasurementData({
      width: '1800',
      height: '1500',
      manufacturingWidth: 1800,
      manufacturingHeight: 1500,
      systemPackId: 'caluminium-ps',
    } as never);
    expect(useWorkflowStore.getState().bom).toBeNull();
    expect(useWorkflowStore.getState().quote).toBeNull();
  });
});

/**
 * QS-T07 — JSON wire-format / mapping regression (not live Supabase persistence).
 * Exercises: PositionV2Row fixture → JSON.stringify/parse → mapPositionRowToWindowUnit.
 * Classification: JSON wire-format + production mapping. Does NOT claim DB save/reopen.
 */
describe('QS-T07 JSON wire-format / PositionV2 mapping regression', () => {
  it('sliding-2s UPVC: JSON hop preserves identity, revision, dims, pack, geometry', () => {
    const pose = slidingPose({ revision: 3, orderNumber: 'FP-QS-SLIDE' });
    const row = positionRowFromUnit(pose, 3);
    const wire = JSON.parse(JSON.stringify(row)) as PositionV2Row;
    const hydrated = mapPositionRowToWindowUnit(wire);
    expect(hydrated).not.toBeNull();
    expect(hydrated?.id).toBe('qs-pose-1');
    expect(hydrated?.overallWidth).toBe(1800);
    expect(hydrated?.overallHeight).toBe(1500);
    expect(hydrated?.systemPackId).toBe(KOMPEN);
    expect(hydrated?.presetId).toBe(SLIDING_2S);
    expect(hydrated?.revision).toBe(3);
    expect(hydrated?.components?.map((c) => c.id)).toEqual(['frame-1']);
    expect(hydrated?.grid?.cols).toBe(2);
    expect(hydrated?.grid?.cells?.map((c) => c.id)).toEqual(['0-0', '0-1']);
  });

  it('fixed-window aluminium control: JSON hop preserves pack and dimensions', () => {
    const pose = fixedControlPose();
    const wire = JSON.parse(JSON.stringify(positionRowFromUnit(pose, 1))) as PositionV2Row;
    const hydrated = mapPositionRowToWindowUnit(wire);
    expect(hydrated?.id).toBe('qs-fixed-1');
    expect(hydrated?.systemPackId).toBe(WAVE1_ALUMINIUM.systemPackId);
    expect(hydrated?.overallWidth).toBe(1200);
    expect(hydrated?.overallHeight).toBe(1400);
    expect(hydrated?.revision).toBe(1);
    expect(WAVE1_ALUMINIUM.materialFamily).toBe('aluminium');
  });
});

describe('QS-T08 Wave-1 manufacturing authority protection', () => {
  it('Wave-1 UPVC fixture remains manufacturingAuthority unavailable', () => {
    expect(WAVE1_UPVC.manufacturingAuthorityStatus).toBe('unavailable');
    expect(WAVE1_UPVC.cuttingEvidence).toBe('pending_external_fixture');
  });
});

describe('QS-T17 BOM cache geometry identity (Stage B regression)', () => {
  const pattern = {
    id: SLIDING_2S,
    name: 'Sliding 2S',
    compatibleSystems: [KOMPEN],
  } as unknown as EgyptianPattern;

  const unit = slidingPose();

  /**
   * HISTORICAL Stage A evidence (pre-B1): packContentSlice hashed {id,role} only,
   * so width 60 vs 70 collided. Captured in FP-QS-001A vitest log / QS-T17 characterization.
   * This suite now requires the corrected behavior.
   */
  it('same profile id/role with different BOM-affecting geometry MUST change identity', () => {
    const packA = packWithProfiles([
      { id: WAVE1_UPVC.frameProfileId, role: 'frame', width: 60, height: 60, cuttingAllowance: 3 },
    ]);
    const packB = packWithProfiles([
      { id: WAVE1_UPVC.frameProfileId, role: 'frame', width: 70, height: 70, cuttingAllowance: 3 },
    ]);

    const keyA = buildBomCacheIdentity(unit, pattern, packA);
    const keyB = buildBomCacheIdentity(unit, pattern, packB);
    expect(keyA).not.toBe(keyB);
  });

  it('identical semantic pack profile inputs retain stable identity', () => {
    const packA = packWithProfiles([
      { id: WAVE1_UPVC.frameProfileId, role: 'frame', width: 60, height: 60, cuttingAllowance: 5, costPerMeter: 10 },
    ]);
    const packB = packWithProfiles([
      { id: WAVE1_UPVC.frameProfileId, role: 'frame', width: 60, height: 60, cuttingAllowance: 5, costPerMeter: 10 },
    ]);
    expect(buildBomCacheIdentity(unit, pattern, packA)).toBe(buildBomCacheIdentity(unit, pattern, packB));
  });

  it('cuttingAllowance / costPerMeter changes invalidate identity', () => {
    const base = packWithProfiles([
      { id: WAVE1_UPVC.frameProfileId, role: 'frame', width: 60, cuttingAllowance: 3, costPerMeter: 10 },
    ]);
    const allowance = packWithProfiles([
      { id: WAVE1_UPVC.frameProfileId, role: 'frame', width: 60, cuttingAllowance: 6, costPerMeter: 10 },
    ]);
    const cost = packWithProfiles([
      { id: WAVE1_UPVC.frameProfileId, role: 'frame', width: 60, cuttingAllowance: 3, costPerMeter: 12 },
    ]);
    const k0 = buildBomCacheIdentity(unit, pattern, base);
    expect(k0).not.toBe(buildBomCacheIdentity(unit, pattern, allowance));
    expect(k0).not.toBe(buildBomCacheIdentity(unit, pattern, cost));
  });

  it('distinguishes geometry when WindowUnit component dimensions change', () => {
    const pack = packWithProfiles([
      { id: WAVE1_UPVC.frameProfileId, role: 'frame', width: 60, height: 60 },
    ]);
    const a = buildBomCacheIdentity(unit, pattern, pack);
    const b = buildBomCacheIdentity(
      {
        ...unit,
        components: [
          {
            ...unit.components![0],
            width: 70,
            height: 70,
            length: 1900,
            cuttingLengths: [1900],
          },
        ],
      } as unknown as WindowUnit,
      pattern,
      pack,
    );
    expect(a).not.toBe(b);
  });

  it('profile array order is semantically irrelevant — same identity (UTF-16 sort)', () => {
    const frame = { id: 'P-FRAME', role: 'frame', width: 60, height: 60, cuttingAllowance: 3 };
    const sash = { id: 'P-SASH', role: 'sash', width: 45, height: 45, cuttingAllowance: 2 };
    const orderA = packWithProfiles([frame, sash]);
    const orderB = packWithProfiles([sash, frame]);
    expect(buildBomCacheIdentity(unit, pattern, orderA)).toBe(
      buildBomCacheIdentity(unit, pattern, orderB),
    );
  });
});

describe('QS-T18 3D geometry cache (dormant write path)', () => {
  it('generateModelGeometries is reachable and returns geometry without requiring cache writes', () => {
    const pattern = EGYPTIAN_PATTERNS.find((p) => p.id === SLIDING_2S) ?? null;
    const geom = generateModelGeometries(slidingPose(), pattern, { forceRegenerate: true });
    expect(geom).toBeTruthy();
  });

  it('forceRegenerate twice with changed component dims still produces callable results (no populated cache dependency)', () => {
    const pattern = EGYPTIAN_PATTERNS.find((p) => p.id === SLIDING_2S) ?? null;
    const a = slidingPose({
      components: [{ id: 'c1', type: 'frame', profileId: WAVE1_UPVC.frameProfileId, width: 60, quantity: 1, cuttingLengths: [1800] }],
    });
    const b = slidingPose({
      components: [{ id: 'c1', type: 'frame', profileId: WAVE1_UPVC.frameProfileId, width: 80, quantity: 1, cuttingLengths: [1800] }],
    });
    // Cache write path is absent (no geometryCache.set) — reuse cannot occur; both calls compute.
    expect(generateModelGeometries(a, pattern, { forceRegenerate: true })).toBeTruthy();
    expect(generateModelGeometries(b, pattern, { forceRegenerate: true })).toBeTruthy();
  });
});

describe('QS-T B2 cadToCanonical dimensional contract', () => {
  it('missing windowUnit is incomplete draft — not manufacturing-eligible', () => {
    const model = cadToCanonical({ template: null, validationResult: null, timestamp: Date.now() } as never);
    expect(model.constitutional.validated).toBe(false);
    expect(model.constitutional.validationErrors).toContain('missing_window_unit');
    expect(isManufacturingEligibleCanonical(model)).toBe(false);
  });

  it('NaN / non-numeric / non-positive dimensions are not manufacturing-eligible', () => {
    for (const bad of ['not-a-number', Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 0, -10] as const) {
      const model = cadToCanonical({
        windowUnit: {
          id: 'x',
          overallWidth: bad,
          overallHeight: 1500,
          components: [],
        },
      } as never);
      expect(isManufacturingEligibleCanonical(model)).toBe(false);
      expect(model.constitutional.validated).toBe(false);
    }
  });

  it('null / empty / whitespace / boolean dimensions are not manufacturing-eligible', () => {
    const cases: unknown[] = [null, '', '   ', '\t', true, false];
    for (const bad of cases) {
      expect(parseCanonicalDimension(bad)).toBeNull();
      const model = cadToCanonical({
        windowUnit: {
          id: 'x',
          overallWidth: bad,
          overallHeight: 1500,
          components: [],
        },
      } as never);
      expect(isManufacturingEligibleCanonical(model)).toBe(false);
      expect(model.constitutional.validated).toBe(false);
      expect(model.constitutional.validationErrors).toContain('invalid_overall_width');
    }
  });

  it('positive finite dimensions validate as manufacturing-eligible geometry', () => {
    const model = cadToCanonical({
      windowUnit: slidingPose(),
    } as never);
    expect(parseCanonicalDimension(1800)).toBe(1800);
    expect(parseCanonicalDimension(' 1800 ')).toBe(1800);
    expect(model.constitutional.validated).toBe(true);
    expect(isManufacturingEligibleCanonical(model)).toBe(true);
    expect(model.geometry.overallWidth).toBe(1800);
    expect(model.geometry.overallHeight).toBe(1500);
    // Grid passthrough aligns with wizardToCanonical contract
    expect(model.geometry.grid?.cols).toBe(2);
  });
});

describe('Muse finding probes (resolver)', () => {
  it('resolveSystemPackProfiles returns pack.profiles when present (custom/studio path)', () => {
    const custom = packWithProfiles([
      { id: 'STUDIO-FRAME', role: 'frame', width: 55, height: 55 },
    ]);
    const resolved = resolveSystemPackProfiles(custom);
    expect(resolved).toHaveLength(1);
    expect(resolved[0].id).toBe('STUDIO-FRAME');
  });
});
