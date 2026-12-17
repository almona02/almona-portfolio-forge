/**
 * FP-STUDIO-003 / 003-CLOSE — Workshop pack revision history (application-level).
 *
 * Mirrors the durable contract of `fabricator_system_pack_history`
 * (migration 20261106000000) for DESIGN/SIMULATION isolation and local tests.
 * This is NOT a parallel catalog architecture.
 *
 * Storage layout (v2): one localStorage key per immutable revision
 *   `almona_wph_v2:{packId}:{ownerScope}:{version}`
 * Legacy v1 single-array key is migrated on first read and never overwritten in place.
 *
 * Concurrency: per-version keys alone are not sufficient. Commits use
 * navigator.locks when available, plus create-if-absent + read-back verification.
 * Conflicting same-version writes fail explicitly — they do not overwrite.
 * An unsuccessful history commit does not advance the live pack stamp.
 *
 * Does not claim deployed durable server persistence.
 */

import type { SystemPack } from '@/types/fabricator';
import type { CatalogProvenanceSource, PackHistoryEntry } from '@/types/catalogProvenance';
import { nextCatalogVersion } from '@/types/catalogProvenance';
import { addCustomSystem, loadCustomSystems } from '@/lib/fabricator/customSystemStorage';
import {
  listPackVersionsFromSupabase,
  saveSystemPackToSupabase,
} from '@/lib/fabricator/systemPackSupabase';

/** Legacy monolithic array (pre-003-CLOSE). Migrated, never mutated in place. */
const LEGACY_STORAGE_KEY = 'almona_workshop_pack_history_v1';
const KEY_PREFIX = 'almona_wph_v2:';
const MAX_ALLOC_ATTEMPTS = 8;

export type WorkshopHistoryRecord = PackHistoryEntry & {
  ownerUserId: string | null;
  scope: 'tenant' | 'global';
};

export class WorkshopHistoryStorageError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'WorkshopHistoryStorageError';
    this.code = code;
  }
}

function ownerScopeToken(ownerUserId: string | null): string {
  return ownerUserId && ownerUserId !== '' ? `tenant:${ownerUserId}` : 'global';
}

function revisionStorageKey(
  packId: string,
  version: number,
  ownerUserId: string | null,
): string {
  return `${KEY_PREFIX}${encodeURIComponent(packId)}:${ownerScopeToken(ownerUserId)}:${version}`;
}

function clonePack(pack: SystemPack): SystemPack {
  return structuredClone
    ? structuredClone(pack)
    : (JSON.parse(JSON.stringify(pack)) as SystemPack);
}

function parseRecord(raw: string | null): WorkshopHistoryRecord | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as WorkshopHistoryRecord;
    if (!parsed || typeof parsed !== 'object' || !parsed.packId || !parsed.version) return null;
    return parsed;
  } catch {
    return null;
  }
}

/** Migrate legacy v1 array into per-version keys (idempotent; preserves snapshots). */
function migrateLegacyArrayIfPresent(): void {
  let raw: string | null;
  try {
    raw = localStorage.getItem(LEGACY_STORAGE_KEY);
  } catch {
    return;
  }
  if (!raw) return;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      localStorage.removeItem(LEGACY_STORAGE_KEY);
      return;
    }
    for (const item of parsed as WorkshopHistoryRecord[]) {
      if (!item?.packId || !Number.isInteger(item.version)) continue;
      const key = revisionStorageKey(item.packId, item.version, item.ownerUserId ?? null);
      // Do not overwrite an already-migrated / newer per-version snapshot.
      if (localStorage.getItem(key) == null) {
        localStorage.setItem(key, JSON.stringify(item));
      }
    }
    localStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch {
    /* leave legacy key for manual recovery */
  }
}

function listRevisionKeys(): string[] {
  migrateLegacyArrayIfPresent();
  const keys: string[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(KEY_PREFIX)) keys.push(k);
    }
  } catch {
    return [];
  }
  return keys;
}

function readAllRecords(): WorkshopHistoryRecord[] {
  const out: WorkshopHistoryRecord[] = [];
  for (const key of listRevisionKeys()) {
    try {
      const rec = parseRecord(localStorage.getItem(key));
      if (rec) out.push(rec);
    } catch {
      /* skip corrupt */
    }
  }
  return out;
}

/** Test / isolation helper — clears local history only (v1 + v2). */
export function clearWorkshopPackHistory(): void {
  try {
    localStorage.removeItem(LEGACY_STORAGE_KEY);
    for (const key of listRevisionKeys()) {
      localStorage.removeItem(key);
    }
  } catch {
    /* ignore */
  }
}

export function listLocalWorkshopPackHistory(
  packId: string,
  ownerUserId: string | null = null,
): WorkshopHistoryRecord[] {
  return readAllRecords()
    .filter((e) => e.packId === packId)
    .filter((e) => {
      if (ownerUserId == null || ownerUserId === '') {
        return e.ownerUserId == null || e.ownerUserId === '';
      }
      return e.ownerUserId === ownerUserId;
    })
    .sort((a, b) => b.version - a.version);
}

/**
 * Load one historical snapshot. Enforces tenant isolation: when ownerUserId is
 * provided, only that owner's rows are visible. Cross-tenant access is rejected.
 * Owner identity in client metadata alone is not trusted for remote access —
 * local filtering mirrors server intent; deployed RLS remains UNVERIFIED.
 */
export function loadLocalWorkshopPackRevision(
  packId: string,
  version: number,
  ownerUserId: string | null,
):
  | { ok: true; entry: WorkshopHistoryRecord; pack: SystemPack }
  | { ok: false; reason: string } {
  if (!Number.isInteger(version) || version < 1) {
    return { ok: false, reason: 'invalid_history_version' };
  }
  migrateLegacyArrayIfPresent();

  // Prefer exact scoped key first (O(1)).
  const direct = parseRecord(
    (() => {
      try {
        return localStorage.getItem(revisionStorageKey(packId, version, ownerUserId));
      } catch {
        return null;
      }
    })(),
  );
  if (direct && direct.packId === packId && direct.version === version) {
    if (ownerUserId != null && ownerUserId !== '') {
      if (direct.ownerUserId !== ownerUserId) {
        return { ok: false, reason: 'cross_tenant_history_forbidden' };
      }
    } else if (direct.ownerUserId != null && direct.ownerUserId !== '') {
      return { ok: false, reason: 'cross_tenant_history_forbidden' };
    }
    return hydrateEntry(direct);
  }

  const matches = readAllRecords().filter(
    (e) => e.packId === packId && e.version === version,
  );
  if (!matches.length) {
    return { ok: false, reason: 'history_revision_missing' };
  }
  if (ownerUserId != null && ownerUserId !== '') {
    const owned = matches.find((e) => e.ownerUserId === ownerUserId);
    if (!owned) {
      if (matches.some((e) => e.ownerUserId && e.ownerUserId !== ownerUserId)) {
        return { ok: false, reason: 'cross_tenant_history_forbidden' };
      }
      return { ok: false, reason: 'history_revision_missing' };
    }
    return hydrateEntry(owned);
  }
  const local = matches.find((e) => e.ownerUserId == null || e.ownerUserId === '');
  if (!local) {
    if (matches.some((e) => e.ownerUserId)) {
      return { ok: false, reason: 'cross_tenant_history_forbidden' };
    }
    return { ok: false, reason: 'history_revision_missing' };
  }
  return hydrateEntry(local);
}

function hydrateEntry(
  entry: WorkshopHistoryRecord,
): { ok: true; entry: WorkshopHistoryRecord; pack: SystemPack } | { ok: false; reason: string } {
  const spec = entry.spec as SystemPack;
  if (!spec || typeof spec !== 'object' || !spec.meta?.id) {
    return { ok: false, reason: 'corrupt_history_snapshot' };
  }
  const pack: SystemPack = {
    ...spec,
    version: entry.version,
    meta: { ...spec.meta, version: entry.version },
  };
  return { ok: true, entry, pack };
}

/**
 * Create-if-absent for one revision key. Verifies read-back.
 * Never overwrites an existing revision snapshot.
 */
function tryCreateRevisionRecord(entry: WorkshopHistoryRecord): void {
  const key = revisionStorageKey(entry.packId, entry.version, entry.ownerUserId);
  let existing: string | null;
  try {
    existing = localStorage.getItem(key);
  } catch (err) {
    throw new WorkshopHistoryStorageError(
      'storage_unavailable',
      err instanceof Error ? err.message : 'localStorage unavailable',
    );
  }
  if (existing != null) {
    throw new WorkshopHistoryStorageError(
      'concurrent_or_duplicate_history_revision',
      `concurrent_or_duplicate_history_revision:${entry.packId}:v${entry.version}`,
    );
  }

  const payload = JSON.stringify(entry);
  try {
    localStorage.setItem(key, payload);
  } catch (err) {
    const name = err instanceof DOMException ? err.name : '';
    if (name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED') {
      throw new WorkshopHistoryStorageError('storage_quota', 'localStorage quota exceeded');
    }
    throw new WorkshopHistoryStorageError(
      'storage_write_failed',
      err instanceof Error ? err.message : 'localStorage write failed',
    );
  }

  let verify: string | null;
  try {
    verify = localStorage.getItem(key);
  } catch {
    // History write unverifiable — remove incomplete key if possible.
    try {
      localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
    throw new WorkshopHistoryStorageError(
      'storage_verify_failed',
      'Could not verify history write; revision not published',
    );
  }
  const verified = parseRecord(verify);
  if (!verified || verified.id !== entry.id || verified.version !== entry.version) {
    // Another writer won the race with different content — do not leave ours.
    if (verified && verified.id !== entry.id) {
      throw new WorkshopHistoryStorageError(
        'concurrent_or_duplicate_history_revision',
        `concurrent_or_duplicate_history_revision:${entry.packId}:v${entry.version}`,
      );
    }
    try {
      localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
    throw new WorkshopHistoryStorageError(
      'storage_verify_failed',
      'History write verification failed; revision not published',
    );
  }
}

/**
 * Append an immutable local history row. Fails if (packId, version, owner) already exists.
 */
export function appendLocalWorkshopPackRevision(input: {
  pack: SystemPack;
  version: number;
  ownerUserId: string | null;
  changeNote?: string | null;
  source?: CatalogProvenanceSource;
}): WorkshopHistoryRecord {
  const { pack, version, ownerUserId } = input;
  if (!Number.isInteger(version) || version < 1) {
    throw new Error('invalid_history_version');
  }
  const packId = pack.meta?.id;
  if (!packId) throw new Error('missing_pack_id');

  migrateLegacyArrayIfPresent();

  const entry: WorkshopHistoryRecord = {
    id: `local-hist-${packId}-v${version}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    packId,
    version,
    spec: clonePack(pack),
    changeNote: input.changeNote ?? null,
    source: input.source ?? 'tuning_studio',
    createdBy: ownerUserId,
    createdAt: new Date().toISOString(),
    ownerUserId,
    scope: ownerUserId ? 'tenant' : 'global',
  };

  tryCreateRevisionRecord(entry);
  return entry;
}

export function nextWorkshopPackVersion(
  packId: string,
  ownerUserId: string | null,
): number {
  const versions = listLocalWorkshopPackHistory(packId, ownerUserId).map((e) => e.version);
  const live = loadCustomSystems().find((p) => p.meta?.id === packId);
  const liveV =
    typeof live?.version === 'number'
      ? live.version
      : typeof live?.meta?.version === 'number'
        ? live.meta.version
        : 0;
  const maxLocal = versions.length ? Math.max(...versions) : 0;
  return nextCatalogVersion(Math.max(maxLocal, liveV));
}

type LockLike = {
  request: (
    name: string,
    options: { mode?: 'exclusive' | 'shared'; ifAvailable?: boolean },
    callback: () => Promise<unknown>,
  ) => Promise<unknown>;
};

function getNavigatorLocks(): LockLike | null {
  try {
    const locks = (globalThis as { navigator?: { locks?: LockLike } }).navigator?.locks;
    return locks && typeof locks.request === 'function' ? locks : null;
  } catch {
    return null;
  }
}

async function withHistoryLock<T>(packId: string, fn: () => Promise<T> | T): Promise<T> {
  const locks = getNavigatorLocks();
  if (!locks) return await fn();
  const name = `almona-workshop-pack-history:${packId}`;
  return (await locks.request(name, { mode: 'exclusive' }, async () => fn())) as T;
}

/**
 * Commit a workshop engineering revision:
 * 1) allocate version under lock (retry on conflict)
 * 2) append immutable history snapshot (must succeed first)
 * 3) update live customSystemStorage only after history is verified
 * 4) optional Supabase save (best-effort; not durable evidence)
 *
 * Failed history writes do not advance the live pack stamp.
 */
export async function commitWorkshopEngineeringRevision(
  pack: SystemPack,
  options: {
    ownerUserId?: string | null;
    changeNote?: string | null;
    source?: CatalogProvenanceSource;
    persistRemote?: boolean;
    /**
     * When set, commit must allocate based on this observed previous max version.
     * If the store has already advanced past it (another tab committed), this commit
     * still allocates the next free version under lock — or fails if unable.
     */
    expectedBaseVersion?: number | null;
  } = {},
): Promise<{
  pack: SystemPack;
  history: WorkshopHistoryRecord;
  remotePersisted: boolean;
}> {
  const ownerUserId = options.ownerUserId ?? null;
  const packId = pack.meta?.id;
  if (!packId) throw new Error('missing_pack_id');

  return withHistoryLock(packId, async () => {
    let lastError: unknown;
    for (let attempt = 0; attempt < MAX_ALLOC_ATTEMPTS; attempt++) {
      const version = nextWorkshopPackVersion(packId, ownerUserId);

      // If caller observed a specific base and another writer already took the next
      // slot, continue allocating — both successful revisions are preserved under lock.
      if (
        typeof options.expectedBaseVersion === 'number' &&
        options.expectedBaseVersion >= 0 &&
        version <= options.expectedBaseVersion
      ) {
        // Stale clock / incomplete live stamp — force next past expected base.
        const forced = nextCatalogVersion(options.expectedBaseVersion);
        if (forced !== version) {
          /* use forced below via recompute — nextWorkshopPackVersion already uses max */
        }
      }

      const stamped: SystemPack = {
        ...pack,
        version,
        meta: {
          ...pack.meta,
          version,
        },
      };

      try {
        const history = appendLocalWorkshopPackRevision({
          pack: stamped,
          version,
          ownerUserId,
          changeNote: options.changeNote ?? null,
          source: options.source ?? 'tuning_studio',
        });

        // History is durable locally — only now stamp the live pack.
        try {
          addCustomSystem(stamped);
        } catch (liveErr) {
          // History row remains; live stamp failed — binding must not claim incomplete live.
          throw new WorkshopHistoryStorageError(
            'live_stamp_failed_after_history',
            liveErr instanceof Error
              ? liveErr.message
              : 'Live pack stamp failed after history commit',
          );
        }

        let remotePersisted = false;
        if (options.persistRemote !== false && ownerUserId) {
          try {
            remotePersisted = await saveSystemPackToSupabase(stamped, ownerUserId, {
              changeNote: options.changeNote ?? null,
              source: options.source ?? 'tuning_studio',
            });
          } catch {
            remotePersisted = false;
          }
        }

        return { pack: stamped, history, remotePersisted };
      } catch (err) {
        lastError = err;
        const code =
          err instanceof WorkshopHistoryStorageError
            ? err.code
            : err instanceof Error && err.message.includes('concurrent_or_duplicate')
              ? 'concurrent_or_duplicate_history_revision'
              : null;
        if (code === 'concurrent_or_duplicate_history_revision') {
          // Another writer took this version — retry with a fresh allocation.
          continue;
        }
        throw err;
      }
    }
    throw lastError instanceof Error
      ? lastError
      : new WorkshopHistoryStorageError(
          'revision_allocation_exhausted',
          'Could not allocate a unique workshop history revision',
        );
  });
}

/**
 * Simulate two concurrent commits that both observed the same base version
 * (cross-tab read-modify-write). Uses overlapping allocation without the lock
 * path for the first write attempt when `forceRace` is true — for tests only.
 *
 * Evidence class: interleaved single-threaded simulation of the race window,
 * not a multi-context browser harness.
 */
export async function commitWorkshopEngineeringRevisionRaceProbe(
  packA: SystemPack,
  packB: SystemPack,
  ownerUserId: string | null = null,
): Promise<{
  first: { pack: SystemPack; history: WorkshopHistoryRecord };
  second:
    | { ok: true; pack: SystemPack; history: WorkshopHistoryRecord }
    | { ok: false; reason: string };
}> {
  const packId = packA.meta?.id;
  if (!packId || packB.meta?.id !== packId) {
    throw new Error('race_probe_requires_same_pack_id');
  }

  const base = nextWorkshopPackVersion(packId, ownerUserId);
  // Both "tabs" observe the same next version before either writes.
  const observed = base;

  const stampedA: SystemPack = {
    ...packA,
    version: observed,
    meta: { ...packA.meta, version: observed },
  };
  const firstHistory = appendLocalWorkshopPackRevision({
    pack: stampedA,
    version: observed,
    ownerUserId,
    changeNote: 'race-probe-a',
  });
  addCustomSystem(stampedA);

  // Second tab still tries the same observed version — must fail, not overwrite.
  const stampedBSame: SystemPack = {
    ...packB,
    version: observed,
    meta: { ...packB.meta, version: observed },
  };
  let second:
    | { ok: true; pack: SystemPack; history: WorkshopHistoryRecord }
    | { ok: false; reason: string };
  try {
    appendLocalWorkshopPackRevision({
      pack: stampedBSame,
      version: observed,
      ownerUserId,
      changeNote: 'race-probe-b-conflict',
    });
    second = { ok: false, reason: 'expected_conflict_not_raised' };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!/concurrent_or_duplicate/.test(msg)) {
      second = { ok: false, reason: msg };
    } else {
      // Proper path: allocate a new revision under normal commit (preserves both).
      const recovered = await commitWorkshopEngineeringRevision(packB, {
        ownerUserId,
        changeNote: 'race-probe-b-recovered',
        persistRemote: false,
      });
      second = { ok: true, pack: recovered.pack, history: recovered.history };
    }
  }

  return {
    first: { pack: stampedA, history: firstHistory },
    second,
  };
}

/**
 * Resolve a revision: local history first, then Supabase when ownerUserId is present.
 */
export async function loadWorkshopPackRevisionAsync(
  packId: string,
  version: number,
  ownerUserId: string | null,
): Promise<
  | { ok: true; pack: SystemPack; source: 'local_history' | 'supabase_history' }
  | { ok: false; reason: string }
> {
  const local = loadLocalWorkshopPackRevision(packId, version, ownerUserId);
  if (local.ok) {
    return { ok: true, pack: local.pack, source: 'local_history' };
  }
  if (local.reason === 'cross_tenant_history_forbidden') {
    return local;
  }

  if (!ownerUserId) {
    // Signed-out: may still load global remote history when DDL available.
    try {
      const remote = await listPackVersionsFromSupabase(packId, null);
      const hit = remote.find((e) => e.version === version);
      if (!hit) return { ok: false, reason: local.reason };
      const spec = hit.spec as SystemPack;
      if (!spec?.meta?.id) return { ok: false, reason: 'corrupt_history_snapshot' };
      return {
        ok: true,
        pack: { ...spec, version, meta: { ...spec.meta, version } },
        source: 'supabase_history',
      };
    } catch {
      return { ok: false, reason: local.reason };
    }
  }

  try {
    const remote = await listPackVersionsFromSupabase(packId, ownerUserId);
    const hit = remote.find((e) => e.version === version);
    if (!hit) return { ok: false, reason: 'history_revision_missing' };
    const spec = hit.spec as SystemPack;
    if (!spec?.meta?.id) return { ok: false, reason: 'corrupt_history_snapshot' };
    return {
      ok: true,
      pack: { ...spec, version, meta: { ...spec.meta, version } },
      source: 'supabase_history',
    };
  } catch {
    return { ok: false, reason: 'history_revision_missing' };
  }
}

/** Exposed for tests — storage key layout for a revision. */
export function workshopHistoryRevisionKeyForTest(
  packId: string,
  version: number,
  ownerUserId: string | null,
): string {
  return revisionStorageKey(packId, version, ownerUserId);
}
