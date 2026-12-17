import { describe, expect, it, vi, beforeEach } from 'vitest';
import {
  findSystemPack,
  findCatalogSystemPack,
  resolveCatalogProfiles,
  catalogProfilesOrEmpty,
  isCatalogProfileCode,
} from './CatalogResolver';
import type { SystemPack } from '@/types/fabricator';

const customLoader = vi.fn(() => [] as SystemPack[]);

vi.mock('@/lib/fabricator/customSystemStorage', () => ({
  loadCustomSystems: () => customLoader(),
}));

describe('CatalogResolver (UP-06 / FP-STUDIO-001)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    customLoader.mockReturnValue([]);
  });

  it('resolves a known catalog pack without substitution', () => {
    const result = findSystemPack('rock60');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.pack.meta.id).toBe('rock60');
    expect(result.source).toBe('catalog');
  });

  it('prefers workshop/custom overlay over built-in catalog for the same meta.id', () => {
    customLoader.mockReturnValue([
      {
        meta: { id: 'rock60', name: 'Studio draft', version: 2 },
        profiles: [{ id: 'STUDIO-FRAME', profileRole: 'frame', width: 70, height: 70 } as never],
      } as unknown as SystemPack,
    ]);
    const live = findSystemPack('rock60');
    expect(live.ok).toBe(true);
    if (!live.ok) return;
    expect(live.source).toBe('custom');
    expect(live.pack.profiles?.[0]?.id).toBe('STUDIO-FRAME');

    const catalogOnly = findCatalogSystemPack('rock60');
    expect(catalogOnly.ok).toBe(true);
    if (!catalogOnly.ok) return;
    expect(catalogOnly.source).toBe('catalog');
  });

  it('fails closed on unknown pack id (no ROCK60 / first-pack fallback)', () => {
    const result = findSystemPack('does-not-exist-pack');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe('UNKNOWN_SYSTEM_PACK');
    expect(result.error.message).not.toMatch(/rock60/i);
  });

  it('fails closed when pack id is missing', () => {
    expect(findSystemPack(undefined).ok).toBe(false);
    expect(findSystemPack('').ok).toBe(false);
  });

  it('resolves ROCK60 catalog profiles from template (not empty pack.profiles)', () => {
    const result = resolveCatalogProfiles('rock60');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.profiles.length).toBeGreaterThan(0);
    expect(result.profiles.every((p) => isCatalogProfileCode(p.id))).toBe(true);
  });

  it('catalogProfilesOrEmpty returns [] for unknown packs', () => {
    expect(catalogProfilesOrEmpty('nope')).toEqual([]);
  });

  it('treats UUIDs as owned inventory ids, not catalog codes', () => {
    expect(isCatalogProfileCode('RC 6111-8')).toBe(true);
    expect(isCatalogProfileCode('a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11')).toBe(false);
  });
});
