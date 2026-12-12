/**
 * FP-029 W1-B — Canonical BOM cache identity.
 *
 * Hashes ALL BOM-affecting inputs so a cache hit cannot return a BOM built
 * from a different component/hardware/glazing/price/catalogue revision.
 */

import type { EgyptianPattern } from '@/data/egyptian-window-patterns';
import type { SystemPack, WindowUnit } from '@/types/fabricator';
import type { BOMQualificationContext } from './bomQualification';
import { ledgerCutMultiset, sha256HexSync } from './preserveCutLedger';

export type BomPriceContext = {
  currency?: string | null;
  priceRevision?: number | null;
  priceAsOf?: string | null;
  catalogueRevision?: number | null;
};

function sortedKeys(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(sortedKeys);
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value as Record<string, unknown>).sort()) {
    const v = (value as Record<string, unknown>)[key];
    if (v === undefined) continue;
    out[key] = sortedKeys(v);
  }
  return out;
}

function packContentSlice(systemPack: SystemPack): unknown {
  const meta = (systemPack as { meta?: { id?: string; version?: string | number } }).meta;
  const profiles = (systemPack as { profiles?: unknown[] }).profiles;
  return {
    id: systemPack.id ?? meta?.id ?? null,
    metaId: meta?.id ?? null,
    version: meta?.version ?? (systemPack as { version?: unknown }).version ?? null,
    profileIds: Array.isArray(profiles)
      ? profiles.map((p) => {
          const row = p as { id?: string; profileId?: string; role?: string };
          return { id: row.id ?? row.profileId ?? null, role: row.role ?? null };
        })
      : [],
  };
}

function patternContentSlice(pattern: EgyptianPattern): unknown {
  return {
    id: pattern.id,
    name: pattern.name,
    category: (pattern as { category?: string }).category ?? null,
    compatibleSystems: Array.isArray(pattern.compatibleSystems)
      ? [...pattern.compatibleSystems].sort()
      : [],
  };
}

function componentDataSlice(windowUnit: WindowUnit): unknown {
  const components = [...(windowUnit.components ?? [])];
  // Order-independent: same cut members in any order must share a cache key.
  components.sort((a, b) => String(a.id).localeCompare(String(b.id)));
  return components.map((c) => {
    const extra = c as {
      componentId?: string;
      profileId?: string;
      role?: string;
      length?: number;
    };
    return {
      id: c.id,
      componentId: extra.componentId ?? null,
      profileId: extra.profileId ?? c.profile?.id ?? null,
      role: extra.role ?? c.type ?? null,
      width: Number(c.width) || 0,
      height: Number(c.height) || 0,
      length: Number(extra.length) || 0,
      quantity: Number(c.quantity) || 0,
      cuttingLengths: Array.isArray(c.cuttingLengths)
        ? [...c.cuttingLengths].map(Number).sort((x, y) => x - y)
        : [],
      angles: Array.isArray(c.angles) ? [...c.angles].map(Number) : [],
    };
  });
}

function hardwareSlice(windowUnit: WindowUnit): unknown {
  if (!Array.isArray(windowUnit.hardware)) return null;
  return windowUnit.hardware.map((h) => ({
    id: String(h?.id ?? ''),
    supplierCode: String(h?.supplierCode ?? ''),
    quantity: Number(h?.quantity) || 0,
    // Optional price when present on extended hardware rows — omit invented zeros.
    price:
      typeof (h as { price?: unknown }).price === 'number'
        ? Number((h as { price?: number }).price)
        : null,
  }));
}

/**
 * Build a stable SHA-256 cache key covering every BOM-affecting input.
 */
export function buildBomCacheIdentity(
  windowUnit: WindowUnit,
  pattern: EgyptianPattern,
  systemPack: SystemPack,
  qualificationContext: BOMQualificationContext = {},
  priceContext: BomPriceContext = {},
): string {
  const payload = {
    windowUnitId: windowUnit.id,
    quantity: Number(windowUnit.quantity) || 1,
    color: (windowUnit as { color?: string }).color ?? null,
    positionMeta: windowUnit.positionMeta ?? null,
    overallWidth: Number(windowUnit.overallWidth) || 0,
    overallHeight: Number(windowUnit.overallHeight) || 0,
    type: windowUnit.type,
    systemPackId: windowUnit.systemPackId ?? systemPack.id ?? null,
    presetId: windowUnit.presetId ?? pattern.id,
    grid: windowUnit.grid ?? null,
    glazing: windowUnit.glazing ?? null,
    hardware: hardwareSlice(windowUnit),
    systemProfileSelections: windowUnit.systemProfileSelections ?? null,
    components: componentDataSlice(windowUnit),
    cutLedger: ledgerCutMultiset(windowUnit.components),
    pattern: patternContentSlice(pattern),
    systemPack: packContentSlice(systemPack),
    identity: qualificationContext.identity ?? null,
    ruleVersion: qualificationContext.ruleVersion ?? null,
    catalogueVersion: qualificationContext.catalogueVersion ?? null,
    blockers: qualificationContext.blockers ?? null,
    currency: priceContext.currency ?? null,
    priceRevision: priceContext.priceRevision ?? null,
    priceAsOf: priceContext.priceAsOf ?? null,
    catalogueRevision: priceContext.catalogueRevision ?? null,
  };

  return sha256HexSync(JSON.stringify(sortedKeys(payload)));
}
