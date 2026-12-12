-- REFERENCE ONLY — clock-triggered pg_cron install template
-- Proposal tip: 16e18496 (SERVICE_COVERAGE_CLOCK_TRIGGERED_WAKE_PROPOSAL.md §3)
--
-- This file is NOT applied by migrations and is NOT authorized as standing cron
-- by the clock thin-host packet. Do not run against production.
-- Do not leave enabled=true after verification.
--
-- Preferred host: SELECT admin_private.coverage_scheduler_clock_wake(NULL)
--   (trigger=scheduled, batch×slices from settings, fail-closed when enabled=false)
-- Durable verification equivalent:
--   python scripts/service-workflow/coverage_clock_wake_host.py --dsn ...
--
-- One-shot Spark verification may call clock_wake / durable host without installing cron.
-- Standing install requires a separate authorization after CLK-01…08 PASS.

-- Example (unauthorized here):
--   CREATE EXTENSION IF NOT EXISTS pg_cron;
--   SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'coverage_generation_cairo_0030';
--   SELECT cron.schedule(
--     'coverage_generation_cairo_0030',
--     '30 0 * * *',
--     $$SELECT admin_private.coverage_scheduler_clock_wake(NULL)$$
--   );
--   UPDATE cron.job
--   SET timezone = 'Africa/Cairo'
--   WHERE jobname = 'coverage_generation_cairo_0030';
--
-- DST: keep timezone = Africa/Cairo; do not hard-code a fixed UTC hour.

SELECT jsonb_build_object(
  'status', 'reference_only',
  'standing_cron_authorized', false,
  'job_name', 'coverage_generation_cairo_0030',
  'cron_expr', '30 0 * * *',
  'timezone', 'Africa/Cairo',
  'command', 'SELECT admin_private.coverage_scheduler_clock_wake(NULL)'
);
