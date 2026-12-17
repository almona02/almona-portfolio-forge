-- Correction: platform/service-role clock wakes must pass the dedicated
-- execution actor into generate_machine_coverage_occurrences.
-- Staging caller_uid() is auth.uid()-only; app.b1_uid alone is not sufficient
-- when is_service_role_request() is true and p_actor_id is NULL.
-- Staff JWT path unchanged (caller_uid present → keep p_actor_id NULL).
-- Does not enable scheduler, install cron, or broaden grants.

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION admin_private.coverage_scheduler_generate_slice(
  p_as_of date,
  p_exec_actor uuid,
  p_batch_limit integer,
  p_continue_coverage_id uuid,
  p_continue_sequence integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, admin_private
AS $$
DECLARE
  v_prev_uid text := current_setting('app.b1_uid', true);
  v_role text;
  v_out jsonb;
  v_actor_arg uuid;
BEGIN
  IF p_exec_actor IS NULL THEN
    RAISE EXCEPTION 'coverage scheduler execution actor is not configured'
      USING ERRCODE = '22023', DETAIL = 'coverage_scheduler_actor_missing';
  END IF;

  SELECT role::text INTO v_role FROM public.profiles WHERE id = p_exec_actor;
  IF v_role IS DISTINCT FROM 'support' THEN
    RAISE EXCEPTION 'execution actor must be support'
      USING ERRCODE = '22023', DETAIL = 'coverage_scheduler_actor_invalid';
  END IF;

  PERFORM set_config('app.b1_uid', p_exec_actor::text, true);

  -- Staff JWT sessions keep NULL (no impersonation). Platform/service/clock
  -- sessions have no caller_uid and must supply the dedicated Support actor.
  IF admin_private.caller_uid() IS NULL THEN
    v_actor_arg := p_exec_actor;
  ELSE
    v_actor_arg := NULL;
  END IF;

  v_out := public.generate_machine_coverage_occurrences(
    p_as_of,
    NULL,
    v_actor_arg,
    p_batch_limit,
    p_continue_coverage_id,
    p_continue_sequence
  );

  PERFORM set_config('app.b1_uid', COALESCE(v_prev_uid, ''), true);
  RETURN v_out;
END;
$$;

COMMENT ON FUNCTION admin_private.coverage_scheduler_generate_slice(date, uuid, integer, uuid, integer) IS
  'One generate slice for coverage auto-generation. Binds dedicated Support '
  'execution actor; passes that actor as p_actor_id when caller_uid is absent '
  '(service-role / clock host). Staff JWT path leaves p_actor_id NULL.';

COMMIT;
