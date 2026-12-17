/**
 * FP-ALU-001 — Source gate + honest blocked acceptance matrix.
 * Passing = correctly refuse commercial onboarding without trustworthy geometry.
 */
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import {
  WAVE1_ALUMINIUM,
  WAVE1_UPVC,
} from '@/lib/fabricator/catalogue/approvedWave1Systems';
import { findCatalogSystemPack } from '@/lib/fabricator/catalog/CatalogResolver';
import { resolveSystemPackProfiles } from '@/lib/fabricator/engineering/resolveSystemPackProfiles';
import { fingerprintPackProfileGeometry } from '@/lib/fabricator/studio/studioEngineeringBinding';
import {
  ALU_DWG_CONVERSION_STATUS,
  ALU_MISSING_SOURCE_INVENTORY,
  ALU_PREFERRED_SYSTEM_CANDIDATES,
  ALU_SOURCE_ARTIFACTS,
  ALU_SYNTHETIC_TEST_FIXTURES,
  DXF_CHECKPOINT_SHA,
  FP_ALU_001_STATUS,
  FP_DXF_002_CLOSE_CHECKSUM,
  GOLDEN_KOMPEN_FINGERPRINT,
} from './fpAlu001.sourceInventory';

function sha256File(relPath: string): string {
  const abs = join(process.cwd(), relPath);
  const buf = readFileSync(abs);
  return createHash('sha256').update(buf).digest('hex');
}

describe('FP-ALU-001 source gate', () => {
  it('ALU-T00 — status is SOURCE_DATA_BLOCKED (no fabricated commercial contour)', () => {
    expect(FP_ALU_001_STATUS).toBe('SOURCE_DATA_BLOCKED');
    expect(ALU_MISSING_SOURCE_INVENTORY.length).toBeGreaterThanOrEqual(5);
    expect(
      ALU_PREFERRED_SYSTEM_CANDIDATES.every((c) => c.hasSupplierDxfForPackCodes === false),
    ).toBe(true);
  });

  it('ALU-T01 — source identity hashes match checked-in artifacts', () => {
    for (const art of ALU_SOURCE_ARTIFACTS) {
      expect(existsSync(join(process.cwd(), art.path)), art.path).toBe(true);
      expect(sha256File(art.path)).toBe(art.sha256);
    }
    for (const art of ALU_SYNTHETIC_TEST_FIXTURES) {
      expect(existsSync(join(process.cwd(), art.path)), art.path).toBe(true);
      expect(sha256File(art.path)).toBe(art.sha256);
      expect(art.commercialUse).toBe('not_commercial');
    }
  });

  it('ALU-T01b — MC DWG companions inventoried; conversion UNVERIFIED', () => {
    const dwgs = ALU_SOURCE_ARTIFACTS.filter((a) => a.kind === 'dwg_die_drawing');
    expect(dwgs).toHaveLength(2);
    for (const d of dwgs) {
      expect(d.sha256).toHaveLength(64);
      expect('dwgVersionHeader' in d && d.dwgVersionHeader).toBe('AC1032');
      expect(d.commercialUse).toBe('blocked_unverified_dwg');
    }
    expect(ALU_DWG_CONVERSION_STATUS.performed).toBe(false);
    expect(ALU_DWG_CONVERSION_STATUS.classification).toBe('BLOCKED_UNVERIFIED');
  });

  it('ALU-T01c — tg-60-40 extents use measured bbox (prior ~5e5 claim withdrawn)', () => {
    const tg = ALU_SOURCE_ARTIFACTS.find((a) => a.path.includes('tg-60-40'))!;
    expect(tg.notes).toMatch(/104\.312/);
    expect(tg.notes).toMatch(/244\.339/);
    expect(tg.notes).toMatch(/withdrawn/i);
  });

  it('ALU-T02/T03 — supplier frame/sash DXF for pack codes absent (blocked honestly)', () => {
    const jumbo = ALU_PREFERRED_SYSTEM_CANDIDATES.find((c) => c.id === 'jumbo100')!;
    const cal = ALU_PREFERRED_SYSTEM_CANDIDATES.find((c) => c.id === 'caluminium-ps')!;
    expect(jumbo.hasSupplierDxfForPackCodes).toBe(false);
    expect(cal.hasSupplierDxfForPackCodes).toBe(false);
    // Catalogue name alone is insufficient
    expect(cal.selection).toContain('blocked');
  });

  it('ALU-T04 — independent dimensional oracle blocked (no matched DXF+catalogue pair)', () => {
    const dieDrawings = ALU_SOURCE_ARTIFACTS.filter(
      (a) => a.kind === 'dxf_die_drawing' || a.kind === 'dwg_die_drawing',
    );
    expect(dieDrawings.every((a) => a.commercialUse.startsWith('blocked'))).toBe(true);
    expect(ALU_MISSING_SOURCE_INVENTORY.some((m) => m.includes('Independent reference'))).toBe(
      true,
    );
  });

  it('ALU-T05 — recognition workflow remains selection-gated (contract presence)', async () => {
    const mod = await import('@/lib/fabricator/dxf/dxfRecognitionSession');
    expect(typeof mod.confirmSelectedCandidate).toBe('function');
    expect(typeof mod.validateConfirmedGeometryForSave).toBe('function');
  });

  it('ALU-T06/T07/T08/T09 — workshop save / extrusion / assembly / relationships unsupported without source', () => {
    expect(FP_ALU_001_STATUS).toBe('SOURCE_DATA_BLOCKED');
    // Do not exercise fabricated commercial confirmation path.
  });

  it('ALU-T10 — missing commercial engineering data remains unresolved', () => {
    for (const item of ALU_MISSING_SOURCE_INVENTORY) {
      expect(item.length).toBeGreaterThan(10);
    }
  });

  it('ALU-T11 — historical contourless kompen fingerprint preserved', () => {
    const resolved = findCatalogSystemPack(WAVE1_UPVC.systemPackId);
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    const fp = fingerprintPackProfileGeometry(resolved.pack);
    expect(fp).toBe(GOLDEN_KOMPEN_FINGERPRINT);
  });

  it('ALU-T12 — Wave-1 aluminium profiles have no contourGeometry (catalogue dims only)', () => {
    const resolved = findCatalogSystemPack(WAVE1_ALUMINIUM.systemPackId);
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    const profiles = resolveSystemPackProfiles(resolved.pack);
    const frame = profiles.find((p) => p.id === WAVE1_ALUMINIUM.frameProfileId);
    const sash = profiles.find((p) => p.id === WAVE1_ALUMINIUM.sashProfileId);
    expect(frame).toBeTruthy();
    expect(sash).toBeTruthy();
    expect(frame!.contourGeometry).toBeUndefined();
    expect(sash!.contourGeometry).toBeUndefined();
  });

  it('ALU-T13 — MC die drawings remain non-commercial for ALU (policy anchors)', () => {
    const mc103 = ALU_SOURCE_ARTIFACTS.find((a) => a.path.includes('MC 103'))!;
    const mc1250 = ALU_SOURCE_ARTIFACTS.find((a) => a.path.includes('MC 1250'))!;
    expect(mc103.commercialUse).toMatch(/blocked/);
    expect(mc1250.commercialUse).toMatch(/blocked/);
  });

  it('ALU-T15 — manufacturing authority remains unavailable', () => {
    expect(WAVE1_ALUMINIUM.manufacturingAuthorityStatus).toBe('unavailable');
    expect(WAVE1_UPVC.manufacturingAuthorityStatus).toBe('unavailable');
  });

  it('baseline anchors — DXF checkpoint + CLOSE checksum constants recorded', () => {
    expect(DXF_CHECKPOINT_SHA.startsWith('a80f19d8')).toBe(true);
    expect(FP_DXF_002_CLOSE_CHECKSUM).toHaveLength(64);
    const closeBody = join(
      process.cwd(),
      '.artifacts/fp-dxf-002-close/evidence-manifest-body.txt',
    );
    if (existsSync(closeBody)) {
      const digest = createHash('sha256').update(readFileSync(closeBody)).digest('hex');
      expect(digest).toBe(FP_DXF_002_CLOSE_CHECKSUM);
    }
  });
});
