# Coverage auto-generation — consolidated LOCAL PASS

**Status:** **LOCAL PASS** · staging verification separately authorized below · **not** production · **not** merge · **not** standing cron / persistent scheduler activation · **not** FR-1  
**Proposal tip:** `c1cb0b62180f7b5cc0ff0c5989d94411907d0098` (stamp `64bcf94b`)  
**Frozen implementation SHA:** `211e66f4e8667449af816e80bffad735f2e37544`  
**Continuation correction SHA:** `0486e6ea966b3a149f6be1a71c09a151b0085df4` (stamp `f32ffaf8`)  
**Mapping tip:** `2206a8c1bd0ee631c9167660f03a4d84881633dd`

## Migrations (LF)

| Order | Path | SHA-256 (LF) |
|-------|------|--------------|
| 1 | `supabase/migrations/20261121003000_service_coverage_auto_generation_scheduler.sql` | `aeedf9ce1be9fe36f713b766daa640622f1ce63958869260e14e1dde995d0e70` |
| 2 | `supabase/migrations/20261121003100_service_coverage_scheduler_continuation_selection.sql` | `37b92a58fc866aca07cb404f78521228d9f19bf487732f51ca0d82acc561faf6` |

Defaults: **`enabled=false`**, batch **50×20**, schedule intent **00:30 Africa/Cairo**, **no pg_cron**.

**Supported durable runner (verification):** `scripts/service-workflow/coverage_generation_wake_runner.py` (LF sha256 `fcf659ad7d1ab61108756f8adb3f61563d3d66c38024cbe8b7624d2c3a237a41`). SQL `invoke_*` / PROCEDURE share lock+ledger+selection only — not per-slice durable.

## Local evidence (keep layers distinct)

| Layer | Result | Artifact |
|-------|--------|----------|
| Cursor AG-01…AG-16 (disposable) | **16/16 PASS** | `.artifacts/slice0/service-workflow/disposable_coverage_scheduler_results.json` |
| Cursor CONT-01…CONT-04 (continuation correction) | **4/4 PASS** | `.artifacts/slice0/service-workflow/disposable_coverage_scheduler_continuation_results.json` |
| Panel Vitest | **3/3 PASS** | `ServiceMachineCoveragePanel.test.tsx` |
| Spark pre-correction finding @ `211e66f4` | **54/56** with **SP-29/SP-43 FAIL** | `C:\projects\_sched_verify\runs\verify1\spark_sched_probe_results.json` (LF `398e1f7d…f229`) |
| Spark targeted PASS @ `0486e6ea` | **Preserved (Spark-authored)** | Do not overwrite; do not fold into Cursor CONT |

## Historical → correction test mapping

| Historical (Spark) | Scenario | Correction / local analogue |
|--------------------|----------|-----------------------------|
| **SP-29** | Resumed coverage sorting before the stale cursor must generate eligible occurrences on the next **fresh** scan | Selection after `complete` is cursor-free · **CONT-01** |
| **SP-43** | After a chain drains, next-day wake revisits **all** active coverages (Spark: eight), not the stale-cursor tail | Same rule · **CONT-02** |
| Full mapping | — | [`SERVICE_COVERAGE_SCHEDULER_SP29_SP43_EVIDENCE_MAPPING.md`](./SERVICE_COVERAGE_SCHEDULER_SP29_SP43_EVIDENCE_MAPPING.md) |
| Correction record | — | [`SERVICE_COVERAGE_SCHEDULER_CONTINUATION_CORRECTION.md`](./SERVICE_COVERAGE_SCHEDULER_CONTINUATION_CORRECTION.md) |

`SP-*` IDs belong to Spark’s independent battery; absence from the implementation tree is not a defect.

## Explicit non-claims

This LOCAL PASS alone does **not** authorize production, merge, standing cron, or FR-1. Staging apply + bounded verification: [`READY_FOR_SCHEDULER_STAGING_VERIFICATION.md`](./READY_FOR_SCHEDULER_STAGING_VERIFICATION.md) · apply [`SERVICE_COVERAGE_SCHEDULER_STAGING_APPLY_RECORD.md`](./SERVICE_COVERAGE_SCHEDULER_STAGING_APPLY_RECORD.md).
