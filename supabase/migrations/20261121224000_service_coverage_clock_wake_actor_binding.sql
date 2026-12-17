-- Correction: clock/platform wakes must attribute work as the dedicated Support
-- execution actor without spoofing request.jwt.claim.role for the whole stack.
--
-- 1) caller_uid falls back to app.b1_uid when auth.uid() is absent (matches local
--    disposable semantics; staff JWT path unchanged because auth.uid() wins).
-- 2) clock_wake binds app.b1_uid to execution_actor_id and calls invoke_* without
--    setting jwt role=service_role (that spoof made nested resolve(NULL) raise
--    'Service-role actor required' per sequence).
-- 3) generate_slice still passes p_exec_actor when caller_uid is absent (prior
--    correction) as belt-and-suspenders.
--
-- Does not enable scheduler, install cron, or broaden grants.

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION admin_private.caller_uid()
RETURNS uuid
LANGUAGE sql
STABLE
SET search_path = pg_catalog, public
AS $$
  SELECT COALESCE(
    NULLIF(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid),
    NULLIF(current_setting('app.b1_uid', true), '')::uuid
  );
$$;

COMMENT ON FUNCTION admin_private.caller_uid() IS
  'JWT subject when present; otherwise optional app.b1_uid bind used by '
  'platform/service coverage wakes after dedicated-actor set_config.';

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
  v_prev_uid text := current_setting('app.b1_uid', true);
  v_out jsonb;
BEGIN
  SELECT * INTO v_settings FROM public.service_coverage_scheduler_settings WHERE id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'coverage scheduler settings missing'
      USING ERRCODE = 'P0001', DETAIL = 'coverage_scheduler_settings_missing';
  END IF;

  IF v_settings.batch_limit IS NULL OR v_settings.batch_limit <= 0
     OR v_settings.max_slices_per_wake IS NULL OR v_settings.max_slices_per_wake <= 0 THEN
    RAISE EXCEPTION 'clock wake requires non-null positive batch×slices (defaults 50×20)'
      USING ERRCODE = '22023', DETAIL = 'coverage_scheduler_clock_batch_invalid';
  END IF;

  IF v_settings.execution_actor_id IS NULL THEN
    RAISE EXCEPTION 'coverage scheduler execution actor is not configured'
      USING ERRCODE = '22023', DETAIL = 'coverage_scheduler_actor_missing';
  END IF;

  -- Bind dedicated Support actor for assert_operator + nested generate authz.
  -- Do NOT spoof JWT service_role (breaks nested workflow_resolve_actor(NULL)).
  PERFORM set_config('app.b1_uid', v_settings.execution_actor_id::text, true);

  v_out := public.invoke_coverage_generation_wake(
    'scheduled',
    v_settings.max_slices_per_wake,
    v_settings.batch_limit,
    p_as_of
  );

  PERFORM set_config('app.b1_uid', COALESCE(v_prev_uid, ''), true);

  RETURN COALESCE(v_out, '{}'::jsonb) || jsonb_build_object(
    'path', 'clock_host',
    'host_trigger', 'scheduled',
    'batch_limit', v_settings.batch_limit,
    'max_slices_per_wake', v_settings.max_slices_per_wake
  );
END;
$$;

COMMENT ON FUNCTION admin_private.coverage_scheduler_clock_wake(date) IS
  'Thin clock-triggered wake host: forces trigger=scheduled, uses settings 50×20, '
  'binds execution_actor via app.b1_uid, reuses invoke_* lock+ledger+generate_slice. '
  'Fail-closed when enabled=false → disabled_skipped. Not granted to authenticated. '
  'Does not install pg_cron; does not set enabled=true.';

COMMIT;
