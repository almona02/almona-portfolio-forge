import { describe, expect, it } from 'vitest';
import type { Profile, WindowComponent } from '@/types/fabricator';
import { LedgerTransformError } from './ledgerTransformContract';
import {
  expandPhysicalCutsForPoseQuantity,
  physicalCutForOccurrence,
} from './physicalCutContract';

const profile: Profile = {
  id: 'PS-6601-FRAME',
  name: 'Frame',
  material: 'aluminum',
  width: 97,
  color: '#fff',
  costPerMeter: 10,
  cuttingAllowance: 3,
  stockQuantity: 0,
  minStockLevel: 0,
  supplier: 'x',
  profileRole: 'frame',
  specifications: { cuttingType: 'miter_45' },
} as Profile;

const component = {
  id: 'frame_top',
  type: 'frame',
  profile,
  quantity: 1,
  cuttingLengths: [1500],
  angles: [45],
} as unknown as WindowComponent;

describe('physicalCutContract (P1)', () => {
  it('applies catalogue cuttingAllowance once for physical length', () => {
    const cut = physicalCutForOccurrence(component, 0, profile, 'caluminium-ps');
    expect(cut.length).toBe(1503);
    expect(cut.angle).toBe(45);
    expect(cut.cutId).toBe('frame_top:0');
  });

  it('expands pose quantity as a multiset of shared cutIds', () => {
    const cuts = expandPhysicalCutsForPoseQuantity([component], 3, 'caluminium-ps');
    expect(cuts).toHaveLength(3);
    expect(cuts.every((c) => c.cutId === 'frame_top:0')).toBe(true);
    expect(cuts.every((c) => c.length === 1503)).toBe(true);
  });

  it('rejects component.quantity ≠ 1 as ambiguous', () => {
    const bad = { ...component, quantity: 2 } as unknown as WindowComponent;
    expect(() => expandPhysicalCutsForPoseQuantity([bad], 1, 'caluminium-ps')).toThrowError(
      LedgerTransformError,
    );
  });

  it('fails closed when a stamped ledgerTransform is malformed', () => {
    const broken = {
      ...profile,
      specifications: {
        ...profile.specifications,
        ledgerTransform: { borderPolicy: 'included', missingAngleDefaultDeg: Number.NaN },
      },
    } as Profile;
    expect(() => physicalCutForOccurrence(component, 0, broken, 'caluminium-ps')).toThrowError(
      LedgerTransformError,
    );
  });
});
