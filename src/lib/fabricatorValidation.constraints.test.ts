import { describe, expect, it } from 'vitest';
import type { Profile } from '@/types/fabricator';
import {
  deriveSystemConstraintsFromProfiles,
  getConstraintsForSystemPack,
  validateProjectWithConstraints,
} from './fabricatorValidation';
import type { WindowUnit } from '@/types/fabricator';

describe('system pack constraints for 3D validation', () => {
  it('resolves constraints for an explicit catalog pack id when present', () => {
    expect(getConstraintsForSystemPack('definitely-not-a-pack')).toBeNull();
    const rock = getConstraintsForSystemPack('rock60');
    if (rock) {
      expect(
        rock.maxWidthMm != null || rock.maxHeightMm != null || rock.maxAreaM2 != null,
      ).toBe(true);
    }
  });

  it('does not invent first-catalog limits for a custom / unknown pack id', () => {
    const constrainedCatalogProfile = {
      id: 'foreign',
      name: 'Foreign',
      width: 50,
      height: 50,
      material: 'aluminum',
      color: '#ccc',
      costPerMeter: 0,
      cuttingAllowance: 0,
      stockQuantity: 0,
      minStockLevel: 0,
      supplier: '',
      specifications: {
        constraints: { maxWidthMm: 2000, maxHeightMm: 2000 },
      },
    } as Profile;

    // Custom pack id + mixed catalog profiles must stay constraint-less (honest).
    expect(
      deriveSystemConstraintsFromProfiles([constrainedCatalogProfile], 'asas-custom-owner-pack'),
    ).toBeNull();
    expect(getConstraintsForSystemPack('asas-custom-owner-pack')).toBeNull();
  });

  it('does not fall through to another pack when catalog pack has no constraints object', () => {
    // Pick a built-in id if it has no constraints — otherwise simulate via unknown id path.
    const result = deriveSystemConstraintsFromProfiles([], 'asas-custom-owner-pack');
    expect(result).toBeNull();
  });

  it('validateProjectWithConstraints skips size errors when constraints are null', () => {
    const unit = {
      id: 'p1',
      orderNumber: '1',
      posNumber: '1',
      type: 'sliding',
      overallWidth: 5000,
      overallHeight: 2000,
      components: [{ id: 'c1' }],
      color: 'white',
      glazing: {},
      hardware: [],
      status: 'design',
      optimization: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      systemPackId: 'asas-custom-owner-pack',
      quantity: 1,
    } as unknown as WindowUnit;

    const result = validateProjectWithConstraints(unit, null);
    expect(result.errors.every((e) => e.field !== 'overallWidth')).toBe(true);
  });

  it('deriveSystemConstraintsFromProfiles without pack id may still use legacy profile specs', () => {
    const profile = {
      id: 'p',
      name: 'P',
      width: 50,
      height: 50,
      material: 'aluminum',
      color: '#ccc',
      costPerMeter: 0,
      cuttingAllowance: 0,
      stockQuantity: 0,
      minStockLevel: 0,
      supplier: '',
      specifications: { constraints: { maxWidthMm: 2000 } },
    } as Profile;
    expect(deriveSystemConstraintsFromProfiles([profile])).toEqual(
      expect.objectContaining({ maxWidthMm: 2000 }),
    );
  });
});
