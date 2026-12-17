import { describe, expect, it } from 'vitest';
import {
  assertManufacturingRelease,
  assertSystemCompatibility,
  resolveSystemCompatibility,
  SystemCompatibilityError,
} from './SystemCompatibilityResolver';
import { WAVE1_ALUMINIUM, WAVE1_UPVC } from './approvedWave1Systems';

describe('SystemCompatibilityResolver (FP-029 W1-A/W1-E rework)', () => {
  it('names the two Wave 1 nominated systems (1 aluminium, 1 UPVC)', () => {
    expect(WAVE1_ALUMINIUM.systemPackId).toBe('caluminium-ps');
    expect(WAVE1_ALUMINIUM.materialFamily).toBe('aluminium');
    expect(WAVE1_UPVC.systemPackId).toBe('kompen_60_eco');
    expect(WAVE1_UPVC.materialFamily).toBe('upvc');
    expect(WAVE1_UPVC.frameProfileId).toBe('KOMPEN-60-FRAME');
  });

  it('resolves caluminium-ps catalogue identity but keeps manufacturing release blocked', () => {
    const result = resolveSystemCompatibility({
      systemPackId: 'caluminium-ps',
      frameProfileId: 'PS-6601-FRAME',
      sashProfileId: 'PS-5600-SASH',
      beadProfileId: 'PS-6601-BEAD',
      hardwareKitId: 'kit-caluminium-ps-standard',
      glazingType: '6mm Clear',
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.manufacturingReleaseAllowed).toBe(false);
      expect(result.manufacturingBlockReason).toMatch(/W1-E BLOCK/i);
      expect(result.system.cuttingEvidence).toBe('pending_external_fixture');
      expect(result.system.manufacturingAuthorityStatus).toBe('unavailable');
    }
  });

  it('resolves kompen_60_eco with real KOMPEN-60-* profile ids', () => {
    const result = resolveSystemCompatibility({
      systemPackId: 'kompen_60_eco',
      frameProfileId: 'KOMPEN-60-FRAME',
      sashProfileId: 'KOMPEN-60-SASH',
      beadProfileId: 'KOMPEN-60-GLAZING-BEAD-DOUBLE',
      glazingType: '24mm IGU 4/16/4',
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.priceRevision).toBeNull();
      expect(result.manufacturingReleaseAllowed).toBe(false);
    }
  });

  it('W1-E BLOCKS when manufacturing authority is required', () => {
    const result = resolveSystemCompatibility({
      systemPackId: 'caluminium-ps',
      frameProfileId: 'PS-6601-FRAME',
      sashProfileId: 'PS-5600-SASH',
      requireManufacturingAuthority: true,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('MANUFACTURING_AUTHORITY_UNAVAILABLE');
    }
  });

  it('assertManufacturingRelease reports W1-E BLOCK (does not fake approval)', () => {
    expect(() => assertManufacturingRelease('caluminium-ps')).toThrow(/W1-E BLOCK/i);
  });

  it('fails closed for ROCK60', () => {
    const result = resolveSystemCompatibility({
      systemPackId: 'rock60',
      frameProfileId: 'RC-6111-8',
      sashProfileId: 'RC-6122',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('UNAPPROVED_SYSTEM');
    }
  });

  it('fails closed for unsupported frame/sash combinations', () => {
    const result = resolveSystemCompatibility({
      systemPackId: 'caluminium-ps',
      frameProfileId: 'PS-6601-FRAME',
      sashProfileId: 'WRONG-SASH',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('UNSUPPORTED_COMBINATION');
    }
  });

  it('assertSystemCompatibility throws typed error (no generic fallback)', () => {
    expect(() =>
      assertSystemCompatibility({
        systemPackId: 'generic',
        frameProfileId: 'F',
        sashProfileId: 'S',
      }),
    ).toThrow(SystemCompatibilityError);
  });
});
