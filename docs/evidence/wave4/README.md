# FP-029 Wave 4 — Depth & ecosystem (evidence)

Do **not** treat this as manufacturing-ready or machine-ready. Do **not** claim SAP/Odoo, 400+ live supplier feeds, or controller acceptance without dated sign-off.

## Exit gate

Each addition has supplier/customer acceptance columns in the compatibility matrix, prioritized by actual order demand.

Maintained matrix: `src/lib/fabricator/ecosystem/compatibilityMatrix.ts`  
Human-readable copy: `compatibility-matrix.md`

## W4-A — Engineering depth

- Thermal summary (G8): `engineeringDepthChecks.buildThermalSummary` + EngineeringBay UI
- Continuous plausibility (G7): dimension/geometry findings in EngineeringBay
- Acoustic: evidence-backed only (`approvedAcoustic`); else unavailable
- Hardware-fit: no assumed sash loads (`allowAssumedLoads: false`)

## W4-B — Machine transport (F02)

- Binary encoder: `python_backend/services/alm6510_mdb_writer.py` (Table1 schema)
- JSON labeled intermediate: `mdb-json-intermediate`
- Controller acceptance: **PENDING** — `docs/plans/ALM6510_CONTROLLER_ACCEPTANCE.md`
- Status module: `alm6510AcceptanceStatus.ts` (`mayClaimMachineReady: false`)
- Controllers extended only with order demand (ALM-6510 active)

## W4-C — BIM/ERP (F11 / G17)

- `BIMExporter.ts`: unique IFC GUIDs, extruded rectangle geometry, schema validator tests
- `ErpSync.ts`: **scaffold** — retry/dedup/recon mechanics only; `status: pending_acceptance`;
  `productionTransportAdapter: false`, `productionCaller: false` (no RPC adapter wired)
- External SAP/Odoo: uncontracted — G17 external integration **BLOCKED** on a real customer

## W4-D — Supplier / marketplace (G15)

- Evidence registry: `SupplierEvidenceRegistry.ts` (Wave 1 packs + hardware catalogue)
- Synthetic `profileDatabase.ts` 400+ generator: **not** G15 evidence
- Marketplace reliability: `marketplaceRecovery` exercised in tests

## W4-E — SDK / plugin boundary

- `FabricatorPluginRegistry.ts` — vertical plugin manifests
- Host stack frozen: React / Vite / Supabase / FastAPI (no Next.js/ORM rewrite)
