import { describe, expect, it } from 'vitest';
import type { SystemPack } from '@/types/fabricator';
import { packLooksUpvc, packMatchesMaterial } from './packMaterial';

const pack = (partial: Partial<SystemPack['meta']> & { id: string; name: string }): SystemPack =>
  ({
    meta: { brands: [], regions: [], ...partial },
    windowSystemSpec: {},
  }) as SystemPack;

describe('packMaterial', () => {
  it('classifies UPVC packs from category and brand tokens', () => {
    expect(packLooksUpvc(pack({ id: 'custom-1', name: 'My Pack', category: 'upvc_windows' }))).toBe(true);
    expect(packLooksUpvc(pack({ id: 'wintech-x', name: 'Wintech', brands: ['Wintech'] }))).toBe(true);
    expect(packLooksUpvc(pack({ id: 'rock60', name: 'ROCK 60', category: 'aluminum_windows' }))).toBe(false);
  });

  it('keeps custom aluminum packs visible for aluminum material', () => {
    const custom = pack({ id: 'custom-pack-abc', name: 'Owner Aluminum', brands: ['ALMONA'] });
    expect(packMatchesMaterial(custom, 'aluminum')).toBe(true);
    expect(packMatchesMaterial(custom, 'upvc')).toBe(false);
  });
});
