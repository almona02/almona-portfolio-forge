-- Automatic coverage occurrence generation runner (local implementation).
-- Proposal amended tip: c1cb0b62180f7b5cc0ff0c5989d94411907d0098 (stamp 64bcf94b)
-- Reuses public.generate_machine_coverage_occurrences (F-COV-CAP-1).
-- enabled=false by default. Does NOT create/activate pg_cron. No staging/production apply.


-- ---------------------------------------------------------------------------
-- 1) Settings (singleton) + run ledger
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.service_coverage_scheduler_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  enabled boolean NOT NULL DEFAULT false,
  execution_actor_id uuid REFERENCES public.profiles(id),
  batch_limit integer NOT NULL DEFAULT 50 CHECK (batch_limit > 0),
  max_slices_per_wake integer NOT NULL DEFAULT 20 CHECK (max_slices_per_wake > 0),
  schedule_local_time time NOT NULL DEFAULT time '00:30',
  schedule_timezone text NOT NULL DEFAULT 'Africa/Cairo',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES public.profiles(id)
);

INSERT INTO public.service_coverage_scheduler_settings (id, enabled)
VALUES (true, false)
ON CONFLICT (id) DO NOTHING;

COMMENT ON TABLE public.service_coverage_scheduler_settings IS
  'Coverage auto-generation controls. enabled defaults false; cron activation is out of band.';

CREATE TABLE IF NOT EXISTS public.service_coverage_generation_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  as_of date NOT NULL,
  trigger text NOT NULL CHECK (trigger IN ('scheduled', 'manual_resume', 'manual_full')),
  status text NOT NULL CHECK (status IN (
    'running', 'complete', 'incomplete', 'failed',
    'disabled_skipped', 'overlap_skipped'
  )),
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  actor_id uuid REFERENCES public.profiles(id),
  created integer NOT NULL DEFAULT 0,
  skipped integer NOT NULL DEFAULT 0,
  failed integer NOT NULL DEFAULT 0,
  processed integer NOT NULL DEFAULT 0,
  slice_count integer NOT NULL DEFAULT 0,
  continuation_coverage_id uuid,
  continuation_next_sequence integer,
  error_summary text,
  recovery_reason text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS service_coverage_generation_runs_started_idx
  ON public.service_coverage_generation_runs (started_at DESC);
CREATE INDEX IF NOT EXISTS service_coverage_generation_runs_status_idx
  ON public.service_coverage_generation_runs (status, started_at DESC);

ALTER TABLE public.service_coverage_scheduler_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_coverage_generation_runs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS coverage_scheduler_settings_select ON public.service_coverage_scheduler_settings;
CREATE POLICY coverage_scheduler_settings_select ON public.service_coverage_scheduler_settings
FOR SELECT TO authenticated
USING (admin_private.caller_role() IN ('admin', 'support'));

DROP POLICY IF EXISTS coverage_scheduler_settings_no_client_write ON public.service_coverage_scheduler_settings;
CREATE POLICY coverage_scheduler_settings_no_client_write ON public.service_coverage_scheduler_settings
FOR ALL TO authenticated USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS coverage_generation_runs_select ON public.service_coverage_generation_runs;
CREATE POLICY coverage_generation_runs_select ON public.service_coverage_generation_runs
FOR SELECT TO authenticated
USING (admin_private.caller_role() IN ('admin', 'support'));

DROP POLICY IF EXISTS coverage_generation_runs_no_client_write ON public.service_coverage_generation_runs;
CREATE POLICY coverage_generation_runs_no_client_write ON public.service_coverage_generation_runs
FOR ALL TO authenticated USING (false) WITH CHECK (false);

REVOKE ALL ON TABLE public.service_coverage_scheduler_settings FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.service_coverage_generation_runs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.service_coverage_scheduler_settings TO authenticated;
GRANT SELECT ON TABLE public.service_coverage_generation_runs TO authenticated;

-- Fixed session advisory lock key (scheduled + manual recovery share it).
CREATE OR REPLACE FUNCTION admin_private.coverage_scheduler_lock_keys()
RETURNS TABLE(k1 integer, k2 integer)
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog
AS $$
  SELECT 872014031, 20261121;
$$;

CREATE OR REPLACE FUNCTION admin_private.coverage_scheduler_assert_operator()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, admin_private
AS $$
DECLARE
  v_role text := admin_private.caller_role();
BEGIN
  IF admin_private.is_service_role_request() THEN
    RETURN;
  END IF;
  IF v_role IS NULL OR v_role NOT IN ('admin', 'support') THEN
    RAISE EXCEPTION 'Not permitted to operate coverage generation scheduler'
      USING ERRCODE = '42501', DETAIL = 'coverage_scheduler_authz_denied';
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2) Settings / list RPCs
-- ---------------------------------------------------------------------------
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
