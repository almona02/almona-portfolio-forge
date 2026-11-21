# Clock-triggered wake thin host — LOCAL PASS

**Status:** **LOCAL PASS** · staging verification separately authorized · **not** standing cron · **not** `enabled=true` standing · **not** production · **not** merge · **not** FR-1  
**Proposal tip:** `16e184968f5abf58b41f5807b4f18f852e7c2fe8` ([`SERVICE_COVERAGE_CLOCK_TRIGGERED_WAKE_PROPOSAL.md`](./SERVICE_COVERAGE_CLOCK_TRIGGERED_WAKE_PROPOSAL.md) §3)  
**Frozen implementation SHA:** `93790801306303d00cc3415a71bc816f6baf01d0`  
**Operator-triggered parent:** PASS @ `0486e6ea` — **not reopened**

## Artifacts (LF sha256)

| Artifact | Path | SHA-256 (LF) |
|----------|------|--------------|
| Clock host migration | `supabase/migrations/20261121220000_service_coverage_clock_triggered_wake_host.sql` | `dc6681a3454e13e34c6d67817540025a04c28fa031aae3cc13efab852ed66779` |
| Durable runner (reuse) | `scripts/service-workflow/coverage_generation_wake_runner.py` | `fcf659ad7d1ab61108756f8adb3f61563d3d66c38024cbe8b7624d2c3a237a41` |
| Thin durable CLI | `scripts/service-workflow/coverage_clock_wake_host.py` | `d0a66c6d61e32f37463d99d99c47268ecf95505830b394f234e5c1902c0b95bb` |
| pg_cron install (reference only) | `scripts/service-workflow/coverage_clock_pg_cron_install.sql` | `8223048f24c9d43290db9131ad66f16547f19783d29ee4f46ef163db9e13bd6f` |
| Disposable battery | `scripts/service-workflow/run_disposable_coverage_clock_wake.py` | `29a02119e3874a13c8c3814d0d7f60e38d05e9846e41d0a331487e967d839996` |

## Defaults (unchanged / enforced)

| Setting | Value |
|---------|-------|
| `enabled` | **`false`** after local run |
| Batch × slices | **50 × 20** |
| Schedule intent | **00:30 Africa/Cairo** |
| Trigger | **`scheduled`** |
| Standing pg_cron | **Not installed** by migration |
| Generate path | Existing `coverage_scheduler_generate_slice` → `generate_machine_coverage_occurrences` (**no second generator**) |
| Grants | `coverage_scheduler_clock_wake` / inventory → **service_role only** (not authenticated / customer / technician) |

## Mechanism

| Piece | Role |
|-------|------|
| `admin_private.coverage_scheduler_clock_wake(date)` | Thin SQL host: forces `trigger=scheduled`, uses settings batch×slices, reuses `invoke_coverage_generation_wake` (B-SCHED-1/2) |
| `coverage_clock_wake_host.py` | Thin durable host: same binary path as cron intent via `coverage_generation_wake_runner.py --trigger scheduled` |
| `coverage_clock_pg_cron_install.sql` | Reference-only `pg_cron` template — **not** authorized as standing install |
| Fail-closed | `enabled=false` → ledger `disabled_skipped`; zero new occurrences |

## Local evidence

| Layer | Result | Artifact |
|-------|--------|----------|
| Cursor CLK-01…CLK-08 disposable | **8/8 PASS** | `.artifacts/slice0/service-workflow/disposable_coverage_clock_wake_results.json` |

| ID | Scenario | Local signal |
|----|----------|--------------|
| CLK-01 | Host wiring inventory | Inventory + same `scheduled` path; `second_generator=false`; no cron install |
| CLK-02 | `enabled=false` scheduled fire | Durable + SQL → `disabled_skipped`; zero occurrences |
| CLK-03 | Enable + scheduled one-shot (AG-CLK fixtures) | `trigger=scheduled`; execution actor attribution; fixture occurrences only |
| CLK-04 | Tiny-batch continuation across scheduled wakes | Incomplete → resume → cursor-free after complete |
| CLK-05 | Second scheduled fire same `as_of` | `created=0`; no duplicate sequences |
| CLK-06 | Disable after window | Further fires → `disabled_skipped`; settings `enabled=false` |
| CLK-07 | Customer/technician denied | Enable + invoke denied; clock_wake not granted to `authenticated` |
| CLK-08 | Isolation gate | Zero actives before seed; fixture-only actives before enable |

## Explicit non-claims

This LOCAL PASS does **not** authorize standing cron, standing enable, staging apply completion, Spark PASS, merge, production, or FR-1. Staging packet: [`SERVICE_COVERAGE_CLOCK_STAGING_APPLY_PACKET.md`](./SERVICE_COVERAGE_CLOCK_STAGING_APPLY_PACKET.md). Spark owns CLK-01…08 on staging.
