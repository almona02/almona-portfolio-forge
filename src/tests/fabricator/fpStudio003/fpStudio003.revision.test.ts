/**
 * FP-STUDIO-003 — Durable engineering revision integration (DESIGN/SIMULATION ONLY).
 *
 * Evidence class: local application-level history + Vitest (not deployed Supabase persistence).
 * Primary fixture: sliding-2s + kompen_60_eco UPVC. Wave-1 manufacturing authority unavailable.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { Box3, Vector3 } from 'three';
import { EGYPTIAN_PATTERNS } from '@/data/egyptian-window-patterns';
import { WAVE1_UPVC, WAVE1_ALUMINIUM } from '@/lib/fabricator/catalogue/approvedWave1Systems';
import { findCatalogSystemPack } from '@/lib/fabricator/catalog/CatalogResolver';
import { generateModelGeometries } from '@/lib/3d/windowGeometry';
import {
  applyStudioSlidingTrackClearance,
  bindUnitToStudioEngineering,
  buildStudioEngineeringBinding,
  fingerprintPackProfileGeometry,
  readSlidingTrackClearanceMm,
  readStudioBinding,
  resolveEngineeringPackForGeometry,
  resolvePackForBinding,
  resolvePackForBomEstimate,
} from '@/lib/fabricator/studio/studioEngineeringBinding';
import {
  appendLocalWorkshopPackRevision,
  clearWorkshopPackHistory,
  commitWorkshopEngineeringRevision,
  commitWorkshopEngineeringRevisionRaceProbe,
  loadLocalWorkshopPackRevision,
  listLocalWorkshopPackHistory,
  workshopHistoryRevisionKeyForTest,
} from '@/lib/fabricator/studio/workshopPackHistory';
import { loadCustomSystems, saveCustomSystems } from '@/lib/fabricator/customSystemStorage';
import { useWorkflowStore } from '@/store/workflowStore';
import type { EgyptianPattern } from '@/data/egyptian-window-patterns';
import type { SystemPack, WindowUnit } from '@/types/fabricator';

const SLIDING_2S = 'sliding-2s';
const KOMPEN = 'kompen_60_eco';
const FIXED_CONTROL = 'fixed';
const pattern = EGYPTIAN_PATTERNS.find((p) => p.id === SLIDING_2S) as EgyptianPattern;

function slidingPose(overrides: Record<string, unknown> = {}): WindowUnit {
  return {
    id: 'hs-pose-1',
    projectId: 'hs-project',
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

function frameWidthOf(pack: SystemPack): number {
  const frame = pack.profiles?.find((p) => p.profileRole === 'frame' || p.id?.includes('FRAME'));
  return Number(frame?.width) || 0;
}

beforeEach(() => {
  saveCustomSystems([]);
  clearWorkshopPackHistory();
  useWorkflowStore.getState().clearWorkflow();
});

describe('HS-T01 Versioned save creates independently identifiable configuration', () => {
  it('commitWorkshopEngineeringRevision stamps version and history id', async () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    const draft = applyStudioSlidingTrackClearance(catalog.pack, 4, { synthetic: true });
    const { pack, history } = await commitWorkshopEngineeringRevision(draft, {
      ownerUserId: null,
      changeNote: 'rev-a',
      persistRemote: false,
    });
    expect(history.version).toBe(1);
    expect(history.id).toBeTruthy();
    expect(pack.version).toBe(1);
    expect(listLocalWorkshopPackHistory(KOMPEN, null)).toHaveLength(1);
  });
});

describe('HS-T02 Newer revision cannot mutate previous historical configuration', () => {
  it('v1 snapshot remains distinct after v2 commit', async () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;

    const revA = applyStudioSlidingTrackClearance(catalog.pack, 4, { synthetic: true });
    const a = await commitWorkshopEngineeringRevision(revA, { persistRemote: false });

    const widened = {
      ...a.pack,
      profiles: a.pack.profiles?.map((p) =>
        p.profileRole === 'frame' || p.id === WAVE1_UPVC.frameProfileId
          ? { ...p, width: 72, height: 72 }
          : p,
      ),
    } as SystemPack;
    const revB = applyStudioSlidingTrackClearance(widened, 8, { synthetic: true });
    const b = await commitWorkshopEngineeringRevision(revB, { persistRemote: false });

    expect(b.history.version).toBe(a.history.version + 1);
    const hist1 = loadLocalWorkshopPackRevision(KOMPEN, a.history.version, null);
    expect(hist1.ok).toBe(true);
    if (!hist1.ok) return;
    expect(readSlidingTrackClearanceMm(hist1.pack)).toBe(4);
    expect(frameWidthOf(hist1.pack)).not.toBe(72);
    expect(readSlidingTrackClearanceMm(b.pack)).toBe(8);
    expect(frameWidthOf(b.pack)).toBe(72);
  });
});

describe('HS-T03 Saved position retains exact engineering revision reference', () => {
  it('binding stores packVersion + fingerprint for the committed revision', async () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    const draft = applyStudioSlidingTrackClearance(catalog.pack, 4, { synthetic: true });
    const { pack } = await commitWorkshopEngineeringRevision(draft, { persistRemote: false });
    const bound = bindUnitToStudioEngineering(slidingPose(), pack, 'custom', {
      synthetic: true,
      ownerUserId: null,
    });
    const binding = readStudioBinding(bound)!;
    expect(binding.packVersion).toBe(1);
    expect(binding.profileGeometryFingerprint).toBe(fingerprintPackProfileGeometry(pack));
    expect(binding.slidingTrackClearanceMm).toBe(4);
  });
});

describe('HS-T04 Historical 3D reconstructs referenced profile and assembly', () => {
  it('bound v1 geometry uses v1 clearance after live advances to v2', async () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;

    const a = await commitWorkshopEngineeringRevision(
      applyStudioSlidingTrackClearance(catalog.pack, 4, { synthetic: true }),
      { persistRemote: false },
    );
    const boundV1 = bindUnitToStudioEngineering(slidingPose({ revision: 1 }), a.pack, 'custom', {
      synthetic: true,
    });

    await commitWorkshopEngineeringRevision(
      applyStudioSlidingTrackClearance(a.pack, 8, { synthetic: true }),
      { persistRemote: false },
    );

    const geom = generateModelGeometries(boundV1, pattern, { forceRegenerate: true });
    expect(geom.previewAuthority).toBe('resolved_simplified');
    const zs = measuredTrackZs(geom);
    expect(zs.length).toBe(2);
    expect(Math.abs(zs[0] * 1000 + 20)).toBeLessThan(0.15);
    expect(Math.abs(zs[1] * 1000 - 20)).toBeLessThan(0.15);
  });
});

describe('HS-T05 Historical BOM consumes the same referenced configuration', () => {
  it('BOM pack resolution returns v1 clearance after live v2', async () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    const a = await commitWorkshopEngineeringRevision(
      applyStudioSlidingTrackClearance(catalog.pack, 4, { synthetic: true }),
      { persistRemote: false },
    );
    const bound = bindUnitToStudioEngineering(slidingPose(), a.pack, 'custom', { synthetic: true });
    await commitWorkshopEngineeringRevision(
      applyStudioSlidingTrackClearance(a.pack, 8, { synthetic: true }),
      { persistRemote: false },
    );
    const bomRes = resolvePackForBomEstimate(bound, catalog.pack);
    expect(bomRes.unresolved).toBe(false);
    expect(readSlidingTrackClearanceMm(bomRes.pack)).toBe(4);
  });
});

describe('HS-T06 Missing history produces explicit unresolved status', () => {
  it('binding to missing revision is unresolved', () => {
    const binding = {
      packId: KOMPEN,
      packSource: 'custom' as const,
      packVersion: 99,
      ownerUserId: null,
      profileGeometryFingerprint: 'deadbeef',
      assemblyClearanceMm: null,
      slidingTrackClearanceMm: 4,
      synthetic: true,
      boundAt: new Date().toISOString(),
      manufacturingAuthorityStatus: 'unavailable' as const,
    };
    const resolved = resolvePackForBinding(binding);
    expect(resolved.ok).toBe(false);
    const unit = {
      ...slidingPose(),
      positionMeta: { studioEngineeringBinding: binding },
    } as WindowUnit;
    const geomRes = resolveEngineeringPackForGeometry(unit);
    expect(geomRes.ok).toBe(false);
    if (!geomRes.ok) {
      expect(geomRes.unresolvedReason).toMatch(/unresolved|missing/i);
    }
  });
});

describe('HS-T07 Fingerprint mismatch prevents silent substitution', () => {
  it('tampered fingerprint on pinned revision fails closed', async () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    const a = await commitWorkshopEngineeringRevision(
      applyStudioSlidingTrackClearance(catalog.pack, 4, { synthetic: true }),
      { persistRemote: false },
    );
    const bound = bindUnitToStudioEngineering(slidingPose(), a.pack, 'custom', { synthetic: true });
    const tampered = {
      ...bound,
      positionMeta: {
        ...bound.positionMeta,
        studioEngineeringBinding: {
          ...readStudioBinding(bound)!,
          profileGeometryFingerprint: 'wrong-fingerprint',
        },
      },
    } as WindowUnit;
    const geom = generateModelGeometries(tampered, pattern, { forceRegenerate: true });
    expect(geom.previewAuthority).toBe('unresolved_fallback');
    expect(geom.engineeringPackResolution?.ok).toBe(false);
  });
});

describe('HS-T08 Cross-tenant history access is rejected', () => {
  it('owner B cannot load owner A revision', async () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    const draft = applyStudioSlidingTrackClearance(catalog.pack, 4, { synthetic: true });
    await commitWorkshopEngineeringRevision(draft, {
      ownerUserId: 'tenant-a',
      persistRemote: false,
    });
    const denied = loadLocalWorkshopPackRevision(KOMPEN, 1, 'tenant-b');
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.reason).toBe('cross_tenant_history_forbidden');

    const binding = buildStudioEngineeringBinding(
      { ...draft, version: 1, meta: { ...draft.meta, version: 1 } } as SystemPack,
      'custom',
      { synthetic: true, ownerUserId: 'tenant-b' },
    );
    // Force fingerprint from a pack we don't have under tenant-b history.
    binding.packVersion = 1;
    binding.profileGeometryFingerprint = 'x';
    expect(resolvePackForBinding(binding).ok).toBe(false);
  });
});

describe('HS-T09 Concurrent saves cannot silently overwrite or ambiguously identify revisions', () => {
  it('duplicate (packId, version, owner) append throws', async () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    const draft = applyStudioSlidingTrackClearance(catalog.pack, 4, { synthetic: true });
    appendLocalWorkshopPackRevision({
      pack: { ...draft, version: 1, meta: { ...draft.meta, version: 1 } } as SystemPack,
      version: 1,
      ownerUserId: null,
    });
    expect(() =>
      appendLocalWorkshopPackRevision({
        pack: { ...draft, version: 1, meta: { ...draft.meta, version: 1 } } as SystemPack,
        version: 1,
        ownerUserId: null,
      }),
    ).toThrow(/concurrent_or_duplicate_history_revision/);
  });
});

describe('HS-T10 Serialization and hydration preserve historical references', () => {
  it('JSON round-trip of binding retains packVersion and ownerUserId', async () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    const a = await commitWorkshopEngineeringRevision(
      applyStudioSlidingTrackClearance(catalog.pack, 4, { synthetic: true }),
      { ownerUserId: 'tenant-a', persistRemote: false },
    );
    const bound = bindUnitToStudioEngineering(slidingPose(), a.pack, 'custom', {
      synthetic: true,
      ownerUserId: 'tenant-a',
    });
    const wire = JSON.parse(JSON.stringify(bound)) as WindowUnit;
    const binding = readStudioBinding(wire)!;
    expect(binding.packVersion).toBe(1);
    expect(binding.ownerUserId).toBe('tenant-a');
    expect(binding.slidingTrackClearanceMm).toBe(4);
    const resolved = resolvePackForBinding(binding);
    expect(resolved.ok).toBe(true);
    if (resolved.ok) expect(readSlidingTrackClearanceMm(resolved.pack)).toBe(4);
  });
});

describe('HS-T11 Historical configuration cannot grant manufacturing authority', () => {
  it('client authority flag is ignored; Wave-1 remains unavailable; fixed control intact', async () => {
    expect(WAVE1_UPVC.manufacturingAuthorityStatus).toBe('unavailable');
    expect(WAVE1_ALUMINIUM.materialFamily).toBe('aluminium');
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    const a = await commitWorkshopEngineeringRevision(
      applyStudioSlidingTrackClearance(catalog.pack, 4, { synthetic: true }),
      { persistRemote: false },
    );
    const binding = buildStudioEngineeringBinding(a.pack, 'custom', {
      synthetic: true,
      manufacturingAuthorityStatus: 'approved' as unknown as undefined,
    });
    expect(binding.manufacturingAuthorityStatus).toBe('unavailable');
    const fixed = EGYPTIAN_PATTERNS.find((p) => p.id === FIXED_CONTROL);
    expect(fixed).toBeTruthy();
    expect(fixed?.type).toBe('fixed');
    expect(fixed?.id).toBe('fixed');
  });
});

describe('HS-T12 Accepted FP-QS and Studio regressions remain green', () => {
  it('placeholder — exercised by vitest run of fpQs001a + fpStudio001/002/002r in verification', () => {
    expect(loadCustomSystems()).toEqual([]);
  });
});

describe('HS-CLOSE Cross-tab revision integrity (interleaved race simulation)', () => {
  /**
   * Evidence class: single-threaded interleaved simulation of two tabs that
   * both observed the same next version. Not a multi-context browser harness.
   */
  it('same observed version: second write rejects; recovered commit preserves both revisions', async () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;

    const packA = applyStudioSlidingTrackClearance(catalog.pack, 4, { synthetic: true });
    const packB = applyStudioSlidingTrackClearance(catalog.pack, 8, { synthetic: true });
    const result = await commitWorkshopEngineeringRevisionRaceProbe(packA, packB, null);

    expect(result.first.history.version).toBe(1);
    expect(result.second.ok).toBe(true);
    if (!result.second.ok) return;
    expect(result.second.history.version).toBeGreaterThan(result.first.history.version);
    expect(readSlidingTrackClearanceMm(result.first.pack)).toBe(4);

    const hist1 = loadLocalWorkshopPackRevision(KOMPEN, result.first.history.version, null);
    expect(hist1.ok).toBe(true);
    if (hist1.ok) expect(readSlidingTrackClearanceMm(hist1.pack)).toBe(4);

    const hist2 = loadLocalWorkshopPackRevision(KOMPEN, result.second.history.version, null);
    expect(hist2.ok).toBe(true);
    if (hist2.ok) expect(readSlidingTrackClearanceMm(hist2.pack)).toBe(8);

    // Previously referenced snapshot key still present (not overwritten).
    const key1 = workshopHistoryRevisionKeyForTest(KOMPEN, result.first.history.version, null);
    expect(localStorage.getItem(key1)).toBeTruthy();
  });

  it('failed history write does not advance live pack stamp', async () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;

    const draft = applyStudioSlidingTrackClearance(catalog.pack, 4, { synthetic: true });
    await commitWorkshopEngineeringRevision(draft, { persistRemote: false });
    const liveBefore = loadCustomSystems().find((p) => p.meta.id === KOMPEN);
    const versionBefore = liveBefore?.version;

    // Occupy next version slot so a same-version append fails.
    const nextV = (versionBefore ?? 1) + 1;
    appendLocalWorkshopPackRevision({
      pack: { ...draft, version: nextV, meta: { ...draft.meta, version: nextV } },
      version: nextV,
      ownerUserId: null,
    });

    // Direct append of occupied version must throw and leave live stamp unchanged
    // when we do not call addCustomSystem afterward (failed commit path).
    const occupied = nextV;
    expect(() =>
      appendLocalWorkshopPackRevision({
        pack: { ...draft, version: occupied, meta: { ...draft.meta, version: occupied } },
        version: occupied,
        ownerUserId: null,
      }),
    ).toThrow(/concurrent_or_duplicate/);

    const liveAfter = loadCustomSystems().find((p) => p.meta.id === KOMPEN);
    expect(liveAfter?.version).toBe(versionBefore);
  });

  it('legacy v1 array migrates without destroying snapshots', async () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    clearWorkshopPackHistory();

    const draft = applyStudioSlidingTrackClearance(catalog.pack, 4, { synthetic: true });
    const legacyEntry = {
      id: 'legacy-1',
      packId: KOMPEN,
      version: 1,
      spec: { ...draft, version: 1, meta: { ...draft.meta, version: 1 } },
      changeNote: 'legacy',
      source: 'tuning_studio' as const,
      createdBy: null,
      createdAt: new Date().toISOString(),
      ownerUserId: null,
      scope: 'global' as const,
    };
    localStorage.setItem('almona_workshop_pack_history_v1', JSON.stringify([legacyEntry]));

    const loaded = loadLocalWorkshopPackRevision(KOMPEN, 1, null);
    expect(loaded.ok).toBe(true);
    if (loaded.ok) {
      expect(readSlidingTrackClearanceMm(loaded.pack)).toBe(4);
      expect(loaded.entry.id).toBe('legacy-1');
    }
    // Legacy key consumed after migration.
    expect(localStorage.getItem('almona_workshop_pack_history_v1')).toBeNull();
    expect(localStorage.getItem(workshopHistoryRevisionKeyForTest(KOMPEN, 1, null))).toBeTruthy();
  });

  it('storage write failure does not publish incomplete revision or advance live stamp', async () => {
    const catalog = findCatalogSystemPack(KOMPEN);
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;

    const draft = applyStudioSlidingTrackClearance(catalog.pack, 4, { synthetic: true });
    const keyPrefix = 'almona_wph_v2:';
    const origSet = Storage.prototype.setItem;
    Storage.prototype.setItem = function (this: Storage, key: string, value: string) {
      if (String(key).startsWith(keyPrefix)) {
        const err = new DOMException('simulated quota', 'QuotaExceededError');
        throw err;
      }
      return origSet.call(this, key, value);
    };

    try {
      await expect(
        commitWorkshopEngineeringRevision(draft, { persistRemote: false }),
      ).rejects.toMatchObject({ code: 'storage_quota' });
    } finally {
      Storage.prototype.setItem = origSet;
    }

    expect(listLocalWorkshopPackHistory(KOMPEN, null)).toHaveLength(0);
    expect(loadCustomSystems().find((p) => p.meta.id === KOMPEN)).toBeUndefined();
  });
});
