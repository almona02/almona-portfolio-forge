# Clock-triggered wake thin host — staging apply record

**Status:** **APPLIED** on staging · fixtures seeded · isolation gate **PASS** · **READY for Spark CLK-01…08** · **not** standing cron · **not** standing `enabled=true` · **not** production · **not** merge  
**Frozen implementation SHA:** `93790801306303d00cc3415a71bc816f6baf01d0`  
**Proposal tip:** `16e18496`  
**Target DB:** `apnmoevmvihfzcnttctx` (`almona02-staging`) · production `shfsebdncjnncqqnewfj` **not used**  
**Applied via:** Supabase MCP `apply_migration` (operator/Cursor)  
**Live stamp:** `schema_migrations.version = 20261121211208` · name `service_coverage_clock_triggered_wake_host`

## Reviewed source

| Source | LF sha256 |
|--------|-----------|
| `supabase/migrations/20261121220000_service_coverage_clock_triggered_wake_host.sql` | `dc6681a3454e13e34c6d67817540025a04c28fa031aae3cc13efab852ed66779` |
| Stripped MCP copy | `docs/operations/service-workflow/applied-sql/clock-staging/01_…sql` |

## Post-apply invariants (operator-confirmed)

| Check | Value |
|-------|-------|
| `enabled` | **`false`** |
| `batch_limit` × `max_slices_per_wake` | **50 × 20** |
| `schedule_timezone` / `schedule_local_time` | **Africa/Cairo** / **00:30:00** |
| `execution_actor_id` | `b5000000-a611-4000-8000-00000000a611` (support) |
| `cron` schema / `coverage_generation_cairo_0030` job | **Absent** (`cron` schema does not exist) |
| `authenticated` EXECUTE on `coverage_scheduler_clock_wake(date)` | **false** |
| `anon` EXECUTE on `coverage_scheduler_clock_wake(date)` | **false** |
| `service_role` EXECUTE on `coverage_scheduler_clock_wake(date)` | **true** |
| Inventory `second_generator` | **false** |
| Inventory `standing_cron_installed_by_this_migration` | **false** |
| Inventory `trigger` | **`scheduled`** |

## Isolation gate (CLK-08)

| Check | Value |
|------|------:|
| Active coverages | **1** |
| Non-`AG-CLK%` actives | **0** |
| Gate | **PASS** — only fixture active before enable |

## AG-CLK fixtures (non-secret)

| Item | Value |
|------|-------|
| Prefix | `AG-CLK` |
| Machine | `AG-CLK-SN-001` · `a611c101-0000-4000-8000-000000000001` |
| Routine | `AG-CLK-R1` · `ec8480a5-a2e0-4c89-aac7-6699bb17f6fc` |
| Published version | `90fd82f9-8dcd-4ef3-b57b-da197b257628` (ordinal 1) |
| Coverage | `b429fdfb-b086-4815-9400-b44e6793ac49` · active · 30 days · 2026-01-01…2026-06-30 |
| Staff emails | `ag.clk.admin|support|tech|customer@almona.invalid` |
| Password grants | **200** (verified against staging Auth) |
| Execution actor | retained `b5000000-a611-4000-8000-00000000a611` |

Secrets / passwords / any DSN: **only** under out-of-git handoff  
`C:\projects\_almona_handoff\clock-staging-verification\`

## Privileged wake ownership

`admin_private.coverage_scheduler_clock_wake` remains **service_role only**.  
Staff fixture JWTs observe enable/disable, authz deny (CLK-07), and ledger visibility.  
One-shot `scheduled` fires for CLK-02…06 are **operator-executed** (MCP/`clock_wake` or durable DSN) and labeled as such for Spark — matching the prior AG-SCHED split.

## Explicit non-authorization

Standing pg_cron · standing `enabled=true` · production · merge · FR-1 · grant broadening · Spark PASS (Spark owns CLK-01…08).
