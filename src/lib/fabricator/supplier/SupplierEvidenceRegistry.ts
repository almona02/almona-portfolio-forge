/**
 * FP-029 W4-D / G15 — Evidence-backed supplier registry.
 *
 * The generated Math.random() "400+ suppliers" database is NOT authoritative.
 * Live pricing is allowed only when dated price evidence exists (Wave 1 pattern).
 */

import {
  WAVE1_NOMINATED_SYSTEMS,
  type Wave1NominatedSystem,
} from '@/lib/fabricator/catalogue/approvedWave1Systems';

export type SupplierEvidenceStatus =
  | 'evidence_backed'
  | 'pending_external_fixture'
  | 'unavailable';

export type SupplierEvidenceRow = {
  readonly supplierId: string;
  readonly name: string;
  readonly materialFamily: 'aluminium' | 'upvc' | 'hardware' | 'mixed';
  readonly country: string;
  readonly systemPackIds: readonly string[];
  readonly packEvidence: SupplierEvidenceStatus;
  readonly priceEvidence: SupplierEvidenceStatus;
  readonly priceSourceUri: string | null;
  readonly packSourceUri: string;
  readonly orderDemandPriority: 'active' | 'nominated' | 'none';
  readonly notes: string;
};

function fromWave1(system: Wave1NominatedSystem): SupplierEvidenceRow {
  return {
    supplierId: `wave1:${system.systemPackId}`,
    name: system.label,
    materialFamily: system.materialFamily,
    country: 'EG',
    systemPackIds: [system.systemPackId],
    packEvidence: system.packEvidence,
    priceEvidence: system.priceEvidence,
    priceSourceUri: system.priceSourceUri,
    packSourceUri: system.packSourceUri,
    orderDemandPriority: 'nominated',
    notes:
      system.manufacturingAuthorityStatus === 'unavailable'
        ? 'Catalogue nominated; manufacturing authority unavailable'
        : 'Catalogue nominated',
  };
}

/** Curated registry — extend only with dated source docs + acceptance. */
export const SUPPLIER_EVIDENCE_REGISTRY: readonly SupplierEvidenceRow[] = Object.freeze([
  ...WAVE1_NOMINATED_SYSTEMS.map(fromWave1),
  Object.freeze({
    supplierId: 'hardware:egyptian-db',
    name: 'Egyptian hardware catalogue (KALE / Kin Long / Domus / Local)',
    materialFamily: 'hardware' as const,
    country: 'EG',
    systemPackIds: Object.freeze([] as string[]),
    packEvidence: 'evidence_backed' as const,
    priceEvidence: 'pending_external_fixture' as const,
    priceSourceUri: null,
    packSourceUri: 'src/data/egyptian-hardware-database.ts',
    orderDemandPriority: 'active' as const,
    notes: 'Fit dimensions evidence-backed; live list prices pending supplier schedule',
  }),
]);

export function listEvidenceBackedSuppliers(): readonly SupplierEvidenceRow[] {
  return SUPPLIER_EVIDENCE_REGISTRY;
}

export function getSupplierEvidence(supplierId: string): SupplierEvidenceRow | null {
  return SUPPLIER_EVIDENCE_REGISTRY.find((s) => s.supplierId === supplierId) ?? null;
}

export type LivePriceResult =
  | {
      readonly ok: true;
      readonly currency: 'EGP';
      readonly priceRevision: number;
      readonly sourceUri: string;
      readonly supplierId: string;
    }
  | { readonly ok: false; readonly reason: string };

/**
 * Live pricing gate — fail closed without dated price evidence.
 * Does not call simulated HTTP or invent 400+ feed prices.
 */
export function resolveLiveSupplierPrice(supplierId: string): LivePriceResult {
  const row = getSupplierEvidence(supplierId);
  if (!row) {
    return { ok: false, reason: `Supplier ${supplierId} is not in the evidence registry` };
  }
  if (row.priceEvidence !== 'evidence_backed' || !row.priceSourceUri) {
    return {
      ok: false,
      reason: `Live pricing unavailable for ${supplierId} — priceEvidence=${row.priceEvidence}`,
    };
  }
  const wave1 = WAVE1_NOMINATED_SYSTEMS.find((s) => row.systemPackIds.includes(s.systemPackId));
  if (!wave1?.priceRevision) {
    return {
      ok: false,
      reason: `No dated price revision bound for ${supplierId}`,
    };
  }
  return {
    ok: true,
    currency: 'EGP',
    priceRevision: wave1.priceRevision,
    sourceUri: row.priceSourceUri,
    supplierId,
  };
}

/**
 * Honesty note for the synthetic profileDatabase generator.
 */
export const SYNTHETIC_SUPPLIER_DB_DISCLAIMER =
  'src/data/supplierProfiles/profileDatabase.ts generates synthetic suppliers via Math.random() — not G15 acceptance evidence.';
