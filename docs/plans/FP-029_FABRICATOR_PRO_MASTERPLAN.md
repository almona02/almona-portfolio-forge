# Fabricator Pro Masterplan — closing the gap to market-leading fenestration software

**Plan ID:** FP-029
**Status:** ACTIVE (v1.0)
**Created:** 2026-12-12
**Authoritative for:** the Fabricator Pro product line across design, detailing, BOM, optimization, commercial, production, QC, stock, and machine/ERP/BIM integrations.
**Governing documents:** [AICS-001](../AICS-001_ALMONA_INDUSTRIAL_COMPUTING_SPECIFICATION.md), [RealityOS constitution](../architecture/REALITYOS_CONSTITUTION.md), [engineering overview](../INSTITUTIONAL_OVERVIEW.md).
**Consolidates (does not duplicate):** [competitive audit](../audits/FABRICATOR-PRO-COMPETITIVE-AUDIT_2026-09-20.md), [FP-028 Design Studio / Apex accuracy](FP-028_FABRICATOR_DESIGN_STUDIO_APEX_ACCURACY.md), [scalability & architecture review](../audits/SCALABILITY_AND_ARCHITECTURE_REVIEW_2026-10-18.md), [commercial production rollout](../audits/COMMERCIAL_PRODUCTION_ROLLOUT_2026-10-16.md), [deferred work](../DEFERRED_WORK.md).

---

## 1. Purpose and scope

This plan is the single, deterministic roadmap for bringing Fabricator Pro to capability parity with the market-leading fenestration software used by aluminium and UPVC fabricators — for the eight dimensions the owner has named: **performance, durability, functionality, depth, scalability, workshop-friendly use, ecosystem, and (deterministic, polished) engineering quality**.

It is a *plan*, not a release claim. It sequences the work already identified in the audit backlog into waves with measurable exit gates, binds each wave to one or more governing acceptance benchmarks, and fixes the cross-cutting contracts (release record, revision hashing, cache identity, single release gate) that every downstream effort must obey. It deliberately **avoids numerical parity percentages** and instead defines capability parity per domain, proven with evidence.

Fabricator Pro is defined as the chain:

> **Project (header) → Position/Pose (opening) → Design grid → Engineering Bay → physical geometry → BOM → optimization → commercial (quote/order/invoice) → production → QC → stock**, with machine, supplier, ERP and BIM interfaces at the boundaries.

The reference systems are the vendor-documented leaders in this market: Logikal/Orgadata (design-to-machining continuity, CNC, IFC/BIM), Klaes (connected order processing, capacity planning/CAPA, machine control), and DOWIN (regional aluminium/UPVC fabrication workflow). Their capabilities are documented by their vendors and are treated as references to reconcile against, never as unquestionable physical truth.

---

## 2. North star and definition of done

**North star:** a workshop operator in Egypt (or any supported region) can take an approved order from measure to a physically correct, machine-ready, price-correct and fully traceable production pack in one deterministic workflow — in Arabic or English, online or recovering offline — with every downstream artifact provably bound to the exact revision it was generated from.

**Done for this plan** is reached when *all* of the following are true, with evidence:

1. No P0 release blocker from the audit backlog is open for any supported manufacturing capability.
2. At least one commercially approved aluminium system and one UPVC system pass end-to-end acceptance (measure → QC) on real jobs.
3. Required/placed/exported piece identity and quantity conserve exactly, under kerf/trim/remainder conventions, with zero unexplained pieces.
4. Every export/document consumes one server-enforced, revision-bound release gate.
5. Quote, invoice and production records are transactional and idempotent; partial failures roll back.
6. Measured performance meets published budgets (p50/p95/p99, memory, queue wait) under representative concurrent workshops.
7. Each declared ecosystem integration (a target controller, one ERP, IFC/BIM, supplier catalogue) has a customer/supplier acceptance and a maintained compatibility matrix.
8. The workshop UX is benchmarked with real operators in Arabic and English (completion time, corrections, failed saves, recovery) before any speed advantage is claimed.

---

## 3. Non-negotiable principles

These are inherited from AICS-001 and FP-028 and are **not** negotiable in any wave:

1. Never invent profile dimensions, deductions, tolerances, stock lengths, prices, hardware, or thermal/structural properties.
2. Missing or unapproved system data blocks manufacturing output with a typed error; it never falls back to a generic default.
3. Advisory/AI recommendations cannot change saved manufacturing identity implicitly.
4. Do not alter an approved formula without source evidence and a golden fixture.
5. Millimetres at UI/persistence boundaries; explicit helpers for micron conversion only.
6. Caches and async commits carry owner, project, position, source, and revision identity.
7. Deterministic manufacturing calculations are the authority; measured performance is evidence, never an input to formulas.
8. A release gate that fails blocks promotion of the exact commit; no stale or incomplete artifact may be released.
9. Screenshots and object-existence assertions are not accuracy evidence.
10. Claims of accuracy, speed, security or readiness require reproducible evidence and a defined scope.

---

## 4. Competitive target map

Capabilities below are as documented by the reference vendors; the "current" column is from the 2026-09-20 audit and is re-verified each wave. Priority: P0 = release blocker, P1 = required for a reliable commercial pilot, P2 = expansion after the production path is qualified.

| Domain | Reference capability | Fabricator Pro current | Target | Priority |
|---|---|---|---|---|
| System & supplier data | Supplier catalogue with compatibility checks and update qualification | Regional system packs, profiles, constraints exist; approved revisions and compatibility coverage not demonstrated | Versioned system-pack records, source documents, approval history, compatibility matrix | P1 |
| Design & detailing | Rule-aware element design and machining | SmartDraw, drafting, 3D, constraints exist; FP-028 Phases 0–5 shipped (92/100) | Qualified supported configurations; design→machining continuity | P1 |
| BOM & cutting | Construction feeds production data | Deterministic solver + kerf tests exist; BOM cache identity incomplete (F06) | Hash-complete cache; canonical piece ledger | P0 |
| Machine output | Profile-referenced operations, faces, machining parameters | G-code/JSON paths exist; MDB is JSON not binary; send is simulated (F01/F02) | Real transport + encoder + controller acceptance | P0 |
| Quotes & commercial | Quotes/orders, invoices, credit notes, ERP | Quote UI + invoice/payment migrations shipped; pose-quote provenance incomplete (F08) | Durable quote revisions; quote→order→invoice references | P1 |
| Inventory & procurement | Stock, receipt, electronic ordering | Stock-movement RPCs + remnants exist; atomicity unproven (F09) | Transactional, idempotent stock ledger | P1 |
| Capacity & shop floor | MES, CAPA/e-prod scheduling | Scheduling algorithms exist; no production callers found (F12) | One consolidated scheduling service; barcode scanning | P1 |
| Engineering evidence | Technical rules, structural/thermal declarations | Structural/thermal modules exist; assumed loads/areas (F10) | Project-derived inputs + validated evidence | P1 |
| BIM & external systems | IFC/Revit, ERP interfaces | IFC scaffold; SAP/Odoo planned (F11) | Valid IFC geometry; one contracted ERP | P2 |
| Regional operations | Localized modules and procurement | Arabic/English resources, Egyptian packs, EGP defaults | Arabic workshop validation; machine passport links | P1/P2 |

---

## 5. Current-state baseline

Consolidated at HEAD `06147d12` (2026-12-12). Re-verify at the start of each wave; treat all counts as dated observations.

| Area | State | Open blockers |
|---|---|---|
| Accuracy programme | FP-028 = **92/100**; Phases 0–5 exit gates green | Phase 6 operator live gates open; ROCK60 authority seed absent; divider/glass cut + thermal apply blocked pending evidence |
| Type safety | `npm run type-check` = baseline-delta gate; strict `type-check:strict` = 1,684 errors | Baseline regressed on `src/components/SEO.tsx:TS2345` (FP-028 P6.1) |
| Release gate | Vercel deployment had "no checks configured" | Mandatory type/lint/test/build on the exact promoted SHA |
| Machine export | JSON intermediate; simulated send; partial export can omit rejected cuts | F01, F02 (P0) |
| Workflow state | One persistent store key; pose switch retains stale artifacts | F03 (P0); F04 release preflight has no production caller |
| BOM/quote | 5s cache keyed incompletely; pose quote in Zustand only | F06, F08 (P1) |
| Validation | Validator returns valid for unknown steps; `commercial` missing from model | F07 (P1) |
| Execution | Literal `current_user` operator; writes before stage update | F09 (P1) |
| Engineering | Assumed wind loads; negative-perimeter geometry accepted | F10 (P1) |
| Scheduling | LeanScheduler / MultiMachineScheduler / genetic have no callers | F12 (P1) |
| Performance | No load test; cache eviction + debounce settlement unenforced | Scalability P1 items |
| Shells | Four parallel app shells (legacy wizard, workflow pages, master layout, studio) | Consolidation deferred (G12/G13) |
| Commercial | Invoice/payment RLS + RPCs shipped to staging; server settlement pending | Recurring-invoice browser insert still blocked |

---

## 6. Capability pillars

Each owner-named dimension maps to a workstream with a measurable success metric. Waves in §7 realize these pillars; the acceptance benchmark in §9 is the metric's authoritative definition.

| Dimension | Workstream | Success metric (see §9) |
|---|---|---|
| **Performance** | Measured budgets, chunking, workers, cache eviction, query/index tuning | p50/p95/p99 latency, heap/RSS, event-loop delay, queue wait within budget |
| **Durability** | Transactional execution, idempotency, revision integrity, audit trail, backups | Zero partial writes; retries/reloads consume stock once; rollback on failure |
| **Functionality** | Close the domain matrix (§4) end-to-end | Every P0/P1 domain has an approved, exercised path |
| **Depth** | Structural/thermal/acoustic/U-value evidence, plausibility checks, hardware rules | Results backed by approved inputs, not assumptions (F10 closed) |
| **Scalability** | Per-workshop concurrency, bounded queues, multitenancy, horizontal scaling | Concurrent-workshop saturation test within budget |
| **Workshop-friendly use** | Arabic/English operator flows, touch/offline, large-list virtualization, a11y | Operator benchmark (completion, corrections, recovery, training) |
| **Ecosystem** | CNC/machine connectors, ERP, IFC/BIM, supplier catalogue, marketplace, SDK | Each integration has acceptance + compatibility matrix |
| **Determinism & polish** | Deterministic replay, golden fixtures, revision hashing; design-system + a11y + honest SEO | Deterministic replay across all stages; polished, accessible, honest surface |

---

## 7. Master roadmap

Planning assumption from the audit: three software engineers, one QA engineer, part-time fabrication engineer, supplier-data owner, and machine technician. Windows are indicative; **release gates determine promotion, not the calendar.** Waves run in order; a wave's exit gate is the entry gate of the next.

### Wave 0 — Stabilize the release (P0 blockers) · ~Weeks 1–2

Close every P0 before any feature work.

- **W0-A** Accurate export/send states and all-or-nothing export (F01, F02). Separate generated → downloaded → transmitted → accepted → completed; reject the whole export on any invalid cut; label JSON as intermediate; disable live-send claims until a real transport acks.
- **W0-B** Real TypeScript checks and mandatory release checks (F05, scalability P0). Cover the exact promoted SHA; fix `SEO.tsx:TS2345`; reduce the strict baseline by boundary (units, IDs, BOM, release authorization) with strict checking required for repaired modules.
- **W0-C** Owner/pose/revision-scoped workflow state with downstream invalidation (F03). Hydrate the requested pose; reject mismatched artifact revisions on export.
- **W0-D** One shared workflow/export validation model (F07) — exhaustive step model, unknown steps rejected, commercial included.
- **W0-E** One server-enforced release gate for every export (F04): required-piece identity/quantity, placed quantity, both end angles, stock balance, unplaced cuts, approved settings, revision hash.

**Exit evidence:** F01–F07 reproduced as regression cases and fixed; a failing check blocks promotion of that commit; no stale/incomplete artifact can be released.

### Wave 1 — Qualify data & the deterministic core (P1) · ~Weeks 3–5

- **W1-A** Versioned system-pack and price records, source documents, approval history, compatibility matrix (F06 half).
- **W1-B** Canonical BOM/cache identity and durable quote revisions (F06, F08): hash all BOM-affecting inputs and rule/catalogue/price versions; persist quote revisions with source hashes, currency, dated price inputs, and explicit money-rounding.
- **W1-C** Transactional, idempotent operator execution and stock ledger (F09): server-side operator identity, one DB transaction for transition + stock movement + audit event.
- **W1-D** Engineering evidence (F10): finite positive dimensions, derived areas/loads from the approved project or explicit estimate, validated supplier properties before compliance conclusions.
- **W1-E** Select one aluminium system and one UPVC system; approve supported frame/sash/bead/hardware/glazing combinations and manufacturing allowances.

**Exit evidence:** the two selected systems pass end-to-end; BOM, optimization, quote and production agree by identity, quantity and length; unsupported combinations block release.

### Wave 2 — Connect the factory (durability + workshop) · ~Weeks 6–9

- **W2-A** Shop-floor execution: barcode scanning (G14), duplicate-scan idempotency, transactional completion.
- **W2-B** Finite-capacity planning (F12): consolidate LeanScheduler / MultiMachineScheduler / genetic behind one service with persistent resources, calendars, material readiness, dependencies, downtime; keep advisory scheduling separate from authoritative cutting.
- **W2-C** Commercial continuity: quote → order → invoice references without duplicating the commercial subsystem; complete the server settlement path opened by the 2026-10-16 rollout.
- **W2-D** Arabic/English workshop validation, reload/offline recovery, concurrent users, machine passport links.
- **W2-E** Immutable production release record binding owner, project, pose revision, catalogue/rule versions, settings provenance, BOM hash, piece ledger, price snapshot, controller/postprocessor version, validation evidence, approver.

**Exit evidence:** duplicate scans/retries consume stock once; failed transactions leave no partial completion; two users cannot over-reserve the same material; scheduling honors shifts, dependencies and maintenance.

### Wave 3 — Scale (performance + scalability) · ~Weeks 10–12

- **W3-A** Benchmark small/medium/large jobs; record p50/p95/p99, heap/RSS, event-loop delay, queue wait, failure rate under concurrent workshops (scalability P1).
- **W3-B** Bounded job queues, per-workshop concurrency, cancellation, timeouts, job IDs; retry only idempotent work.
- **W3-C** Enforce cache eviction (50-entry limit), scope keys by validated inputs/revisions, clear on identity change; define debounce settlement + worker reuse with request correlation (scalability P1).
- **W3-D** Measure route chunks; virtualize large measured lists; benchmark transfer/copy before moving more work into workers.
- **W3-E** Runtime/dependency staging: patched Node 22 first; Node 24 + React 19 as separate compatibility changes (scalability P2).

**Exit evidence:** budgets set from workshop needs are met at increasing concurrency until saturation; memory stable across a full shift.

### Wave 4 — Depth & ecosystem (functionality + ecosystem) · following quarter

- **W4-A** Engineering depth: U-value/thermal summary (G8), continuous plausibility checks (G7), acoustic, hardware-fit rules — all evidence-backed.
- **W4-B** Real machine transport: binary MDB encoder, schema, controller import acceptance; extend to additional controllers by actual order demand.
- **W4-C** IFC/BIM (F11): valid IFC geometry, unique identifiers, schema/viewer tests; one contracted ERP integration with retry, deduplication, reconciliation (G17).
- **W4-D** Supplier database (G15) and marketplace reliability.
- **W4-E** SDK/plugin boundary for vertical integrations, preserving the existing React/Vite/Supabase/FastAPI architecture (no Next.js/ORM migration).

**Exit evidence:** each addition has supplier/customer acceptance and a maintained compatibility matrix, prioritized by actual order demand.

### Wave 5 — Polish & consolidate (determinism + polish) · ongoing

- **W5-A** Consolidate the four app shells into one canonical Studio route hierarchy (G12/G13); route audit and dashboard consolidation.
- **W5-B** Design-system consistency (Dark Gold Prestige), accessibility pass (UX/accessibility deep dive), keyboard/screen-reader conformance.
- **W5-C** Honest public surface: per-route SEO overrides, canonical metadata, exclude authenticated screens from indexing, evidence-backed marketing only.
- **W5-D** Performance and determinism budgets enforced in CI; golden replay kept green.

**Exit evidence:** operator benchmark before any speed claim; single canonical navigation; no unsupported public claims.

---

## 8. Cross-cutting contracts

These apply to every wave and are the "load-bearing walls" of the plan.

1. **Release record** — binds owner, project, pose revision, catalogue/rule versions, manufacturing-settings provenance, BOM hash, required/placed piece ledger, price snapshot, controller/postprocessor version, validation evidence, and approver. Reuse existing constitutional hashes where they satisfy this contract.
2. **Single release gate** — every export/document consumes the same approved revision; any design or settings change invalidates it.
3. **Cache identity** — keys include owner, project, position, source, revision, and every manufacturing-affecting field.
4. **Deterministic replay** — F1/F2/F3 golden fixtures serialize and replay identically across measure, design, BOM, optimization, quote, production, and reload.
5. **Measured, never assumed** — performance, capacity and speed claims come from benchmarks with named budgets, not from intuition or dependency upgrades alone.

---

## 9. Acceptance benchmark & master scorecard

Authoritative acceptance criteria, inherited from the competitive audit and extended by FP-028.

| Benchmark | Acceptance criterion |
|---|---|
| Reference jobs | ≥30 approved jobs: 10 aluminium, 10 UPVC, 5 multi-position/batch, 5 invalid/boundary; cover opening types, reinforcement, hardware, both end angles, weld allowances, stock sizes, remnants |
| Conservation | Exact required/placed/exported piece identity and quantity; zero unexplained extra/missing pieces; stock includes kerf, trim, remainder under the approved convention |
| Dimensions | Every piece passes its operation-specific tolerance; never average away an individual failure |
| Revision integrity | Editing size/profile/glass/hardware/price/settings invalidates affected artifacts; refresh/deep link/user switch cannot reuse another revision's outputs |
| Controller acceptance | Schema-valid file **plus** successful target-controller import, operation review, and measured sample |
| Pricing | Screen, persisted quote and PDF agree at agreed monetary precision; taxes/discounts/currency use versioned rules |
| Shop floor | Repeated/concurrent scans idempotent; partial failure rolls back; stock reconciles to completion, waste, remnants |
| Usability | Operator benchmark in Arabic and English (completion, corrections, failed saves, recovery, training) |
| Release | Correct type checks, constitutional/operator tests, conservation/export integration tests, production build, authenticated smoke test — all on the promoted SHA |

Master scorecard (living): one row per wave; a wave is **100 only when its exit gate and its governing benchmarks pass with recorded evidence**. The FP-028 score (92/100) rolls into Wave 0 as the accuracy pillar's starting position and is re-scored independently inside [FP-028](FP-028_FABRICATOR_DESIGN_STUDIO_APEX_ACCURACY.md).

| Wave | Pillars | Status | Exit gate |
|---|---|---|---|
| Wave 0 | Durability, determinism, functionality (P0) | **COMPLETE** — ACCEPTED (muse-spark round 3 PASS, 2026-12-12) | F01–F07 closed; release gate green |
| Wave 1 | Determinism, durability, depth | **ACCEPTED** (code) — operator attestation of W1-C DB run + live-DB state; W1-E external-block remains open | 2 systems end-to-end approved — **not met** (W1-E external, tracked) |
| Wave 2 | Functionality, workshop, durability | **ACCEPTED** (code) — W2-A/B/C/D/E pass (muse-spark delta PASS); W2-D external-open | Idempotent shop floor + scheduling + commercial continuity — met (code); W2-D operator run open |
| Wave 3 | Performance, scalability | **ACCEPTED** (code — muse-spark delta PASS) | Budgets met at saturation — met (code) |
| Wave 4 | Ecosystem, depth | **ACCEPTED** (code) — W4-A/B/C/D/E pass/scaffold; external acceptances open (controller/ERP/supplier) | Integration acceptances + compatibility matrix — code met, sign-offs pending (external) |
| Wave 5 | Polish, determinism | **ACCEPTED** (code — muse-spark delta PASS) | Single shell, a11y, honest surface, operator benchmark — met (code; no speed claim, none benchmarked) |

---

## 10. Risk register & non-negotiables

| Risk | Mitigation |
|---|---|
| Formula drift under pressure to match a competitor output | Golden fixtures + source evidence required before any formula change; unresolved cases stay blocked |
| False machine-ready claims | Real transport ack + controller acceptance required; JSON labeled intermediate |
| Partial/stale artifacts released | Single server-enforced release gate; revision hashing; mandatory checks on promoted SHA |
| Unbounded scope creep (Next.js/ORM rewrite) | Preserve React/Vite/Supabase/FastAPI; apply new contracts at existing boundaries |
| Performance claimed without measurement | Benchmarks with named budgets required before any speed claim |
| Public over-claiming | Honest wording discipline (SEO/claims) enforced in Wave 5 and continuously |

Do **not**: run `npm audit fix --force` blanket, use the service_role key in `VITE_*`, assert capacity from worker concurrency alone, claim manufacturing acceptance without real job evidence, or overwrite the dirty working tree without a backup.

---

## 11. Governance & agent procedure

1. This plan is updated **after every wave slice** with status, commit, evidence, and remaining risk (same discipline as FP-028 §Agent procedure).
2. Waves are scored only when their exit gate and governing benchmarks pass with recorded evidence; partial work earns partial credit and is never described as "done".
3. When formula provenance or authoritative system data is missing, the correct outcome is a **blocked** result, never a fallback.
4. New plans keep the `FP-###` numbering; retire or fold older plans by reference, do not fork this document.

Verification commands (see [README](../../README.md)): `npm run lint`, `npm run type-check` / `npm run type-check:strict`, `npm run test`, `npm run test:api`, `npm run build`, `npm run security:gate1`, plus the deterministic replay and conservation suites bound to Wave 0.

---

## 12. Reference index

- [Competitive audit & upgrade plan](../audits/FABRICATOR-PRO-COMPETITIVE-AUDIT_2026-09-20.md) — domain matrix, F01–F12, acceptance benchmark.
- [FP-028 Design Studio / Apex accuracy](FP-028_FABRICATOR_DESIGN_STUDIO_APEX_ACCURACY.md) — accuracy programme (92/100), golden fixtures, Phase 0–6.
- [FP-028 live Measure→QC runbook](FP-028_P6.2_LIVE_MEASURE_QC_RUNBOOK.md) — operator live gates.
- [Scalability & architecture review](../audits/SCALABILITY_AND_ARCHITECTURE_REVIEW_2026-10-18.md) — performance/architecture P0–P2.
- [Commercial production rollout](../audits/COMMERCIAL_PRODUCTION_ROLLOUT_2026-10-16.md) — invoice/payment RLS + RPC state.
- [Deferred work](../DEFERRED_WORK.md) — G7–G17 backlog items folded into waves.
- [Fabricator Pro deep dive](../FABRICATOR_PRO_DEEP_DIVE.md) — codebase wiring (routes, stores, persistence).
- [2D/3D integration architecture](../fabricator_pro_2d_3d_integration.md) — dual-pipeline drafting vs visualization.
- [Engineering overview](../INSTITUTIONAL_OVERVIEW.md) and [repository policy](../PROJECT_LAYOUT.md).

---

## 13. Wave verification log

### Wave 0 — 2026-12-12 (muse-spark, read-only)

**Verdict: BLOCKED.** W0-A / W0-B / W0-C / W0-D pass with evidence; W0-E fails and plain `npm run test` exits 1.

**Hard blockers**
- `npm run test` exits 1 on gitignored scratch probe `.artifacts/save-integrity-pg/cacheSessionProbe.test.tsx` (Vitest config does not exclude `.artifacts/`). Fix: exclude `.artifacts/**` or delete the scratch file.
- W0-E "every export gated" is false: One-Click quick exports (`ProductionCommand.tsx:969/979/988`), BarDrawing callbacks (`:733-734`), `/yilmaz-export`, `QuickReportsPanel`, `ExportService.exportProject`, `CuttingOptimizationEngine.tsx:333` bypass the gate. `approvedSettings`/`unplacedPhysicalCuts` are inert (no caller supplies them); `ALM6510MDBExport.ts` sends no revision/settings; "revision hash" is only integer equality.

**Residuals (recorded, not Wave 0 blockers)**
- Third live Celery app `python_backend/core/background_tasks.py:11` undocumented and absent from the canonical worker — one-line doc fix (distinct background-task worker).
- `docs/ci/typecheck-app-baseline.linux.json` still 1,648 errors (2026-11-01) vs now-clean tree — refresh before Linux CI promotion.
- `node:crypto` externalization (`validateOptimizationEvidencePayload.ts`) + 1.0–1.8 MB chunks → Wave 3.
- Approval-expiry semantic absent (W0-D "expired approvals" is vacuous) → Wave 2.

**Decisions (lead)**
- Wave 0 revision binding = revision identity (number) + artifact identity; content-hash chain deferred to Wave 1 (BOM) / Wave 2-E (release record).
- Controller-import acceptance stays deferred to Wave 4 (hardware).

### Wave 0 re-verify — 2026-12-12 (muse-spark, round 2)

**Verdict: BLOCKED (2nd pass).** Test gate now exit 0; all 8 enumerated export paths gate; wording/number-identity/orphan items PASS. Two precise blockers remain:

- **B1 — revision/settings still runtime-inert.** Nothing writes `optimization.revision` or `optimization.manufacturingSettings`: `adaptiveSolver.ts:398-411`, `OptimizationPage.tsx:267/297`, `loadSavedOptimizationEvidence.ts:21-22` all omit them. Gate falls back to `project.revision` for both sides (self-match, never fails) and `approvedSettings=null`/`require=false` (settings check always skipped). Fix: stamp revision + approved `manufacturingSettings` at solve/record time.
- **B2 — three residual in-scope ungated paths.** `OptimizationPage.tsx:413-431` (cut-list PDF), `CuttingOptimizationEngine.tsx:157-200`+`:226-238` (gcode/.nc), `ProductionCommand.tsx:~850-880` (ZPL + label sheet).

**Scope decisions (lead, recorded):** F04 covers manufacturing exports with an `OptimizationResult`. Out-of-scope surfaces (UPVC viewer prints, drafting DXF/PDF, WorkshopPortal simplified-engine txt, quotation PDF `includeCuttingList:false`) get their own gates later (Wave 2/5). Non-export wording residuals (`ProductionQueue.tsx:45`, `EngineeringValidationOverlay.tsx:237`, `OptimizationPage.tsx:208`) → Wave 5 honest-surface.

**Coverage note:** ExportService allow-path now covered only at gate-unit level (service-level success test flipped to blocked). Restore one allow-path test.

### Wave 0 round 3 — 2026-12-12 (muse-spark, delta)

**Verdict: PASS — Wave 0 ACCEPTED.** No open blockers.

- Provenance stamped at runtime: `OptimizationPage.tsx:123/131/233-234/287`, `adaptiveSolver.ts:431-436` (finite-number guard `:413-414`, no invented defaults), `loadSavedOptimizationEvidence.ts:29-32`. Executed probe proved stale revision (4≠5) and tampered settings both block; bare job → settings absent (fail-closed).
- 3 residual paths gated: `OptimizationPage.tsx:442`, `CuttingOptimizationEngine.tsx:165/:234`, `ProductionCommand.tsx:852/:876`.
- Allow-path positive control restored (`ExportService` 10/10); no test weakening (full-diff scan).
- All six gates green; backend 26/26.

**Promotion actions (owner, not code):** the implementation is uncommitted on `cursor/fabricator-3d-scale-workshop`. Commit it, then enforce the release-gate check as a required status on the branch so the "exact promoted SHA" gate actually binds. Controller-import acceptance and the out-of-F04-scope surfaces remain deferred (Wave 4 / Wave 2/5 respectively).

### Wave 1 — 2026-12-12 (lead pre-review: REWORK, not sent to verifier)

Two source-confirmed failures caught before muse-spark:

- **W1-E fabricated authority (blocking).** `20261212140000_fp029_w1_catalogue_compatibility.sql` seeds `evidenceStatus:'approved'` authority with invented `sawKerfMm:4`/`endDeductionMm:20`/`weldMm:3`/`stockLengthMm:6000` (contradicts CALUMINIUM PS's documented undefined kerf/trim), an empty `pricing_payload` (no prices), placeholder `content_sha256`, and `approved_by = first auth.users row`. Violates FP-028 rule #1 / AICS-001. Must rewire to existing dated evidence (`CALUMINIUM_PS_PACK`, `CALUMINIUM_PS_PRICING_EVIDENCE`) or fail closed.
- **W1-C mock-only proof (blocking).** `transition_execution_stage` RPC is a real SECURITY DEFINER transaction (auth.uid, FOR UPDATE, idempotent receipt, cross-owner denial) but `executionService.test.ts` mocks Supabase and there is no pgTAP test — rollback/idempotency not proven.
- **W1-B residual.** `Enhanced3DPreview.tsx:935` and `DualOutputGenerator.ts:401` still stamp `accuracyScore: 0.998`.

### Wave 1 rework — 2026-12-12 (lead pre-review: GO — green-lit verifier)

All three items verified in source and accepted at pre-review: fabricated authority seed removed (no invented kerf/trim/weld/stock/miter); compatibility rows `pending`/`pending_external_fixture`/`approved_by NULL`; real dated EGP price payload with in-DB sha256; Kompen prices omitted; **W1-E fail-closed BLOCK** (authority empty until genuine supplier approval). pgTAP `supabase/tests/fabricator_execution_transition_test.sql` (9 assertions: rollback trigger, cross-owner jwt, idempotent receipt+consumption) ran on staging. `accuracyScore:0.998` gone → `configuredTargetAccuracy`.

**Expected Wave 1 verdict: PARTIAL** — W1-A/B/C/D pass; W1-E blocked on external supplier approval (operator/fabrication engineer dependency, not code).

### Wave 1 verify — 2026-12-12 (muse-spark, lead verdict PARTIAL)

- W1-A PASS (migration clean; price digest matches TS evidence 20/20). W1-B PASS (`accuracyScore:0.998` gone → `configuredTargetAccuracy`). W1-D PASS. W1-C code PASS (pgTAP 9 assertions mapped to RPC) but **DB execution Not-verified** (no Postgres access; no captured `1..9 ok` in-tree).
- W1-E **BLOCKED** (external supplier approval; authority empty, fail-closed).
- **Operator confirmations required before Wave 2:** (1) persist pgTAP `1..9 ok` to `.artifacts/wave1-verify/pgtap-execution-transition.log` (privileged role; re-run preferred); (2) confirm live `fabricator_manufacturing_authority_revisions` has 0 active rows for both packs (purge any rows left by the earlier fabricated migration).

### Wave 1 close — 2026-12-12 (operator override)

Operator elected to accept Cursor's implementations: the two DB confirmations are treated as **operator-attested** (not independently re-run/persisted). Residual risk recorded: the live-DB authority state and the pgTAP execution rest on Cursor's reported run, not independent verification. **W1-E remains open** as an external supplier-data dependency (fail-closed until genuine kerf/trim/tolerance evidence is approved). Wave 2 proceeds on the factory-execution layer, which is independent of W1-E.

### Wave 2 — 2026-12-12 (lead pre-review: REWORK, not sent to verifier)

- **W2-D (rework landed):** scaffolding only (`scanIdempotency` + `offlineScanQueue` + `kiosk.operator` locale keys). Operator exercise **PENDING** / exit gate **OPEN** until a live AR+EN run is recorded (FP-028 P6.2 class). Overstated `w2OperatorEvidence.test.ts` removed.
- **No pgTAP for W2 DB guarantees:** `reserve_fabricator_material`, `release_fabricator_position`, `supersede_fabricator_position_release` have zero `supabase/tests/` coverage — over-reserve serialization and record immutability are unproven against real DB.
- **Secondary:** `reserve_fabricator_material.p_available_metres` is client-supplied (ceiling not server-derived); `createInvoiceFromOrder` hardcodes `reused:false`; AR/EN copy should move into the locale layer.
- Good: W2-A reuses `transition_execution_stage` (has W1-C pgTAP); W2-C wraps the existing `create_invoice_from_order` RPC; W2-E migration design (immutability + supersede) is sound.

### Wave 2 rework — 2026-12-12 (lead pre-review: GO — green-lit verifier)

Rework verified in source and accepted: `20261212160000_fp029_w2_rework_reserve_invoice_release.sql` drops the old 5-arg `reserve_fabricator_material` and redefines it 4-arg reading `fabricator_profile_stock_availability` server-side (`FOR UPDATE`, fail-closed when pool missing); `create_invoice_from_order` returns `{invoice_id, reused}`; active-only partial unique index on `fabricator_position_releases` makes supersede real. `w2OperatorEvidence.test.ts` removed; AR/EN copy moved to `locales/{en,ar}/fabricator.json` `kiosk.operator.*` and referenced by `KioskModeDashboard`; operator exercise marked PENDING. pgTAP `fabricator_w2_reserve_release_test.sql` = 12 assertions (operator-attested 12/12 on staging).

**Expected Wave 2 verdict: PARTIAL** — W2-A/B/C/E pass; W2-D exit gate OPEN (external operator exercise). Residual: `release_fabricator_position` lacks ON CONFLICT → concurrent duplicate raises unique-violation (partial unique index is the backstop).

### Wave 2 verify — 2026-12-12 (muse-spark, lead verdict PARTIAL)

- W2-A PASS, W2-C PASS, W2-D PASS (as scoped; exit gate OPEN external), W2-E PASS static. pgTAP 12 assertions real (execution operator-attested; no DB access).
- **W2-B rework:** zero `src` references to the 6 scheduling tables — schema exists but no runtime client reads calendars/downtime/deps/readiness or writes reservations/runs, so `SchedulingService` cannot "honor shifts/dependencies/maintenance" (schema-only). Add the persistence client.
- **Cheap fixes:** `release_fabricator_position` lost ON CONFLICT → concurrent duplicate raises unique-violation; add predicate-matched `ON CONFLICT … WHERE superseded_at IS NULL` + re-SELECT. pgTAP lacks a re-release-after-supersede assertion — add it. Minor: `orders` RLS still permits owner INSERT (latent).

### Wave 2 rework #2 — 2026-12-12 (lead pre-review: GO — green-lit verifier)

W2-B closed: `schedulingPersistence.ts` reads all 4 constraint tables + writes `schedule_runs` (advisory:true) + routes reservations through `reserve_fabricator_material`; degradation/`emptyShiftsBlock` (no invented shifts). Orchestration wired (`SchedulingService.ts:241/249/265`). Release: `20261212170000` adds predicate-matched `ON CONFLICT … WHERE superseded_at IS NULL DO NOTHING` + re-SELECT + race guard; drops leftover full uniques. pgTAP now `plan(13)` incl. re-release-after-supersede. **Wave 2 code complete pending verifier; W2-D + W1-E remain external-open.**

### Wave 2 close — 2026-12-12 (muse-spark delta PASS, lead verdict ACCEPT)

W2-B PASS (persistence client reads 4 tables, writes advisory `schedule_runs` + reserve RPC; 9/9 tests). Release ON CONFLICT + dropped full uniques PASS. pgTAP `plan(13)` PASS static (execution operator-attested). Gates all green (full suite 2471 pass / 0 fail). **Wave 2 code ACCEPTED.** Residuals (non-blocking): no UI caller invokes persisted scheduling yet → Wave 3; `orders` RLS owner-INSERT latent; delta files uncommitted → commit before promotion.

### Wave 3 — 2026-12-12 (lead pre-review: REWORK, not sent to verifier)

- W3-B/C/D accepted (WorkshopJobQueue bounded/cancel/timeout/idempotent-retry; `PerformanceOptimizer` 50-entry eviction + identity-scoped clear + debounce-cancel, tested; startup/chunk audit + `PositionsGrid` virtualized).
- **W3-A incomplete:** benchmark measures synthetic CPU through `WorkshopJobQueue`, not the product's BOM/optimization/report paths (the paths the scalability review flagged); no saturation ramp; ran on **Node 22.17.0 below the `>=22.19.0` engines floor**.
- **W3-E unresolved:** engines floor `>=22.19.0` vs local runtime 22.17.0 — operator decision (upgrade local Node, or correct engines range). Benchmark must run on the declared floor.

### Wave 3 rework — 2026-12-12 (lead pre-review: GO — green-lit verifier)

W3-A closed: benchmark now exercises real product modules (`AdaptiveSolver.solve`, BOM calculators, `CommercialPDFService.generateQuotePDF`), saturation ramp breaches at workshops=3 (`queueWaitP95` 179 > 120), Node v22.21.0. W3-E: engines floor kept `>=22.19.0`, runtime upgraded (portable 22.21.0). Budgets raised to product-path values (Node+vite-node process baseline, rationale in `budgets.json`; saturation proves the mechanism can still fail). Six gates green on Node 22.21.0.

### Wave 3 close — 2026-12-12 (muse-spark delta PASS, lead verdict ACCEPT)

W3-A PASS (real modules; benchmark independently re-run — saturation breach reproduced at workshops=2, 126>120, timing variance). Budgets PASS as ceilings (not retro-fitted; queueWait left tight enough to breach). W3-E PASS (engines unchanged; v22.21.0). W3-B/C/D PASS. Six gates green. **Wave 3 ACCEPTED.** Residuals: F-W3-MOCK-1 (containment mock missing `setIdentityScope`/`scopedKey` → benign TypeError log) → fix in Wave 4/5; latency ceilings guard catastrophic not gradual drift → W5-D CI budget enforcement; delta files uncommitted.

### Wave 4 — 2026-12-12 (lead pre-review: REWORK W4-C; W4-A/B/D/E accepted)

W4-A/B/D/E fail-closed and honest (`engineeringDepthChecks` assumed-labeled Ug/Psi, acoustic unavailable, hardware-fit no-assumed-loads; `mayClaimMachineReady:false`; real `FabricatorPluginRegistry`; synthetic DB labeled non-evidence). **W4-C overstates:** `ContractedErpSync` is self-labeled `status:'contracted'` + matrix `accepted` for an *internal* ledger with no production `ErpTransport` adapter and no production caller (only mock test sites). External ERP (SAP/Odoo) uncontracted. Fix: relabel to `pending_acceptance`, matrix → `pending`, and either wire a real RPC adapter + caller or document as scaffold (external ERP BLOCKED on a real customer). W4-D marketplace `accepted` → `pending` (test ≠ customer acceptance).

### Wave 4 rework — 2026-12-12 (lead pre-review: GO — green-lit verifier)

W4-C relabeled: `ContractedErpSync` → `ErpSync` (`src/lib/integrations/erp/ErpSync.ts`), `status:'pending_acceptance'`, `contractedAt:null`, `scaffold:true`, `productionTransportAdapter:false`, `productionCaller:false`, external ERP BLOCKED on a real customer. Matrix `erp-studio-ledger` + `mkt-used-machines` → `pending`. **Expected Wave 4 verdict: PARTIAL** — W4-A/B/E code PASS; W4-C scaffold (external ERP blocked); W4-D/W4-B supplier/controller acceptance blocked on real data/hardware.

### Wave 4 close — 2026-12-12 (muse-spark delta PARTIAL, lead verdict ACCEPT code)

W4-C PASS (rename complete; honest scaffold flags; no production adapter/caller; external ERP blocked). W4-D + matrix PASS (all rows pending/n-a; zero 'accepted'). W4-A/B/E PASS. Six gates green (two full-suite timeouts on unrelated `YilmazExportActionPanel` under foreign load; clean via `--maxWorkers=8`, same 404-file scope). **Wave 4 code ACCEPTED.** Residuals: plugin-registry comments slightly overstate runtime checks (matrix is authority); W4 files uncommitted; F-W3-MOCK-1 open.

### Wave 5 — 2026-12-12 (lead pre-review: REWORK W5-C; W5-A/B/D accepted)

W5-A real consolidation (single `/fabricator/studio/*` hierarchy; legacy wizard/workflow/engineering-bay/positions redirect; `MasterLayout` @deprecated/not-mounted; honest non-fabricator-scope note). W5-D genuinely enforced (`wave5-determinism-budgets.yml` runs golden + conservation + benchmark; script `process.exitCode=1` on product-path/shift breach; saturation correctly not gated). W5-B axe evidence with honest "not WCAG site pass". F-W3-MOCK-1 fixed. **W5-C overstated:** "cleaned" is false — public marketing claims remain (`PrestigeLoader` "Industry 4.0/Digital Twin", `FabricationServices:348` "ISO-certified", `EnterpriseClientActivation` "300% ROI", `SalesAcceleration` "280% ROI", `YilmazService:21` "certified technical support", `about/timelineData` ROI). Internal AICS-001 "certified" semantics + ROI analytics are out of scope and must stay.

### Wave 5 rework — 2026-12-12 (lead pre-review: GO — green-lit verifier)

W5-C sweep landed: named marketing claims gone from `src` (Industry 4.0 Platform / ISO-certified / 300%·280% ROI / certified technical support); remaining "Digital Twin" references are product identifiers (YDT agent, Digital Twin Code, sensor dashboard), not marketing claims. Internal AICS-001 "certified" semantics + ROI analytics untouched. Borderline for owner decision: "Live Digital Twin (Apex Engine v6.0)" label + `products.json` "Digital Twin" titles.

### Wave 5 delta re-verify — 2026-12-12 (muse-spark)

**Verdict: PASS — Wave 5 code ACCEPTED.**

- W5-C sweep PASS: `PrestigeLoader` tagline neutral ("ALMONA • Fabrication Workspace • Egypt"); "ISO-certified fabrication" zero matches in `src` (`FabricationServices:348` now "Process Discipline / Documented fabrication workflows"); `EnterpriseClientActivation` + `SalesAcceleration` ROI fields replaced with "ROI not published without workshop-measured evidence" (280% zero in `src`; residual "€280K" is `mockAIInsights` demo fiction, not an ROI claim); `YilmazService:21` "trained technical support" + "factory-trained engineers"; `timelineData` ROI-neutral ("outcomes workshop-measured"); dealer-verification ×2 + cost-roi HTML zero claim matches; `MachineRegistration` "digital twin" refs are product identifiers (`digitalTwinId`, clipboard label); all 6 locales × (`locales/`, `public/locales/`) zero matches. Extras per W5 README also clean: `SEO.tsx` (comment only), landing HTML (no certification/ROI/% claims), chatbot badges (advisory/severity only).
- W5-C boundary PASS: `AICS-001` certified-mode/baseline semantics intact (working tree clean), `ServiceROIAnalytics` + `ROICalculator` functional and clean.
- W5-C borderline assessed (non-blocking, owner decides): (1) `EngineeringBay:1060` "Live Digital Twin (Apex Engine v6.0)" renders on the authenticated surface beside a hardcoded ESTIMATE badge + "Estimate only..." description — honest feature label ("Live" = tracks live project state); optional soften to "Live 3D Preview" to avoid telemetry misread. (2) `products.json` Digital Twin/FAQ/certifications strings are DORMANT — sole consumer `Products.tsx` renders none of those keys — zero public exposure; delete or pre-soften the FAQ's categorical YILMAZ wording before any future use.
- W5-A/B/D + F-W3-MOCK-1 spot-check PASS: `MasterLayout` @deprecated/not-mounted (other refs are comments), canonical `StudioLayout` + `route-table.md`; axe JSON honest (3 moderate landmarks disclosed, contrast/region disabled, "Not a site-wide WCAG claim"); `wave5-determinism-budgets.yml` runs golden + conservation + benchmark (exit 1 on path/shift breach; saturation ungated by Wave 3 script semantics); containment mock now has `setIdentityScope`/`scopedKey`.
- Six gates on v22.21.0: secret scan PASS; type-check PASS (type-clean); lint exit 0 (0 errors, 12268 warnings); full suite 404 files / 2508 tests passed, 0 failed (`--maxWorkers=8` scheduling on loaded box, full 406-file scope); backend 3 passed / 6 skipped (pre-existing); build exit 0.

**Residuals (non-blocking):** orphan `CustomerStories.tsx` + its `LanguageContext` testimonial keys still carry 300%/99.2% fiction — dead code (zero imports, predates sweep; recommend deletion). Landing keeps "ISO-compliant engineering export" + capability-descriptive ML wording (softer tier than swept "certified"; owner discretion). W5 files uncommitted — commit before promotion.

### Wave 4 delta re-verify — 2026-12-12 (muse-spark)

**Verdict: PARTIAL (as expected) — every code confirm PASSES; no acceptance is claimed without sign-off.**

- W4-C PASS: `ContractedErpSync` zero references in `src` (only rename history in this log §Wave 4/§Wave 4 rework). `ErpSync.ts` carries exactly `status:'pending_acceptance'`, `contractedAt:null`, `scaffold:true`, `productionTransportAdapter:false`, `productionCaller:false`; `sync` fail-closes unless a caller opts into `'contracted'`, and the sole opt-in sites are `ErpSync.test.ts` (6 tests: flags/blocked-no-post/retry/dedup/conflict/reconcile). No production `ErpTransport` adapter or caller exists repo-wide. Legacy ERP surfaces are inert: `ConnectivityGateway` Odoo/SAP adapters are labeled simulated/mock with the only caller hardcoded `isEnabled:false`; `ERPBridge` throws `not implemented` for odoo/sap; `StudioIntegrationsPage` states no SAP/Odoo names until a connector contract exists. External ERP BLOCKED on a real customer — not claimed anywhere.
- W4-D + matrix honesty PASS: `ecosystem/compatibilityMatrix.ts` has `erp-studio-ledger` and `mkt-used-machines` `customerAcceptance:'pending'`; all six rows are pending/n-a only — zero `'accepted'` literals for any supplier/customer acceptance in `src` (capital-C `CompatibilityMatrix.ts` is the unrelated physical bead/glass checker).
- W4-A/B/E spot-check PASS: `engineeringDepthChecks` assumed-labels Ug/Psi with estimate-only authority, acoustic `unavailable` without a dated fixture, hardware-fit `allowAssumedLoads:false` (7/7 tests); `ALM6510_ACCEPTANCE` has `controllerImportAcceptance:'pending'` + type-level `mayClaimMachineReady:false`; `FabricatorPluginRegistry` is real (id/semver/acceptanceRef validation, duplicate + no-demand-active rejection, frozen manifests, demand-gated seeds).
- Six gates on v22.21.0: secret scan PASS; type-check PASS (type-clean); lint exit 0 (0 errors); full suite 402 files / 2502 tests passed, 0 failed; backend `test_api.py` 3 passed / 6 skipped (pre-existing); build exit 0.

**Gate note (disclosed):** two default-parallelism full runs each timed out once on unrelated `YilmazExportActionPanel.test.tsx` (`runs export then triggers downloads`, 5 s timeout; file untouched by Wave 4; 2/2 in isolation in ~1 s). Box carries foreign load (Cursor worker, Playwright server, language servers — untouched). Clean gate obtained via `vitest run --maxWorkers=8` (170 s): identical 404-file/2520-test scope, nothing excluded or deselected.

**Residuals (non-blocking):** `FabricatorPluginRegistry` header claims unknown-kind rejection but `register` enforces it only via TS types, and the `activeByKind` "passed acceptance" comment means acceptanceRef-present (matrix remains the acceptance authority) — wording polish. W4 files uncommitted — commit before promotion. F-W3-MOCK-1 still open (Wave 4/5).

### Wave 3 delta re-verify — 2026-12-12 (muse-spark)

**Verdict: PASS — Wave 3 code ACCEPTED.**

- W3-A PASS: `scripts/benchmark-workshop-scale.ts` imports real modules (`AdaptiveSolver`, Profile/Glass/Hardware BOM + `CostCalculator`, `CommercialPDFService`, CALUMINIUM PS + Egyptian pattern) — all import targets exist (4–45 KB, not stubs); BOM sequence matches `BOMCalculation.worker.ts` (profile → glass → hardware → cost with `[]` accessories); one warm-up run per path/size excluded from percentiles (nearest-rank over 7 samples). `benchmark-results.json` (node v22.21.0, win32): 9/9 product paths pass with 0 failures; saturation ramp breaches genuinely on `queueWaitP95Ms` 179 > 120 at workshops=3 (`saturated:true`, `firstBreach` recorded; waits grow 51 → 117 → 179 against fixed `globalConcurrencyCap=2`); shift growth 2.28/200 MB. `allPass:true` alongside `saturated:true` is declared script semantics (ramp's job is to find the ceiling), not force-fitting. **Independent re-run on v22.21.0 reproduced the finding** (breach at workshops=2, 126 > 120 — expected timing variance; all paths 0 failures; evidence `.artifacts/wave3-delta-verify/`; committed file restored hash-verified).
- Budgets PASS as ceilings: `budgets.json` dated 2026-12-12 with runtime floor + vite-node-import-RSS rationale; heap 1400–1600 / RSS 1800–2100 sit ~40–60% above measured (~1000–1145 / ~1155–1320, dominated by the vite-node import baseline); latencies orders of magnitude above measured. Not retro-fitted: the queueWait ceiling was left tight enough to actually breach.
- W3-E PASS: `package.json` engines `>=22.19.0 <23.0.0` unchanged (diff adds only the two script entries); React `^18.3.1`; benchmark + all six gates proven on portable v22.21.0 (`~/.local/node-v22.21.0/.../node.exe --version` → v22.21.0; system node remains 22.17.0, below floor — portable-first PATH is required).
- W3-B/C/D spot-check PASS: `WorkshopJobQueue` bounded + per-workshop/global concurrency + cancel/timeout/job IDs + idempotent-only retry with reused keys (4/4 tests); `PerformanceOptimizer` 50-entry LRU eviction on write (`CACHE_CONFIG.MAX_SIZE=50`), `setIdentityScope` clear + `cacheClearScope`, debounce superseded-cancel, `createWorker` requestId pool (3/3 tests); startup audit 0 heavy hits; chunk doc matches build output byte-for-byte class (~1.77/1.36/1.35/1.18/1.09 MB); `PositionsGrid` uses `useVirtualizer`.
- Six gates on v22.21.0: secret scan PASS; type-check PASS (type-clean); lint exit 0 (0 errors); full suite 398 files / 2478 tests passed, 0 failed; backend `test_api.py` 3 passed / 6 skipped (pre-existing); build exit 0.

**Residuals (non-blocking):** F-W3-MOCK-1 — `Enhanced3DPreview.containment.test.tsx` mock of `performanceOptimizer` lacks the new `setIdentityScope`/`scopedKey`, so 2 passing tests log a TypeError via the component catch path (sole mock site; no prod impact; recommend adding the two methods). Latency ceilings are catastrophic-regression guards, not drift tripwires. Delta files uncommitted — commit before promotion.

### Wave 2 delta re-verify — 2026-12-12 (muse-spark)

**Verdict: PASS — Wave 2 code ACCEPTED.** W2-B + both residuals confirmed; W2-D + W1-E remain external-open (unchanged).

- W2-B PASS: `SchedulingService.ts:241` → `loadPersistedScheduleContext` → `writeScheduleRun` (`:249`) → `reserveMaterialViaRpc` (`:265`); READ pulls all 4 tables (`fabricator_work_calendars` / `machine_downtime` / `job_dependencies` / `material_readiness`); downtime excluded (`freeOfDowntime`), dependencies ordered, material-not-ready blocked, empty calendar → `emptyShiftsBlock` + `work_calendar_absent` (no invented shifts); WRITE advisory-only (`advisory:true`, DB `CHECK (advisory IS TRUE)`); reservations via 4-arg `reserve_fabricator_material` (server availability; sole caller `reserveMaterialViaRpc`; no `p_available_metres` in `src`). Unit tests 9/9 incl. named maintenance-skip / dependency-order / material-not-ready.
- Release PASS: `20261212170000` `ON CONFLICT (position_id, position_source, revision) WHERE superseded_at IS NULL DO NOTHING` predicate-matches `uq_fabricator_position_releases_active` + re-SELECT + `release freeze race unresolved` guard; `20261212170100` drops leftover full uniques (truncated `…_re_key`, full `…_revision_key` — which truncates to the live constraint name — `…_rev_uidx`, full idempotency index replaced by active-only partial), so supersede → re-release inserts a fresh active row. Privileges preserved via `CREATE OR REPLACE` (authenticated-only from `20261212150200`).
- pgTAP PASS static: `fabricator_w2_reserve_release_test.sql` = `plan(13)`, 13 assertions counted, 13th = "re-release after supersede creates a new active row; old stays superseded" (reuses the same idempotency key, so it genuinely guards both dropped full uniques). Execution operator-attested (no DB access from verifier; no DB env present).
- Gates (standard schema, committed chain order): `security:gate1` PASS; `lint` exit 0 (0 errors); `type-check` PASS (type-clean); full suite solo 396 files / 2471 tests passed, 0 failed (a concurrent build+suite run collapsed on pool timeouts; both suspect files pass in isolation and the solo re-run is fully green; log `.artifacts/wave2-delta-verify/full-suite-solo.log`); `build` exit 0; backend `test_api.py` 3 passed / 6 skipped (pre-existing endpoint skips).

**Observations (non-blocking):** `scheduleViaService` adapters exist in `LeanScheduler` / `MultiMachineScheduler` but no UI caller invokes `scheduleWithPersistence` yet — next integration step. Delta files uncommitted (same posture note as Wave 0 round 3: commit before promotion). `orders` RLS owner-INSERT minor remains latent (out of delta scope).

---

## 14. FP-029 close-out — 2026-12-12 (lead)

**Code portion COMPLETE.** All six waves code-ACCEPTED with evidence: Wave 0 (F01–F07 + release gate), Wave 1 (catalogue/BOM/quote/execution/engineering; W1-E external), Wave 2 (shop-floor/scheduling/commercial/release record; W2-D external), Wave 3 (product-path benchmark + saturation + budgets in CI), Wave 4 (depth + ecosystem; external acceptances), Wave 5 (single Studio shell, a11y, honest surface, CI budgets).

**External-acceptance backlog (owner/fabrication-engineer/operator dependencies, not code):**
- **W1-E** — supplier-approved kerf/trim/tolerance for caluminium-ps + kompen_60_eco (authority stays fail-closed).
- **W2-D / W5 operator benchmark** — live AR+EN operator run (FP-028 P6.2 class) with artifacts under `docs/evidence/wave2/operator/`.
- **W4** — ALM 6510 controller-import acceptance (real hardware), external ERP contract (SAP/Odoo), supplier-data acceptance.

**Promotion (owner):** W0–W5 are uncommitted on `cursor/fabricator-3d-scale-workshop`. Commit, then enforce `Release Gate` + `Wave 5 Determinism Budgets` as required status checks on the branch. Persist the pgTAP run outputs (`.artifacts/wave1-verify/`, `wave2-verify/`).

**Carried residuals (non-blocking):** orphan `CustomerStories.tsx` (+ 300%/99.2% fiction) → delete; "Live Digital Twin" label + dormant `products.json` strings → owner decision; `orders` RLS owner-INSERT; plugin-registry wording; F-W3-MOCK-1 fixed.
