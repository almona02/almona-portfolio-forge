# Clock-triggered wake — staging apply packet

**Status:** Migration **APPLIED** · fixtures seeded · see [`SERVICE_COVERAGE_CLOCK_STAGING_APPLY_RECORD.md`](./SERVICE_COVERAGE_CLOCK_STAGING_APPLY_RECORD.md) · **READY for Spark CLK-01…08** · **not** standing cron · **not** standing `enabled=true` · **not** production · **not** merge · **not** FR-1  
**Proposal tip:** `16e18496`  
**Local PASS:** [`SERVICE_COVERAGE_CLOCK_LOCAL_PASS.md`](./SERVICE_COVERAGE_CLOCK_LOCAL_PASS.md)  
**Frozen implementation SHA:** `93790801306303d00cc3415a71bc816f6baf01d0`  
**Live stamp:** `20261121211208` `service_coverage_clock_triggered_wake_host`  
**Target DB:** `apnmoevmvihfzcnttctx` only · production `shfsebdncjnncqqnewfj` **forbidden**  
**Parent scheduler:** already on staging @ `211e66f4` + continuation `0486e6ea` — **do not reopen**

## What to apply

| Order | Source | LF sha256 | Stripped MCP copy |
|-------|--------|-----------|-------------------|
| 1 | `supabase/migrations/20261121220000_service_coverage_clock_triggered_wake_host.sql` | `dc6681a3454e13e34c6d67817540025a04c28fa031aae3cc13efab852ed66779` | [`applied-sql/clock-staging/01_20261121220000_service_coverage_clock_triggered_wake_host.sql`](./applied-sql/clock-staging/01_20261121220000_service_coverage_clock_triggered_wake_host.sql) |

**Prerequisites already on staging:** scheduler tables/RPCs + continuation selection (see [`SERVICE_COVERAGE_SCHEDULER_STAGING_APPLY_RECORD.md`](./SERVICE_COVERAGE_SCHEDULER_STAGING_APPLY_RECORD.md)).

## Post-apply invariants (operator must confirm)

| Check | Expect |
|-------|--------|
| `enabled` | **`false`** |
| `batch_limit` × `max_slices_per_wake` | **50 × 20** |
| `schedule_timezone` / `schedule_local_time` | **Africa/Cairo** / **00:30** |
| `execution_actor_id` | Existing dedicated Support actor (`b5000000-a611-4000-8000-00000000a611` or current staging binding) |
| `cron.job` for `coverage_generation_cairo_0030` | **Absent** (no standing install) |
| `has_function_privilege('authenticated', 'admin_private.coverage_scheduler_clock_wake(date)', 'EXECUTE')` | **false** |

## Hard isolation gate (before any enable)

```sql
SELECT count(*) FROM public.service_machine_coverages WHERE status = 'active';
```

- Before seed: must be **0**, or only previously approved AG-CLK fixtures.  
- If unrelated actives exist → **STOP**. Do not enable. Do not wake.

## Bounded verification window (Spark owns CLK-01…08)

Keep `enabled=false` except for the shortest enable periods. Prefer authorized **one-shot** `scheduled` fires (same path cron would call):

```text
SELECT admin_private.coverage_scheduler_clock_wake(<as_of_or_null>);
-- or durable:
python scripts/service-workflow/coverage_clock_wake_host.py --dsn "$STAGING_DSN" --as-of YYYY-MM-DD
```

| ID | Spark scenario | Pass signal |
|----|----------------|-------------|
| CLK-01 | Host wiring inventory | Inventory / docs bind SQL + durable `scheduled` path; no second generator; cron not standing-installed |
| CLK-02 | `enabled=false` scheduled fire | Ledger `disabled_skipped`; **zero** new occurrences |
| CLK-03 | Enable + scheduled fire with **only** AG-CLK fixtures | `trigger=scheduled`; execution actor; fixtures only |
| CLK-04 | Tiny batch continuation across scheduled wakes | CONT/SP-29/SP-43 sense; no cursor revive after `complete` |
| CLK-05 | Second scheduled fire same Cairo `as_of` after complete | `created=0` for already-generated sequences |
| CLK-06 | Disable after window | Further fires → `disabled_skipped`; settings `enabled=false` |
| CLK-07 | Customer/technician cannot enable or wake | 403 / authz deny; no grant broadening |
| CLK-08 | Isolation | Non-fixture actives → **STOP** before enable |

**Fixtures:** AG-CLK-prefixed synthetics only.  
**Cleanup owner:** Cursor operator after Spark finishes. Leave `enabled=false`. Do **not** install standing cron in this packet.

## Secure handoff (credentials outside git)

```
C:\projects\_almona_handoff\clock-staging-verification\
```

Populate: staging DB URL (operator), fixture credentials, fixture ID manifest, `CLEANUP_AFTER_RUN.md`, apply verify notes. Secrets must not enter the repo.

## Explicit non-authorization

Standing pg_cron · standing `enabled=true` · production · merge · FR-1 · grant broadening · reopening operator-triggered PASS @ `0486e6ea`.
