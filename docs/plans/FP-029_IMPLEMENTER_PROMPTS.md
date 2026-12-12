# FP-029 — Cursor Implementer Prompts

Companion to [`FP-029_FABRICATOR_PRO_MASTERPLAN.md`](FP-029_FABRICATOR_PRO_MASTERPLAN.md). These are the **implementer** prompts for Cursor plan mode, mirroring the muse-spark **verifier** wave prompts one-to-one on the same wave/workstream IDs and exit gates.

Handoff loop (owned by **lead**):

1. lead hands the Wave N implementer prompt → **Cursor** (plan mode).
2. Cursor implements, runs the standard gates, returns diff + evidence.
3. lead hands the Wave N verifier prompt → **muse-spark** (independent, read-only).
4. muse-spark returns the report in the fixed schema.
5. lead accepts / requests more evidence / marks BLOCKED. Only then does Wave N+1 begin.

---

## Shared implementer preamble (paste at the top of every Cursor session)

**Role.** You are the implementer for Fabricator Pro, executing ONE wave of FP-029 (`docs/plans/FP-029_FABRICATOR_PRO_MASTERPLAN.md`). A separate verifier (muse-spark) independently confirms your work afterward. Do not declare a wave done — your job is to reach the wave's exit gate with reproducible evidence and then hand off.

**Hard rules (non-negotiable).**

1. **Red → green.** For every defect, first add or strengthen a failing regression that proves the defect, then make the smallest production change that passes it. Never weaken an assertion, delete a test, or turn a blocking error into a fallback to make a test pass. A test that passes only because it was weakened is a FAIL.
2. **Re-locate by symbol.** Audit line numbers are stale (2026-09/10). Find every cited location by function/class/export name and report the current `file:line`.
3. **Deterministic authority.** Manufacturing calculations are the authority. Advisory/AI guidance stays separate. Never change a formula without source evidence and a golden fixture.
4. **Fail closed.** Missing/unapproved system data blocks with a typed error; no generic defaults, no invented stock/prices/tolerances.
5. **Type gate.** `npm run type-check` is a baseline-DELTA gate (pass = no NEW regression vs `docs/ci/typecheck-app-baseline.json`, baseline 1,791). Fix new regressions (currently `src/components/SEO.tsx` TS2345). `npm run type-check:strict` (≈1,684 pre-existing errors) is **report-only** in Wave 0 — do not attempt to zero it.
6. **Lint.** Errors must be 0. Warnings baseline ≈15,792 (dated); report the count, do not chase warnings to zero.
7. **Evidence.** Run the standard gates and capture actual output. Never write "0 errors" or "pass" without the log line. A failing gate blocks the wave; a regressed type baseline blocks the wave.
8. **Working tree.** Run `git status` first. Do not absorb unrelated changes. The tree is already dirty (`output/pdf/optimization-cutlist-diagnostic.pdf`, `shield-hackathon/`) — preserve it, do not overwrite. Keep each fix small and focused (<300 lines where possible).
9. **No blanket changes.** No `npm audit fix --force`, no Next.js/ORM rewrite, no dependency major bump outside W3-E.
10. **Honesty.** Never claim "machine-ready", "manufacturing-ready", or "parity" from file generation alone. Those require the acceptance evidence named in the wave.

**Standard gates** (run all that apply, capture output):

```sh
npm run lint
npm run type-check
npm run type-check:strict
npm run test
npm run build
npm run security:gate1
```

Windows fallbacks:

```sh
.\node_modules\.bin\eslint.cmd src
.\node_modules\.bin\tsc.cmd --noEmit
.\node_modules\.bin\vitest.cmd run
.\node_modules\.bin\vite.cmd build --mode production
```

**Output for every workstream:** current `file:line`, the regression test name(s), and the gate command output. End with a handoff note listing what changed and what remains for the verifier.

---

## Wave 0 — Stabilize the release (P0 blockers)

Scope: F01–F05, F07, scalability P0.
Exit gate: F01–F07 reproduced as regression cases and fixed; a failing gate blocks promotion; no stale or incomplete artifact can be released.

- **W0-A (F01/F02 — machine-export honesty).** In `src/components/fabricator/ProductionCommand.tsx` (the send/simulate dispatch): remove the false-success path — no success result until a real transport acknowledges; separate `generated → downloaded → transmitted → accepted → completed`; propagate export errors. In `python_backend/apis/v2/alm6510_export.py` (the per-cut conversion loop) and `src/lib/exports/ALM6510MDBExport.ts`: reject the entire batch on any invalid/missing cut (all-or-nothing); label JSON as intermediate/debug; remove "machine-ready MDB" wording (no real binary encoder + controller acceptance exists). Add regression tests for both; name them.
- **W0-B (F05 + scalability P0 — type & release checks).** Ensure `npm run type-check` lists real files (not "0 files"); fix `src/components/SEO.tsx` TS2345 so the baseline-delta gate passes (do NOT zero the strict baseline). Add/confirm a CI release gate (lint + type-check + test + build) that runs on the exact promoted SHA; name the workflow file. Scalability P0: identify the deployed FastAPI target (`apis.main:app` vs `api.prestige_endpoints` vs `apis.v2.app`) and the Celery app target (`python_backend/celery_app.py` vs `core/celery_app.py`); make the docker/railway descriptors agree on exactly one and document it.
- **W0-C (F03 — workflow-state scoping).** In `src/store/workflowStore.ts`: scope state to owner + project + pose + revision. Switching pose must invalidate BOM/optimization/quote/documents; hydration (reload/deep link) must reject mismatched artifact revisions. Add regression: switch pose A→B, confirm no stale plan/quote survives.
- **W0-D (F07 — one validation model).** In `src/lib/fabricator/validation/WorkflowValidator.ts`: reject unknown steps; add `commercial` to the step model/order; make the layout-validation banner block its outlet. Add tests: empty-state commercial, direct navigation, missing BOM/optimization, expired approvals, stale revisions.
- **W0-E (F04 — single release gate).** In `src/lib/fabricator/production/machineExportPreflight.ts`: add a production caller that invokes it for every export, enforcing required-piece identity/quantity, placed quantity, both end angles, stock balance, unplaced cuts, approved settings, revision hash.

---

## Wave 1 — Qualify data & the deterministic core (P1)

Scope: versioned catalogue/price data, canonical BOM/quote identity, transactional execution, engineering evidence, two approved systems.
Exit gate: the two selected systems (1 aluminium, 1 UPVC) pass end-to-end; BOM, optimization, quote and production agree by identity, quantity and length; unsupported combinations block release.

- **W1-A (catalogue/price provenance).** Version system-pack and price records with source documents, approval history, and a compatibility matrix. Incomplete packs fail closed (preserve FP-028 A2 — never fall back to a generic).
- **W1-B (BOM/quote identity — F06/F08).** In `src/lib/fabricator/PresetAwareBOMGenerator.ts`: hash ALL BOM-affecting inputs in the cache key (component data, hardware, glazing, price/catalogue revision); remove the hardcoded `0.998` accuracy target and separate measured validation evidence from configured targets. In `src/lib/fabricator/bom/CostCalculator.ts` and `src/components/fabricator/workflow/QuoteBuilder.tsx`: persist quote revisions with source BOM/optimization hashes, currency, dated price inputs, and explicit money-rounding.
- **W1-C (transactional execution — F09).** In `src/services/executionService.ts`: resolve operator identity server-side (not literal `current_user`); run transition + stock movement + audit event in one idempotent transaction. Tests: retries, concurrent scans, rollback, cross-owner access.
- **W1-D (engineering evidence — F10).** In `src/components/fabricator/EngineeringBay.tsx` and `src/lib/physics/ThermalEngine.ts`: require finite positive dimensions; derive loads/areas from the approved project or show an explicit estimate; reject negative-perimeter geometry (add the test).
- **W1-E (two approved systems).** Name the two systems; create/seed the authority/compatibility rows + evidence so the authority table/RPC is non-empty for them (FP-028 noted ROCK60 authority rows = 0 — this must no longer be 0 for the approved systems).

---

## Wave 2 — Connect the factory (durability + workshop)

Scope: shop-floor scanning, scheduling consolidation, commercial continuity, bilingual/offline validation, release record.
Exit gate: duplicate scans/retries consume stock once; failed transactions leave no partial completion; two users cannot over-reserve the same material; scheduling honors shifts, dependencies and maintenance.

- **W2-A (barcode scanning — G14).** Scan→lookup→completion is idempotent; a duplicate scan returns the same result without double-consuming stock.
- **W2-B (scheduling — F12).** One scheduling service is the production caller behind `LeanScheduler` / `MultiMachineScheduler` / the genetic module; advisory scheduling stays separate from authoritative cutting; resources, calendars, material readiness, dependencies and downtime are persisted.
- **W2-C (commercial continuity).** Quote→order→invoice references exist; invoice/payment writes go through server RPCs (not browser insert) with idempotency; overpayments, wrong currency and double payment are rejected.
- **W2-D (bilingual + offline).** Arabic/English operator flows, reload/offline recovery, concurrent users, and machine passport links are exercised — produce the evidence, not just the code paths.
- **W2-E (release record).** The immutable production release record binds owner, project, pose revision, catalogue/rule versions, settings provenance, BOM hash, piece ledger, price snapshot, controller/postprocessor version, validation evidence, and approver. Confirm the persistence type, the write path, and that design/settings changes invalidate it.

---

## Wave 3 — Scale (performance + scalability)

Scope: measured benchmarks, bounded queues/concurrency, cache/debounce hardening, chunk/virtualization, runtime staging.
Exit gate: p50/p95/p99 latency, heap/RSS, event-loop delay, and queue wait within published budgets at increasing concurrency until saturation; memory stable across a full shift.

- **W3-A (benchmark evidence).** A benchmark harness records small/medium/large jobs with concurrent workshops. Report the actual numbers and the budget each was compared against.
- **W3-B (queues/concurrency).** Bounded job queues, per-workshop concurrency, cancellation, timeouts, job IDs. Retry only idempotent work; prove retries cannot consume stock or release production twice.
- **W3-C (cache/debounce — scalability P1).** `PerformanceOptimizer.cacheSet` enforces the 50-entry limit (evict on write, scoped keys, clear on identity change); `PerformanceOptimizer.debounce` settles/cancels superseded callers; the worker wrapper reuses a bounded worker with request correlation and timeout.
- **W3-D (chunks/virtualization).** Route-chunk measurement (`npm run build:analyze` or equivalent), virtualize large lists, and a startup-import audit of 3D/TensorFlow/PDF/spreadsheet libraries.
- **W3-E (runtime staging).** Patched Node 22 first; Node 24 / React 19 as separate compatibility changes. Report current engines and migration notes.

---

## Wave 4 — Depth & ecosystem (functionality + ecosystem)

Scope: engineering depth, real machine transport, IFC/BIM + ERP, supplier/marketplace, SDK boundary.
Exit gate: each addition has supplier/customer acceptance and a maintained compatibility matrix, prioritized by actual order demand.

- **W4-A (engineering depth).** U-value/thermal summary (G8), continuous plausibility checks (G7), acoustic, and hardware-fit rules are present and evidence-backed (approved inputs, no assumed loads).
- **W4-B (machine transport — F02).** A real binary MDB encoder + schema + controller-import acceptance exists; the JSON path is labeled intermediate. Controllers are extended only by actual order demand.
- **W4-C (BIM/ERP — F11).** In `src/lib/exports/BIMExporter.ts`: valid IFC geometry, unique identifiers (no fixed GUID), schema/viewer tests. One ERP integration with retry, dedup and reconciliation (G17) is contracted.
- **W4-D (supplier/marketplace).** Supplier database (G15) and marketplace reliability changes are present and exercised.
- **W4-E (SDK/architecture).** A plugin/SDK boundary exists for vertical integrations; the architecture remains React/Vite/Supabase/FastAPI (no Next.js/ORM rewrite).

---

## Wave 5 — Polish & consolidate (determinism + polish)

Scope: shell consolidation, design-system + a11y, honest public surface, CI-enforced budgets.
Exit gate: a single canonical shell; accessibility conformance; an honest public surface; an operator benchmark before any speed claim.

- **W5-A (shell consolidation — G12/G13).** Consolidate the four shells (legacy wizard, workflow pages, master layout, studio) into one canonical Studio hierarchy; audit/remove orphan routes (G12); consolidate dashboards to one canonical surface (G13). Report the route table.
- **W5-B (design system + a11y).** Dark Gold Prestige design-system consistency and accessibility conformance (keyboard, screen-reader, contrast) against the UX/accessibility audit.
- **W5-C (honest public surface).** Per-route SEO overrides and canonical metadata; exclude authenticated operational screens from indexing; remove unsupported accuracy/ROI/certification claims (`src/components/SEO.tsx` and landing pages).
- **W5-D (determinism + budgets in CI).** Golden replay (`src/tests/fabricator/fp024c13GoldenReplay.test.ts`) and the conservation suite are green; performance and determinism budgets are enforced in CI, not just documented.
