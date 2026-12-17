/**
 * FP-029 Wave 4 exit — maintained compatibility matrix prioritized by order demand.
 * Acceptance columns stay pending until supplier/customer sign-off exists.
 */

export type CompatibilityAcceptance = 'accepted' | 'pending' | 'blocked' | 'n/a';

export type CompatibilityMatrixRow = {
  readonly id: string;
  readonly domain: 'controller' | 'erp' | 'bim' | 'supplier' | 'marketplace' | 'engineering';
  readonly capability: string;
  readonly orderDemand: 'active' | 'nominated' | 'none';
  readonly supplierAcceptance: CompatibilityAcceptance;
  readonly customerAcceptance: CompatibilityAcceptance;
  readonly evidenceRef: string;
  readonly notes: string;
};

export const WAVE4_COMPATIBILITY_MATRIX: readonly CompatibilityMatrixRow[] = Object.freeze([
  Object.freeze({
    id: 'ctrl-alm6510',
    domain: 'controller' as const,
    capability: 'ALM 6510 binary MDB import',
    orderDemand: 'active' as const,
    supplierAcceptance: 'pending' as const,
    customerAcceptance: 'pending' as const,
    evidenceRef: 'docs/plans/ALM6510_CONTROLLER_ACCEPTANCE.md',
    notes: 'Binary encoder + schema exist; controller-import checklist unsigned',
  }),
  Object.freeze({
    id: 'erp-studio-ledger',
    domain: 'erp' as const,
    capability: 'Studio Commercial Ledger sync scaffold (retry/dedup/recon)',
    orderDemand: 'active' as const,
    supplierAcceptance: 'n/a' as const,
    customerAcceptance: 'pending' as const,
    evidenceRef: 'src/lib/integrations/erp/ErpSync.ts',
    notes:
      'Scaffold — no production ErpTransport/caller. External ERP (SAP/Odoo) uncontracted — G17 external integration BLOCKED on a real customer.',
  }),
  Object.freeze({
    id: 'bim-ifc4',
    domain: 'bim' as const,
    capability: 'IFC4 geometry export',
    orderDemand: 'nominated' as const,
    supplierAcceptance: 'n/a' as const,
    customerAcceptance: 'pending' as const,
    evidenceRef: 'src/lib/exports/BIMExporter.ts',
    notes: 'Unique GUID + extruded geometry; viewer acceptance pending',
  }),
  Object.freeze({
    id: 'supplier-wave1',
    domain: 'supplier' as const,
    capability: 'Evidence-backed supplier registry (G15)',
    orderDemand: 'active' as const,
    supplierAcceptance: 'pending' as const,
    customerAcceptance: 'pending' as const,
    evidenceRef: 'src/lib/fabricator/supplier/SupplierEvidenceRegistry.ts',
    notes: 'Synthetic 400+ DB is not acceptance evidence',
  }),
  Object.freeze({
    id: 'mkt-used-machines',
    domain: 'marketplace' as const,
    capability: 'Used-machines SW recovery reliability',
    orderDemand: 'active' as const,
    supplierAcceptance: 'n/a' as const,
    customerAcceptance: 'pending' as const,
    evidenceRef: 'src/lib/marketplaceRecovery.ts',
    notes: 'Unit/e2e tests exercise recovery — not customer acceptance',
  }),
  Object.freeze({
    id: 'eng-depth-g7g8',
    domain: 'engineering' as const,
    capability: 'Thermal/plausibility/acoustic/hardware-fit',
    orderDemand: 'active' as const,
    supplierAcceptance: 'pending' as const,
    customerAcceptance: 'pending' as const,
    evidenceRef: 'src/lib/fabricator/engineering/engineeringDepthChecks.ts',
    notes: 'Assumed Ug/Psi/loads stay estimate-only until approved fixtures',
  }),
]);

export function matrixByOrderDemand(
  demand: CompatibilityMatrixRow['orderDemand'] = 'active',
): CompatibilityMatrixRow[] {
  return WAVE4_COMPATIBILITY_MATRIX.filter((r) => r.orderDemand === demand);
}

export function matrixPendingAcceptances(): CompatibilityMatrixRow[] {
  return WAVE4_COMPATIBILITY_MATRIX.filter(
    (r) =>
      r.supplierAcceptance === 'pending' ||
      r.customerAcceptance === 'pending' ||
      r.supplierAcceptance === 'blocked' ||
      r.customerAcceptance === 'blocked',
  );
}
