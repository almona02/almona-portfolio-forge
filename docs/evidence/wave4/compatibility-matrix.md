# Wave 4 compatibility matrix (order-demand prioritized)

Source of truth: `src/lib/fabricator/ecosystem/compatibilityMatrix.ts`.

| ID | Domain | Capability | Order demand | Supplier acceptance | Customer acceptance | Evidence |
|----|--------|------------|--------------|---------------------|---------------------|----------|
| ctrl-alm6510 | controller | ALM 6510 binary MDB import | active | pending | pending | ALM6510_CONTROLLER_ACCEPTANCE.md |
| erp-studio-ledger | erp | Studio Commercial Ledger sync scaffold | active | n/a | pending | ErpSync.ts |
| bim-ifc4 | bim | IFC4 geometry export | nominated | n/a | pending | BIMExporter.ts |
| supplier-wave1 | supplier | Evidence-backed registry (G15) | active | pending | pending | SupplierEvidenceRegistry.ts |
| mkt-used-machines | marketplace | SW recovery reliability | active | n/a | pending | marketplaceRecovery.ts |
| eng-depth-g7g8 | engineering | Thermal/plausibility/acoustic/hardware-fit | active | pending | pending | engineeringDepthChecks.ts |

**ERP note:** External ERP (SAP/Odoo) uncontracted — G17 external integration BLOCKED on a real customer. `ErpSync` is scaffold (no production transport adapter / caller).

Controllers beyond ALM-6510 are not listed — extend only when order demand is recorded.
