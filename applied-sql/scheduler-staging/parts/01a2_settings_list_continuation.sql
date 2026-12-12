CREATE OR REPLACE FUNCTION public.get_coverage_scheduler_settings()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, admin_private
AS $$
DECLARE
  v_row public.service_coverage_scheduler_settings%ROWTYPE;
BEGIN
  PERFORM admin_private.coverage_scheduler_assert_operator();
  SELECT * INTO v_row FROM public.service_coverage_scheduler_settings WHERE id;
  RETURN jsonb_build_object(
    'enabled', v_row.enabled,
    'execution_actor_id', v_row.execution_actor_id,
    'batch_limit', v_row.batch_limit,
    'max_slices_per_wake', v_row.max_slices_per_wake,
    'schedule_local_time', v_row.schedule_local_time,
    'schedule_timezone', v_row.schedule_timezone,
    'updated_at', v_row.updated_at,
    'updated_by', v_row.updated_by
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.set_coverage_scheduler_enabled(
  p_enabled boolean,
  p_actor_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, admin_private
AS $$
DECLARE
  v_actor record;
BEGIN
  SELECT * INTO v_actor FROM admin_private.workflow_resolve_actor(p_actor_id);
  IF v_actor.role NOT IN ('admin', 'support') THEN
    RAISE EXCEPTION 'Not permitted to toggle coverage generation scheduler'
      USING ERRCODE = '42501', DETAIL = 'coverage_scheduler_authz_denied';
  END IF;

  UPDATE public.service_coverage_scheduler_settings
  SET enabled = p_enabled,
      updated_at = now(),
      updated_by = v_actor.uid
  WHERE id;

  RETURN public.get_coverage_scheduler_settings();
END;
$$;

CREATE OR REPLACE FUNCTION public.set_coverage_scheduler_execution_actor(
  p_execution_actor_id uuid,
  p_actor_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, admin_private
AS $$
DECLARE
  v_actor record;
  v_role text;
BEGIN
  SELECT * INTO v_actor FROM admin_private.workflow_resolve_actor(p_actor_id);
  IF v_actor.role NOT IN ('admin', 'support') THEN
    RAISE EXCEPTION 'Not permitted to configure coverage generation scheduler'
      USING ERRCODE = '42501', DETAIL = 'coverage_scheduler_authz_denied';
  END IF;

  SELECT role::text INTO v_role FROM public.profiles WHERE id = p_execution_actor_id;
  IF v_role IS DISTINCT FROM 'support' THEN
    RAISE EXCEPTION 'execution actor must be a support profile'
      USING ERRCODE = '22023', DETAIL = 'coverage_scheduler_actor_invalid';
  END IF;

  UPDATE public.service_coverage_scheduler_settings
  SET execution_actor_id = p_execution_actor_id,
      updated_at = now(),
      updated_by = v_actor.uid
  WHERE id;

  RETURN public.get_coverage_scheduler_settings();
END;
$$;

CREATE OR REPLACE FUNCTION public.list_coverage_generation_runs(
  p_limit integer DEFAULT 50
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, admin_private
AS $$
DECLARE
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
BEGIN
  PERFORM admin_private.coverage_scheduler_assert_operator();
  RETURN COALESCE((
    SELECT jsonb_agg(to_jsonb(r) ORDER BY r.started_at DESC)
    FROM (
      SELECT *
      FROM public.service_coverage_generation_runs
      ORDER BY started_at DESC
      LIMIT v_limit
    ) r
  ), '[]'::jsonb);
END;
$$;

-- Resolve continuation: discard if coverage missing / not active (paused/ended).
CREATE OR REPLACE FUNCTION admin_private.coverage_scheduler_resolve_continuation(
  p_trigger text,
  p_coverage_id uuid,
  p_next_sequence integer
) RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_status text;
BEGIN
  IF p_trigger = 'manual_full' THEN
    RETURN jsonb_build_object('coverage_id', NULL, 'next_sequence', NULL, 'discarded', false);
  END IF;

  IF p_coverage_id IS NULL OR p_next_sequence IS NULL THEN
    RETURN jsonb_build_object('coverage_id', NULL, 'next_sequence', NULL, 'discarded', false);
  END IF;

  SELECT status INTO v_status
  FROM public.service_machine_coverages
  WHERE id = p_coverage_id;

  IF v_status IS DISTINCT FROM 'active' THEN
    RETURN jsonb_build_object('coverage_id', NULL, 'next_sequence', NULL, 'discarded', true);
  END IF;

  RETURN jsonb_build_object(
    'coverage_id', p_coverage_id,
    'next_sequence', p_next_sequence,
    'discarded', false
  );
END;
$$;

CREATE OR REPLACE FUNCTION admin_private.coverage_scheduler_last_continuation()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_run public.service_coverage_generation_runs%ROWTYPE;
BEGIN
  SELECT * INTO v_run
  FROM public.service_coverage_generation_runs
  WHERE status IN ('incomplete', 'failed', 'running')
    AND continuation_coverage_id IS NOT NULL
  ORDER BY started_at DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('coverage_id', NULL, 'next_sequence', NULL);
  END IF;

  RETURN jsonb_build_object(
    'coverage_id', v_run.continuation_coverage_id,
    'next_sequence', v_run.continuation_next_sequence
  );
END;
$$;
