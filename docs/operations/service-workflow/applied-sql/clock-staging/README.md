# Applied SQL payloads — Clock-triggered wake thin host (staging)

LF copy of `supabase/migrations/20261121220000_service_coverage_clock_triggered_wake_host.sql` with outer `BEGIN` / `COMMIT` / `SET LOCAL lock_timeout` stripped for MCP `apply_migration`.

See [`../../SERVICE_COVERAGE_CLOCK_STAGING_APPLY_PACKET.md`](../../SERVICE_COVERAGE_CLOCK_STAGING_APPLY_PACKET.md).

**Does not** install pg_cron. **Does not** set `enabled=true`. Production forbidden.
