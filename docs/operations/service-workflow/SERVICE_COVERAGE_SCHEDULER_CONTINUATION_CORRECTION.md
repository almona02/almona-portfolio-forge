# Coverage scheduler — continuation selection correction

**Status:** **LOCAL PASS** · **not** staging/production apply · **not** merge · **not** pg_cron activation  
**Base freeze:** `211e66f4e8667449af816e80bffad735f2e37544`  
**Correction SHA:** `0486e6ea966b3a149f6be1a71c09a151b0085df4`  
**Proposal tip:** `c1cb0b62180f7b5cc0ff0c5989d94411907d0098` (stamp `64bcf94b`)

## Rule (narrow)

`admin_private.coverage_scheduler_last_continuation()` resumes a cursor **only** when the latest **relevant** ledger run is still an unfinished chain (`incomplete` / `failed` / `running` with a committed continuation).

| Latest relevant status | Selection |
|------------------------|-----------|
| `incomplete` / `failed` / `running` with continuation | Resume that cursor |
| `complete` (or unfinished without continuation) | **Cursor-free** — older incomplete rows must not reactivate consumed cursors |
| `overlap_skipped` | **Skip** when choosing latest relevant (loser never held the chain; do not lose active progress) |
| `disabled_skipped` | **Skip** when choosing latest relevant (no work; do not drop an unfinished chain, and do not revive a finished one) |

`manual_full` remains an explicit cursor-free force via `coverage_scheduler_resolve_continuation`.

All wake entry points (Python durable runner, `invoke_coverage_generation_wake`, `run_coverage_generation_wake`) call the same helper.

## Durability comments

| Path | Role |
|------|------|
| `scripts/service-workflow/coverage_generation_wake_runner.py` | **Supported durable runner** — autocommit; commits after run-open / each slice / terminal |
| `run_coverage_generation_wake` (SQL PROCEDURE) | Same lock + ledger + selection rule; **not** per-slice durable |
| `invoke_coverage_generation_wake` | Staff/PostgREST single-transaction wake; **not** per-slice durable |

## Artifacts (LF-normalized)

| Artifact | SHA-256 (LF) |
|----------|--------------|
| Correction migration `20261121003100_service_coverage_scheduler_continuation_selection.sql` | `37b92a58fc866aca07cb404f78521228d9f19bf487732f51ca0d82acc561faf6` |
| Base scheduler migration `20261121003000_…` (unchanged @ 211e66f4) | `aeedf9ce1be9fe36f713b766daa640622f1ce63958869260e14e1dde995d0e70` |
| Durable wake runner | `fcf659ad7d1ab61108756f8adb3f61563d3d66c38024cbe8b7624d2c3a237a41` |

Defaults: **`enabled=false`**; no cron installed.

## Targeted evidence

| Layer | How | Result |
|-------|-----|--------|
| CONT-01…CONT-04 | `python scripts/service-workflow/run_disposable_coverage_scheduler_continuation.py` | **4/4 PASS** → `.artifacts/slice0/service-workflow/disposable_coverage_scheduler_continuation_results.json` |

| ID | Covers |
|----|--------|
| CONT-01 | Resumed coverage sorting before the old cursor is generated on the next cursor-free wake after the chain completes |
| CONT-02 | Completed chain + next-day wake is cursor-free across active coverages; CONT-02b overlap/disabled preserve unfinished |
| CONT-03 | Behind-cursor failure not required on cursor-holding resume; retried on next fresh scan after complete |
| CONT-04 | Python runner, `invoke_*`, and PROCEDURE share the corrected selection rule |

## Spark SP-29 / SP-43

Scenario mapping (docs only; Spark targeted PASS preserved separately):  
[`SERVICE_COVERAGE_SCHEDULER_SP29_SP43_EVIDENCE_MAPPING.md`](./SERVICE_COVERAGE_SCHEDULER_SP29_SP43_EVIDENCE_MAPPING.md)

## Out of scope

Staging apply · merge · production · pg_cron activation · reopen of AG-01…AG-16 full battery as a substitute for this targeted packet · FR-1.
