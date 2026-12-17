import { describe, expect, it } from 'vitest';
import type { EgyptianPattern } from '@/data/egyptian-window-patterns';
import type { SystemPack, WindowUnit } from '@/types/fabricator';
import { buildBomCacheIdentity } from './bomCacheIdentity';

const baseUnit = {
  id: 'pose-1',
  overallWidth: 1200,
  overallHeight: 1400,
  type: 'casement',
  systemPackId: 'caluminium-ps',
  quantity: 1,
  components: [
    {
      id: 'c1',
      profileId: 'PS-6601-FRAME',
      role: 'frame',
      length: 1200,
      quantity: 1,
      cuttingLengths: [1200],
      angles: [45, 45],
    },
  ],
  hardware: [{ id: 'h1', supplierCode: 'H-1', quantity: 2, price: 10 }],
  glazing: { type: '6mm Clear', thickness: 6 },
} as unknown as WindowUnit;

const pattern = {
  id: 'pat-1',
  name: 'Test',
  compatibleSystems: ['caluminium-ps'],
} as unknown as EgyptianPattern;

const pack = {
  id: 'caluminium-ps',
  meta: { id: 'caluminium-ps', version: 1 },
  profiles: [{ id: 'PS-6601-FRAME', role: 'frame' }],
} as unknown as SystemPack;

describe('buildBomCacheIdentity (FP-029 W1-B)', () => {
  it('changes when component data changes', () => {
    const a = buildBomCacheIdentity(baseUnit, pattern, pack);
    const b = buildBomCacheIdentity(
      {
        ...baseUnit,
        components: [
          {
            ...baseUnit.components![0],
            cuttingLengths: [1300],
          },
        ],
      } as WindowUnit,
      pattern,
      pack,
    );
    expect(a).not.toBe(b);
  });

  it('changes when hardware, glazing, or price revision changes', () => {
    const a = buildBomCacheIdentity(baseUnit, pattern, pack, {}, { priceRevision: 1 });
    const hw = buildBomCacheIdentity(
      {
        ...baseUnit,
        hardware: [{ id: 'h1', supplierCode: 'H-1', quantity: 3 }],
      } as unknown as WindowUnit,
      pattern,
      pack,
      {},
      { priceRevision: 1 },
    );
    const glaze = buildBomCacheIdentity(
      { ...baseUnit, glazing: { type: '24mm IGU 6/12/6', thickness: 24 } } as WindowUnit,
      pattern,
      pack,
      {},
      { priceRevision: 1 },
    );
    const price = buildBomCacheIdentity(baseUnit, pattern, pack, {}, { priceRevision: 2 });
    expect(a).not.toBe(hw);
    expect(a).not.toBe(glaze);
    expect(a).not.toBe(price);
  });

  it('includes catalogue/rule versions from qualification context', () => {
    const a = buildBomCacheIdentity(baseUnit, pattern, pack, {
      catalogueVersion: 'cat-1',
      ruleVersion: 'rule-1',
    });
    const b = buildBomCacheIdentity(baseUnit, pattern, pack, {
      catalogueVersion: 'cat-2',
      ruleVersion: 'rule-1',
    });
    expect(a).not.toBe(b);
  });
});
