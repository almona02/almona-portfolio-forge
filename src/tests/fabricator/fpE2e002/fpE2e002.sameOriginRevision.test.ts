/**
 * INT-T15 — same-origin multi-tab revision integrity (browser-local).
 *
 * Methodology: two concurrent commits under the shared history lock path,
 * both observing the same base. This exercises allocation + snapshot
 * preservation for same-origin localStorage/Web Locks consumers.
 *
 * Does NOT prove independent-browser or durable server concurrency.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { SystemPack } from '@/types/fabricator';
import {
  clearWorkshopPackHistory,
  commitWorkshopEngineeringRevision,
  listLocalWorkshopPackHistory,
} from '@/lib/fabricator/studio/workshopPackHistory';
import { saveCustomSystems } from '@/lib/fabricator/customSystemStorage';

const PACK_ID = 'fp-e2e-002-same-origin-rev';

function basePack(note: string): SystemPack {
  return {
    meta: {
      id: PACK_ID,
      name: 'FP-E2E-002 Same-Origin Pack',
      version: 1,
      description: note,
    },
    version: 1,
    profiles: [],
  } as unknown as SystemPack;
}

describe('FP-E2E-002 INT-T15 same-origin revision integrity', () => {
  beforeEach(() => {
    clearWorkshopPackHistory();
    saveCustomSystems([]);
  });

  it('preserves both revisions when two same-origin writers commit concurrently', async () => {
    const observedBase = 0;
    const [a, b] = await Promise.all([
      commitWorkshopEngineeringRevision(basePack('tab-a'), {
        ownerUserId: null,
        changeNote: 'tab-a',
        persistRemote: false,
        expectedBaseVersion: observedBase,
      }),
      commitWorkshopEngineeringRevision(basePack('tab-b'), {
        ownerUserId: null,
        changeNote: 'tab-b',
        persistRemote: false,
        expectedBaseVersion: observedBase,
      }),
    ]);

    expect(a.history.version).not.toBe(b.history.version);
    const history = listLocalWorkshopPackHistory(PACK_ID, null);
    const versions = history.map((h) => h.version);
    expect(versions).toEqual(expect.arrayContaining([a.history.version, b.history.version]));
    expect(new Set(versions).size).toBe(versions.length);
  });

  it('records methodology boundary: durable server persistence UNVERIFIED', () => {
    expect({
      sameOriginMultiTab: 'exercised',
      independentBrowserOrDevice: 'UNVERIFIED',
      durableServerConcurrentWrites: 'UNVERIFIED',
    }).toMatchObject({
      independentBrowserOrDevice: 'UNVERIFIED',
      durableServerConcurrentWrites: 'UNVERIFIED',
    });
  });
});
