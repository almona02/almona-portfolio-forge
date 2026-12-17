import type { SystemPack } from '@/types/fabricator';
import type { PackProvenance } from '@/types/catalogProvenance';
import {
    archiveSystemPackInSupabase,
    deleteSystemPackFromSupabase,
    loadCustomSystemsFromSupabase,
    saveSystemPackToSupabase,
} from './systemPackSupabase';

const STORAGE_KEY = 'almona_custom_systems_v2';
const USE_SUPABASE = true; // Toggle to enable/disable Supabase sync

export type StoredSystemPack = SystemPack & {
  createdAt?: string;
  updatedAt?: string;
  version?: number;
  isArchived?: boolean;
  /** Live-row provenance, refreshed from Supabase after every save. */
  provenance?: PackProvenance;
};

const migrate = (systems: unknown[]): StoredSystemPack[] => {
  if (!Array.isArray(systems)) return [];
  return systems.map((s) => {
    const sys = s as Record<string, unknown>;
    return {
    ...sys,
    version: sys.version || 2,
    createdAt: sys.createdAt || new Date().toISOString(),
    updatedAt: sys.updatedAt || new Date().toISOString(),
  } as StoredSystemPack;
  });
};

// Synchronous version (for backward compatibility)
export const loadCustomSystems = (): StoredSystemPack[] => {
  try {
    const data = localStorage.getItem(STORAGE_KEY);
    if (!data) return [];
    const parsed = JSON.parse(data) as unknown;
    return migrate(Array.isArray(parsed) ? parsed : []);
  } catch (e) {
    console.error('Failed to load custom systems:', e);
    return [];
  }
};

// Async version with Supabase sync
export const loadCustomSystemsAsync = async (userId?: string | null): Promise<StoredSystemPack[]> => {
  // Try Supabase first if enabled
  if (USE_SUPABASE && userId) {
    try {
      const supabaseSystems = await loadCustomSystemsFromSupabase(userId);
      if (supabaseSystems.length > 0) {
        // Also sync to localStorage as backup
        saveCustomSystems(supabaseSystems);
        return supabaseSystems;
      }
    } catch (e) {
      console.warn('Failed to load from Supabase, falling back to localStorage:', e);
    }
  }

  // Fallback to localStorage
  return loadCustomSystems();
};

export const saveCustomSystems = (systems: StoredSystemPack[]): void => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(systems));
  } catch (e) {
    console.error('Failed to save custom systems:', e);
  }
};

// Synchronous version (for backward compatibility)
export const addCustomSystem = (system: SystemPack): StoredSystemPack[] => {
  const existing = loadCustomSystems();
  // FP-STUDIO-003 — preserve stamped engineering revision when provided.
  // Legacy callers without a version keep the historical default of 2.
  const metaVersion =
    typeof system.meta?.version === 'number' && Number.isInteger(system.meta.version)
      ? system.meta.version
      : undefined;
  const stampedVersion =
    typeof system.version === 'number' && Number.isInteger(system.version) && system.version >= 1
      ? system.version
      : typeof metaVersion === 'number' && metaVersion >= 1
        ? metaVersion
        : 2;
  const newSystem: StoredSystemPack = {
    ...system,
    meta: {
      ...system.meta,
      id: system.meta.id || `custom_${Date.now()}`,
      version: stampedVersion,
    },
    version: stampedVersion,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  const updated = [...existing.filter((s) => s.meta.id !== newSystem.meta.id), newSystem];
  saveCustomSystems(updated);
  return updated;
};

// Async version with Supabase sync + UP-07 owned UUID materialize when signed in
export const addCustomSystemAsync = async (
  system: SystemPack,
  userId?: string | null
): Promise<StoredSystemPack[]> => {
  let packToStore: SystemPack = system;
  let materializeNote: string | null = null;

  if (userId) {
    try {
      const { materializeOwnedProfilesFromPack } = await import(
        '@/lib/fabricator/inventory/materializeOwnedProfiles'
      );
      const materialized = await materializeOwnedProfilesFromPack(system, userId);
      if (materialized.ok) {
        packToStore = materialized.pack;
        if (materialized.materializedCount > 0) {
          materializeNote = `Materialized ${materialized.materializedCount} owned profile UUID(s).`;
        }
      } else {
        console.warn('[customSystemStorage] materialize deferred:', materialized.error);
        materializeNote = materialized.error;
      }
    } catch (err) {
      console.warn('[customSystemStorage] materialize failed:', err);
    }
  }

  const existing = loadCustomSystems();
  const metaVersion =
    typeof packToStore.meta?.version === 'number' && Number.isInteger(packToStore.meta.version)
      ? packToStore.meta.version
      : undefined;
  const stampedVersion =
    typeof packToStore.version === 'number' && Number.isInteger(packToStore.version) && packToStore.version >= 1
      ? packToStore.version
      : typeof metaVersion === 'number' && metaVersion >= 1
        ? metaVersion
        : 2;
  const newSystem: StoredSystemPack = {
    ...packToStore,
    meta: {
      ...packToStore.meta,
      id: packToStore.meta.id || `custom_${Date.now()}`,
      version: stampedVersion,
    },
    version: stampedVersion,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  let updated = [...existing.filter((s) => s.meta.id !== newSystem.meta.id), newSystem];

  // Save to localStorage (with UUID ids when materialize succeeded)
  saveCustomSystems(updated);

  // Sync pack to Supabase if enabled
  if (USE_SUPABASE && userId) {
    const saved = await saveSystemPackToSupabase(newSystem, userId);
    if (!saved) throw new Error('System pack could not be saved to the workshop database. Retry saving before using it in a project.');
    // Refresh the local mirror from the versioned source of truth so the
    // stored version/provenance never goes stale behind the live row.
    try {
      const fresh = await loadCustomSystemsFromSupabase(userId);
      const match = fresh.find((pack) => pack.meta.id === newSystem.meta.id);
      if (match) {
        const stamped: StoredSystemPack = {
          ...newSystem,
          version: match.version ?? newSystem.version,
          updatedAt: match.updatedAt ?? newSystem.updatedAt,
          provenance: match.provenance ?? newSystem.provenance,
        };
        updated = updated.map((pack) => (pack.meta.id === newSystem.meta.id ? stamped : pack));
        saveCustomSystems(updated);
        newSystem.provenance = stamped.provenance;
        newSystem.version = stamped.version;
        newSystem.updatedAt = stamped.updatedAt;
      }
    } catch (refreshError) {
      console.warn('[customSystemStorage] provenance refresh deferred:', refreshError);
    }
  }

  if (materializeNote) {
    (updated as StoredSystemPack[] & {
      __materializeNote?: string;
      __savedPack?: StoredSystemPack;
    }).__materializeNote = materializeNote;
  }
  (updated as StoredSystemPack[] & { __savedPack?: StoredSystemPack }).__savedPack = newSystem;

  return updated;
};

// Synchronous version (for backward compatibility)
export const deleteCustomSystem = (id: string): StoredSystemPack[] => {
  const existing = loadCustomSystems();
  const updated = existing.filter((s) => s.meta.id !== id);
  saveCustomSystems(updated);
  return updated;
};

// Async version with Supabase sync
export const deleteCustomSystemAsync = async (
  id: string,
  userId?: string | null
): Promise<StoredSystemPack[]> => {
  await Promise.resolve(); // Satisfy require-await; sync logic with fire-and-forget Supabase
  const existing = loadCustomSystems();
  const updated = existing.filter((s) => s.meta.id !== id);
  saveCustomSystems(updated);

  // Delete from Supabase if enabled (fire and forget)
  if (USE_SUPABASE && userId) {
    deleteSystemPackFromSupabase(id, userId).catch((e) => {
      console.warn('Failed to delete from Supabase:', e);
    });
  }

  return updated;
};

// Synchronous version (for backward compatibility)
export const archiveCustomSystem = (id: string): StoredSystemPack[] => {
  const existing = loadCustomSystems();
  const updated = existing.map((s) =>
    s.meta.id === id ? { ...s, isArchived: true, updatedAt: new Date().toISOString() } : s,
  );
  saveCustomSystems(updated);
  return updated;
};

// Async version with Supabase sync
export const archiveCustomSystemAsync = async (
  id: string,
  userId?: string | null
): Promise<StoredSystemPack[]> => {
  await Promise.resolve(); // Satisfy require-await; sync logic with fire-and-forget Supabase
  const existing = loadCustomSystems();
  const updated = existing.map((s) =>
    s.meta.id === id ? { ...s, isArchived: true, updatedAt: new Date().toISOString() } : s,
  );
  saveCustomSystems(updated);

  // Archive in Supabase if enabled (fire and forget)
  if (USE_SUPABASE && userId) {
    archiveSystemPackInSupabase(id, userId).catch((e) => {
      console.warn('Failed to archive in Supabase:', e);
    });
  }

  return updated;
};

// Synchronous version (for backward compatibility)
export const duplicateCustomSystem = (id: string): StoredSystemPack[] => {
  const existing = loadCustomSystems();
  const source = existing.find((s) => s.meta.id === id);
  if (!source) return existing;
  const copy: StoredSystemPack = {
    ...source,
    meta: {
      ...source.meta,
      id: `custom_${Date.now()}`,
      name: `${source.meta.name || 'Custom System'} (Copy)`,
    },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  const updated = [...existing, copy];
  saveCustomSystems(updated);
  return updated;
};

// Async version with Supabase sync
export const duplicateCustomSystemAsync = async (
  id: string,
  userId?: string | null
): Promise<StoredSystemPack[]> => {
  await Promise.resolve(); // Satisfy require-await; sync logic with fire-and-forget Supabase
  const existing = loadCustomSystems();
  const source = existing.find((s) => s.meta.id === id);
  if (!source) return existing;
  const copy: StoredSystemPack = {
    ...source,
    meta: {
      ...source.meta,
      id: `custom_${Date.now()}`,
      name: `${source.meta.name || 'Custom System'} (Copy)`,
    },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  const updated = [...existing, copy];
  saveCustomSystems(updated);

  // Sync to Supabase if enabled (fire and forget)
  if (USE_SUPABASE && userId) {
    saveSystemPackToSupabase(copy, userId).catch((e) => {
      console.warn('Failed to sync duplicate to Supabase:', e);
    });
  }

  return updated;
};
