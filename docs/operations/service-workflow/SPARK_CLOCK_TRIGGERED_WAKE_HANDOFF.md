# Spark — Clock-triggered wake staging handoff (CLK-01…08)

**Status:** Staging apply + AG-CLK fixtures **READY** · Spark owns CLK-01…08  
**Proposal tip:** `16e18496`  
**Frozen implementation SHA:** `93790801306303d00cc3415a71bc816f6baf01d0`  
**Local PASS:** [`SERVICE_COVERAGE_CLOCK_LOCAL_PASS.md`](./SERVICE_COVERAGE_CLOCK_LOCAL_PASS.md)  
**Apply packet / record:** [`SERVICE_COVERAGE_CLOCK_STAGING_APPLY_PACKET.md`](./SERVICE_COVERAGE_CLOCK_STAGING_APPLY_PACKET.md) · [`SERVICE_COVERAGE_CLOCK_STAGING_APPLY_RECORD.md`](./SERVICE_COVERAGE_CLOCK_STAGING_APPLY_RECORD.md)  
**Staging:** `apnmoevmvihfzcnttctx` only · production forbidden  
**Secure handoff:** `C:\projects\_almona_handoff\clock-staging-verification\`

## Authority split

| Role | Owns |
|------|------|
| Cursor | Implementation, local CLK disposable, staging apply packet, cleanup after Spark |
| **Spark** | Independent staging CLK-01…08 verdict (HTTP/SQL/browser as Spark chooses) |
| Operator | Authorize apply; hold secrets out of git |

Cursor disposable evidence is **supporting only**. Do **not** treat Cursor 8/8 as Spark PASS.

## Freeze bindings

| Item | Value |
|------|-------|
| Migration | `20261121220000_service_coverage_clock_triggered_wake_host.sql` · LF `dc6681a3…66779` |
| Durable path | `coverage_generation_wake_runner.py` / `coverage_clock_wake_host.py` · `--trigger scheduled` |
| SQL path | `admin_private.coverage_scheduler_clock_wake(date)` |
| Defaults | `enabled=false` · 50×20 · 00:30 Africa/Cairo · trigger=`scheduled` |
| Standing cron | **Not installed** · reference only: `coverage_clock_pg_cron_install.sql` |

## Spark battery (CLK-01…08)

Use apply packet scenarios. Prefer one-shot `scheduled` (same binary/path cron would call). Leave `enabled=false` after the window. **Do not** install standing cron unless a later packet authorizes it.

## Cleanup

Cursor operator: purge AG-CLK fixtures + window ledger rows; revoke any temporary share; shred secrets; confirm `enabled=false` and no `coverage_generation_cairo_0030` cron job.
