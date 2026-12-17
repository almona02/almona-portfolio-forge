# FP-029 Wave 2 — Connect the factory (evidence)

Hand-off notes for verifier. Do **not** treat this as manufacturing-ready.

## Persistence type + write paths

| Concern | Persistence | Write path |
|---------|-------------|------------|
| W2-A scan completion + stock | `execution_stages`, `execution_transition_receipts`, `inventory_consumption` | `transition_execution_stage` RPC (lock-first, required idempotency key, unique stage+bom consumption) |
| W2-B scheduling | `fabricator_work_calendars`, `fabricator_machine_downtime`, `fabricator_job_dependencies`, `fabricator_material_readiness`, `fabricator_schedule_runs`, `fabricator_material_reservations`, `fabricator_profile_stock_availability` | `SchedulingService.scheduleWithPersistence` **reads** calendars/downtime/deps/readiness, **writes** `fabricator_schedule_runs`, reserves via `reserve_fabricator_material` (server availability). Absent rows → stated `degradations` (no invented defaults). Advisory only. |
| W2-C commercial | `orders`, `invoices`, `payments` | `convert_fabricator_pose_quote_to_order`, `create_invoice_from_order` → `{invoice_id, reused}`, `record_manual_invoice_payment` |
| W2-E release | `fabricator_position_releases` (immutable; supersede columns; active-only unique) | `release_fabricator_position` / `supersede_fabricator_position_release`; browser INSERT revoked |

## W2-D — code scaffolding; operator exercise PENDING

**Exit gate: OPEN** (external operator dependency — same class as FP-028 P6.2 live gates).

Scaffolding in-repo (not operator evidence):

- `scanIdempotency.ts` + unit tests
- `offlineScanQueue.ts` + unit tests (enqueue/reload duplicate collapse)
- AR/EN operator copy in `locales/{en,ar}/fabricator.json` under `kiosk.operator.*` (kiosk UI references those keys)

**Required before W2-D can close:** a recorded live operator run in Arabic **and** English (scan → completion, offline/reload recovery, concurrent second account, machine passport link), with artifacts under `docs/evidence/wave2/operator/`.

## Invalidation

Workflow store nulls `positionRelease` on design/BOM/optimization/settings edits.
Server supersede RPC marks the active release `superseded_at` when the same revision must be invalidated without a bump.

## Migrations / pgTAP

- `20261212150000` … `20261212150300` (initial W2)
- `20261212160000_fp029_w2_rework_reserve_invoice_release.sql` (server-side availability, invoice reused payload, active-only release unique)
- `supabase/tests/fabricator_w2_reserve_release_test.sql` — pgTAP for reserve / release / supersede
- **Persisted run:** `pgtap-w2-reserve-release.log` — staging `apnmoevmvihfzcnttctx`, `1..13` all ok
