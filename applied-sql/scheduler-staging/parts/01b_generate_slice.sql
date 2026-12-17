-- Generate as the dedicated Support actor. Bind app.b1_uid to that actor so nested
-- governed RPCs (ticket/job/pin) that resolve auth.uid() keep working — do not clear uid.
CREATE OR REPLACE FUNCTION admin_private.coverage_scheduler_generate_slice(
  p_as_of date,
  p_exec_actor uuid,
  p_batch_limit integer,
  p_continue_coverage_id uuid,
  p_continue_sequence integer
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, admin_private
AS $$
DECLARE
  v_prev_uid text := current_setting('app.b1_uid', true);
  v_role text;
  v_out jsonb;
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

  -- p_actor_id NULL → resolve from bound uid (dedicated Support); avoids impersonation deny
  -- and keeps nested create_service_job / pin paths authenticated.
  v_out := public.generate_machine_coverage_occurrences(
    p_as_of,
    NULL,
    NULL,
    p_batch_limit,
    p_continue_coverage_id,
    p_continue_sequence
  );

  PERFORM set_config('app.b1_uid', COALESCE(v_prev_uid, ''), true);
  RETURN v_out;
END;
$$;
