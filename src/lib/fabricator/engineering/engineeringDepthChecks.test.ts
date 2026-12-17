import { describe, expect, it } from 'vitest';
import {
  buildAcousticSummary,
  buildEngineeringDepthReport,
  buildThermalSummary,
  runPlausibilityChecks,
} from './engineeringDepthChecks';
import { validateHardwareFit } from '@/lib/fabricator/hardwareValidator';
import type { EgyptianHardware } from '@/data/egyptian-hardware-database';

const roller: EgyptianHardware = {
  id: 'hw-roller-1',
  name: 'Test Roller',
  category: 'roller',
  supplier: 'Local',
  supplierCode: 'LOC-ROL-1',
  origin: 'Egypt',
  location: 'Cairo',
  leadTimeDays: 2,
  requiresMachining: false,
  dimensions: { width: 20, depth: 10, height: 30 },
  maxLoadKg: 40,
  securityLevel: 2,
};

describe('W4-A engineering depth checks', () => {
  it('flags dimension errors continuously (G7)', () => {
    const findings = runPlausibilityChecks({
      widthMm: 100,
      heightMm: 1400,
      frameFaceWidthMm: 50,
      hasApprovedSystemPack: true,
    });
    expect(findings.some((f) => f.code === 'DIM_BELOW_MIN')).toBe(true);
  });

  it('builds thermal summary as estimate when Ug/Psi assumed (G8)', () => {
    const summary = buildThermalSummary({
      widthMm: 1200,
      heightMm: 1400,
      frameFaceWidthMm: 50,
      activeSystemPackId: 'caluminium-ps',
      hasProfilePhysics: true,
      profileUf: 2.4,
    });
    expect(summary.uw).toBeGreaterThan(0);
    expect(summary.ugSource).toBe('assumed');
    expect(summary.psiSource).toBe('assumed');
    expect(summary.authority.thermalLabelSuffix).toBe('estimate');
  });

  it('marks acoustic unavailable without dated fixture', () => {
    const acoustic = buildAcousticSummary(null);
    expect(acoustic.status).toBe('unavailable');
    expect(acoustic.rwDb).toBeNull();
  });

  it('accepts acoustic only with dated evidence', () => {
    const acoustic = buildAcousticSummary({
      rwDb: 36,
      sourceUri: 'tests/fixtures/acoustic/example.json',
      testedAt: '2026-01-01',
    });
    expect(acoustic.status).toBe('evidence_backed');
    expect(acoustic.rwDb).toBe(36);
  });

  it('does not assume sash loads for roller capacity (hardware-fit)', () => {
    const result = validateHardwareFit(
      roller,
      { width: 1200, height: 1400, thickness: 1.4 },
      { width: 40, depth: 20 },
      { allowAssumedLoads: false },
    );
    expect(result.isValid).toBe(true);
    expect(result.warnings.some((w) => /approved sash mass/i.test(w))).toBe(true);
  });

  it('errors when approved sash mass exceeds roller capacity', () => {
    const result = validateHardwareFit(
      roller,
      { width: 1200, height: 1400, thickness: 1.4 },
      { width: 40, depth: 20 },
      { approvedSashMassKg: 55, allowAssumedLoads: false },
    );
    expect(result.isValid).toBe(false);
    expect(result.errors.some((e) => /55/.test(e))).toBe(true);
  });

  it('aggregates a depth report', () => {
    const report = buildEngineeringDepthReport({
      widthMm: 1200,
      heightMm: 1400,
      frameFaceWidthMm: 50,
      activeSystemPackId: 'caluminium-ps',
      hasProfilePhysics: true,
      profileUf: 2.2,
    });
    expect(report.thermal.uw).not.toBeNull();
    expect(report.acoustic.status).toBe('unavailable');
    expect(report.plausibility.every((f) => f.severity !== 'error')).toBe(true);
  });
});
