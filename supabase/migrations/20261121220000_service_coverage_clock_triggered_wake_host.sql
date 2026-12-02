-- Clock-triggered coverage wake thin host (proposal tip 16e18496).
-- Reuses invoke_* / generate_slice path with trigger forced to 'scheduled'.
-- Defaults: 00:30 Africa/Cairo intent, batch 50×20 from settings, enabled=false.
-- Does NOT create/activate pg_cron. Does NOT set enabled=true. No grant broadening
-- to customer/technician. No second generate implementation.

BEGIN;
SET LOCAL lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- Inventory (CLK-01): documented host wiring; no second generator
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION admin_private.coverage_scheduler_clock_host_inventory()
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = pg_catalog, public
AS $$
  SELECT jsonb_build_object(
    'job_name', 'coverage_generation_cairo_0030',
    'schedule_local_time', s.schedule_local_time,
    'schedule_timezone', s.schedule_timezone,
    'cron_expr', '30 0 * * *',
    'cron_timezone', 'Africa/Cairo',
    'batch_limit', s.batch_limit,
    'max_slices_per_wake', s.max_slices_per_wake,
    'enabled', s.enabled,
    'execution_actor_id', s.execution_actor_id,
    'sql_entry', 'SELECT admin_private.coverage_scheduler_clock_wake(NULL)',
    'durable_entry',
      'scripts/service-workflow/coverage_generation_wake_runner.py --trigger scheduled',
    'thin_host_cli',
      'scripts/service-workflow/coverage_clock_wake_host.py',
    'pg_cron_install_sql',
      'scripts/service-workflow/coverage_clock_pg_cron_install.sql',
    'generate_path', 'admin_private.coverage_scheduler_generate_slice -> public.generate_machine_coverage_occurrences',
    'second_generator', false,
    'standing_cron_installed_by_this_migration', false,
    'trigger', 'scheduled'
  )
  FROM public.service_coverage_scheduler_settings s
  WHERE s.id;
$$;

COMMENT ON FUNCTION admin_private.coverage_scheduler_clock_host_inventory() IS
  'CLK-01 inventory: pg_cron job would call coverage_scheduler_clock_wake (trigger=scheduled) '
  'or the durable Python runner with the same trigger. No second generate path. '
  'This migration does not install cron.';

-- ---------------------------------------------------------------------------
-- Thin SQL host entry: always trigger=scheduled; batch/slices from settings
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION admin_private.coverage_scheduler_clock_wake(
  p_as_of date DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, admin_private
AS $$
DECLARE
  v_settings public.service_coverage_scheduler_settings%ROWTYPE;
  v_out jsonb;
BEGIN
  SELECT * INTO v_settings FROM public.service_coverage_scheduler_settings WHERE id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'coverage scheduler settings missing'
      USING ERRCODE = 'P0001', DETAIL = 'coverage_scheduler_settings_missing';
  END IF;

  -- Fail closed is owned by invoke_* (disabled_skipped ledger). Clock host never
  -- enables the scheduler and never invents a second generate implementation.
  IF v_settings.batch_limit IS NULL OR v_settings.batch_limit <= 0
     OR v_settings.max_slices_per_wake IS NULL OR v_settings.max_slices_per_wake <= 0 THEN
    RAISE EXCEPTION 'clock wake requires non-null positive batch×slices (defaults 50×20)'
      USING ERRCODE = '22023', DETAIL = 'coverage_scheduler_clock_batch_invalid';
  END IF;

  -- Platform clock identity (not a client JWT). Allows assert_operator via
  -- is_service_role_request without broadening customer/technician grants.
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);

  v_out := public.invoke_coverage_generation_wake(
    'scheduled',
    v_settings.max_slices_per_wake,
    v_settings.batch_limit,
    p_as_of
  );

  RETURN COALESCE(v_out, '{}'::jsonb) || jsonb_build_object(
    'path', 'clock_host',
    'host_trigger', 'scheduled',
    'batch_limit', v_settings.batch_limit,
    'max_slices_per_wake', v_settings.max_slices_per_wake
  );
END;
$$;

COMMENT ON FUNCTION admin_private.coverage_scheduler_clock_wake(date) IS
  'Thin clock-triggered wake host: forces trigger=scheduled, uses settings 50×20 '
  '(or configured batch×slices), reuses invoke_* lock+ledger+generate_slice. '
  'Fail-closed when enabled=false → disabled_skipped. Not granted to authenticated. '
  'Does not install pg_cron; does not set enabled=true.';

REVOKE ALL ON FUNCTION admin_private.coverage_scheduler_clock_host_inventory()
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION admin_private.coverage_scheduler_clock_wake(date)
  FROM PUBLIC, anon, authenticated;

-- Cron / platform runners only. No customer or technician execute.
GRANT EXECUTE ON FUNCTION admin_private.coverage_scheduler_clock_host_inventory()
  TO service_role;
GRANT EXECUTE ON FUNCTION admin_private.coverage_scheduler_clock_wake(date)
  TO service_role;

-- Preserve schedule intent + defaults without enabling or installing cron.
UPDATE public.service_coverage_scheduler_settings
SET
  schedule_local_time = time '00:30',
  schedule_timezone = 'Africa/Cairo',
  batch_limit = COALESCE(NULLIF(batch_limit, 0), 50),
  max_slices_per_wake = COALESCE(NULLIF(max_slices_per_wake, 0), 20)
  -- enabled intentionally untouched (must remain false unless operator toggles)
WHERE id;

COMMENT ON TABLE public.service_coverage_scheduler_settings IS
  'Coverage auto-generation controls. enabled defaults false. Clock host: '
  'admin_private.coverage_scheduler_clock_wake; durable: coverage_generation_wake_runner.py. '
  'pg_cron install is out of band (coverage_clock_pg_cron_install.sql) and not authorized '
  'by the clock-triggered thin-host migration.';

COMMIT;
