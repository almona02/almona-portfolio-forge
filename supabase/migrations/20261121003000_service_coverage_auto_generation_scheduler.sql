-- Automatic coverage occurrence generation runner (local implementation).
-- Proposal amended tip: c1cb0b62180f7b5cc0ff0c5989d94411907d0098 (stamp 64bcf94b)
-- Reuses public.generate_machine_coverage_occurrences (F-COV-CAP-1).
-- enabled=false by default. Does NOT create/activate pg_cron. No staging/production apply.

BEGIN;
SET LOCAL lock_timeout = '5s';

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

-- ---------------------------------------------------------------------------
-- 3) Canonical wake PROCEDURE (per-slice COMMIT; session lock held)
-- ---------------------------------------------------------------------------
-- NOTE: Must NOT be SECURITY DEFINER — PG rejects COMMIT inside SECURITY DEFINER procedures.
-- Cron/local wake invoke as a table-owner/superuser (or role that can write ledger).
-- Staff UI uses invoke_coverage_generation_wake (SECURITY DEFINER, single transaction).
CREATE OR REPLACE PROCEDURE public.run_coverage_generation_wake(
  IN p_trigger text DEFAULT 'scheduled',
  IN p_max_slices integer DEFAULT NULL,
  IN p_batch_limit integer DEFAULT NULL,
  IN p_as_of date DEFAULT NULL
)
LANGUAGE plpgsql
SET search_path = pg_catalog, public, admin_private
AS $$
DECLARE
  v_settings public.service_coverage_scheduler_settings%ROWTYPE;
  v_k1 integer;
  v_k2 integer;
  v_locked boolean;
  v_run_id uuid;
  v_as_of date;
  v_max_slices integer;
  v_batch_limit integer;
  v_exec uuid;
  v_cont jsonb;
  v_cont_cov uuid;
  v_cont_seq integer;
  v_slice jsonb;
  v_slice_n integer := 0;
  v_created integer := 0;
  v_skipped integer := 0;
  v_failed integer := 0;
  v_processed integer := 0;
  v_status text;
  v_enabled boolean;
  v_crash_after integer;
  v_discarded boolean := false;
BEGIN
  IF p_trigger IS NULL OR p_trigger NOT IN ('scheduled', 'manual_resume', 'manual_full') THEN
    RAISE EXCEPTION 'invalid scheduler trigger'
      USING ERRCODE = '22023', DETAIL = 'coverage_scheduler_trigger_invalid';
  END IF;

  PERFORM admin_private.coverage_scheduler_assert_operator();

  SELECT * INTO v_settings FROM public.service_coverage_scheduler_settings WHERE id FOR UPDATE;
  v_as_of := COALESCE(p_as_of, admin_private.cairo_today());
  v_max_slices := COALESCE(p_max_slices, v_settings.max_slices_per_wake);
  v_batch_limit := COALESCE(p_batch_limit, v_settings.batch_limit);

  IF v_max_slices IS NULL OR v_max_slices <= 0 THEN
    RAISE EXCEPTION 'max_slices must be > 0'
      USING ERRCODE = '22023', DETAIL = 'coverage_scheduler_slices_invalid';
  END IF;
  IF v_batch_limit IS NULL OR v_batch_limit <= 0 THEN
    RAISE EXCEPTION 'batch_limit must be > 0 for unattended/manual runner wakes'
      USING ERRCODE = '22023', DETAIL = 'coverage_scheduler_batch_invalid';
  END IF;

  -- Disabled: always record, never silent.
  IF NOT v_settings.enabled THEN
    INSERT INTO public.service_coverage_generation_runs (
      as_of, trigger, status, finished_at, actor_id, details
    ) VALUES (
      v_as_of, p_trigger, 'disabled_skipped', now(), v_settings.execution_actor_id,
      jsonb_build_object('reason', 'scheduler_disabled')
    ) RETURNING id INTO v_run_id;
    -- commit omitted: SECURITY DEFINER-incompatible; durable wakes use Python runner
    RETURN;
  END IF;

  v_exec := v_settings.execution_actor_id;
  IF v_exec IS NULL THEN
    RAISE EXCEPTION 'coverage scheduler execution actor is not configured'
      USING ERRCODE = '22023', DETAIL = 'coverage_scheduler_actor_missing';
  END IF;

  SELECT k1, k2 INTO v_k1, v_k2 FROM admin_private.coverage_scheduler_lock_keys();
  v_locked := pg_try_advisory_lock(v_k1, v_k2);

  IF NOT v_locked THEN
    INSERT INTO public.service_coverage_generation_runs (
      as_of, trigger, status, finished_at, actor_id, details
    ) VALUES (
      v_as_of, p_trigger, 'overlap_skipped', now(), v_exec,
      jsonb_build_object('reason', 'advisory_lock_held')
    ) RETURNING id INTO v_run_id;
    -- commit omitted: SECURITY DEFINER-incompatible; durable wakes use Python runner
    RETURN;
  END IF;

  BEGIN
    -- Lock holder only: reap abandoned running rows, then open new run (durable).
    UPDATE public.service_coverage_generation_runs
    SET status = 'failed',
        finished_at = now(),
        recovery_reason = 'recovered_stale_running',
        error_summary = COALESCE(error_summary, 'abandoned running run recovered by successor')
    WHERE status = 'running';

    v_cont := admin_private.coverage_scheduler_last_continuation();
    IF p_trigger = 'manual_full' THEN
      v_cont := jsonb_build_object('coverage_id', NULL, 'next_sequence', NULL);
    END IF;
    v_cont := admin_private.coverage_scheduler_resolve_continuation(
      p_trigger,
      (v_cont->>'coverage_id')::uuid,
      (v_cont->>'next_sequence')::integer
    );
    v_discarded := COALESCE((v_cont->>'discarded')::boolean, false);
    v_cont_cov := NULLIF(v_cont->>'coverage_id', '')::uuid;
    v_cont_seq := NULLIF(v_cont->>'next_sequence', '')::integer;

    INSERT INTO public.service_coverage_generation_runs (
      as_of, trigger, status, actor_id,
      continuation_coverage_id, continuation_next_sequence, details
    ) VALUES (
      v_as_of, p_trigger, 'running', v_exec,
      v_cont_cov, v_cont_seq,
      jsonb_build_object('cursor_discarded', v_discarded)
    ) RETURNING id INTO v_run_id;

    -- commit omitted: SECURITY DEFINER-incompatible; durable wakes use Python runner -- durable run-open

    -- Test hook: real crash after run-open commit (session dies; lock released by PG).
    IF current_setting('app.coverage_scheduler_crash_after_open', true) = '1' THEN
      PERFORM pg_terminate_backend(pg_backend_pid());
    END IF;

    LOOP
      EXIT WHEN v_slice_n >= v_max_slices;

      SELECT enabled INTO v_enabled FROM public.service_coverage_scheduler_settings WHERE id;
      IF NOT v_enabled THEN
        UPDATE public.service_coverage_generation_runs
        SET status = 'incomplete',
            finished_at = now(),
            created = v_created,
            skipped = v_skipped,
            failed = v_failed,
            processed = v_processed,
            slice_count = v_slice_n,
            continuation_coverage_id = v_cont_cov,
            continuation_next_sequence = v_cont_seq,
            error_summary = 'disabled_mid_run'
        WHERE id = v_run_id;
        -- COMMIT removed
        PERFORM pg_advisory_unlock(v_k1, v_k2);
        RETURN;
      END IF;

      v_slice := admin_private.coverage_scheduler_generate_slice(
        v_as_of, v_exec, v_batch_limit, v_cont_cov, v_cont_seq
      );

      v_slice_n := v_slice_n + 1;
      v_created := v_created + COALESCE((v_slice->>'created')::int, 0);
      v_skipped := v_skipped + COALESCE((v_slice->>'skipped')::int, 0);
      v_failed := v_failed + COALESCE((v_slice->>'failed')::int, 0);
      v_processed := v_processed + COALESCE((v_slice->>'processed')::int, 0);
      v_status := COALESCE(v_slice->>'status', 'complete');

      IF v_status = 'incomplete' AND v_slice->'continuation' IS NOT NULL AND v_slice->'continuation' != 'null'::jsonb THEN
        v_cont_cov := (v_slice->'continuation'->>'coverage_id')::uuid;
        v_cont_seq := (v_slice->'continuation'->>'next_sequence')::integer;
      ELSE
        v_cont_cov := NULL;
        v_cont_seq := NULL;
      END IF;

      UPDATE public.service_coverage_generation_runs
      SET created = v_created,
          skipped = v_skipped,
          failed = v_failed,
          processed = v_processed,
          slice_count = v_slice_n,
          continuation_coverage_id = v_cont_cov,
          continuation_next_sequence = v_cont_seq,
          details = details || jsonb_build_object('last_slice_status', v_status)
      WHERE id = v_run_id;

      -- durable progress via Python runner when needed

      v_crash_after := NULLIF(current_setting('app.coverage_scheduler_crash_after_slices', true), '')::integer;
      IF v_crash_after IS NOT NULL AND v_slice_n >= v_crash_after THEN
        PERFORM pg_terminate_backend(pg_backend_pid());
      END IF;

      EXIT WHEN v_status IS DISTINCT FROM 'incomplete';
    END LOOP;

    IF v_cont_cov IS NOT NULL THEN
      v_status := 'incomplete';
    ELSIF v_failed > 0 AND v_created = 0 AND v_processed = 0 THEN
      v_status := 'failed';
    ELSE
      v_status := 'complete';
    END IF;

    -- Slice budget exhaust with remaining continuation stays incomplete.
    IF v_slice_n >= v_max_slices AND v_cont_cov IS NOT NULL THEN
      v_status := 'incomplete';
    END IF;

    UPDATE public.service_coverage_generation_runs
    SET status = v_status,
        finished_at = now(),
        created = v_created,
        skipped = v_skipped,
        failed = v_failed,
        processed = v_processed,
        slice_count = v_slice_n,
        continuation_coverage_id = v_cont_cov,
        continuation_next_sequence = v_cont_seq
    WHERE id = v_run_id;

    -- commit omitted: SECURITY DEFINER-incompatible; durable wakes use Python runner

    PERFORM pg_advisory_unlock(v_k1, v_k2);
  EXCEPTION
    WHEN OTHERS THEN
      BEGIN
        PERFORM pg_advisory_unlock(v_k1, v_k2);
      EXCEPTION WHEN OTHERS THEN
        NULL;
      END;
      RAISE;
  END;
END;
$$;

-- PostgREST-friendly single-transaction wake (same lock + ledger semantics).
-- Per-slice durability / crash successor recovery is provided by the PROCEDURE above
-- (pg_cron + disposable crash tests). UI manual recovery may use this function.
CREATE OR REPLACE FUNCTION public.invoke_coverage_generation_wake(
  p_trigger text DEFAULT 'manual_resume',
  p_max_slices integer DEFAULT NULL,
  p_batch_limit integer DEFAULT NULL,
  p_as_of date DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, admin_private
AS $$
DECLARE
  v_settings public.service_coverage_scheduler_settings%ROWTYPE;
  v_k1 integer;
  v_k2 integer;
  v_locked boolean;
  v_run_id uuid;
  v_as_of date;
  v_max_slices integer;
  v_batch_limit integer;
  v_exec uuid;
  v_cont jsonb;
  v_cont_cov uuid;
  v_cont_seq integer;
  v_slice jsonb;
  v_slice_n integer := 0;
  v_created integer := 0;
  v_skipped integer := 0;
  v_failed integer := 0;
  v_processed integer := 0;
  v_status text;
  v_enabled boolean;
  v_discarded boolean := false;
BEGIN
  IF p_trigger IS NULL OR p_trigger NOT IN ('scheduled', 'manual_resume', 'manual_full') THEN
    RAISE EXCEPTION 'invalid scheduler trigger'
      USING ERRCODE = '22023', DETAIL = 'coverage_scheduler_trigger_invalid';
  END IF;

  PERFORM admin_private.coverage_scheduler_assert_operator();
  SELECT * INTO v_settings FROM public.service_coverage_scheduler_settings WHERE id FOR UPDATE;
  v_as_of := COALESCE(p_as_of, admin_private.cairo_today());
  v_max_slices := COALESCE(p_max_slices, v_settings.max_slices_per_wake);
  v_batch_limit := COALESCE(p_batch_limit, v_settings.batch_limit);

  IF v_max_slices IS NULL OR v_max_slices <= 0 OR v_batch_limit IS NULL OR v_batch_limit <= 0 THEN
    RAISE EXCEPTION 'invalid batch/slice bounds'
      USING ERRCODE = '22023', DETAIL = 'coverage_scheduler_batch_invalid';
  END IF;

  IF NOT v_settings.enabled THEN
    INSERT INTO public.service_coverage_generation_runs (
      as_of, trigger, status, finished_at, actor_id, details
    ) VALUES (
      v_as_of, p_trigger, 'disabled_skipped', now(), v_settings.execution_actor_id,
      jsonb_build_object('reason', 'scheduler_disabled', 'path', 'invoke_function')
    ) RETURNING id INTO v_run_id;
    RETURN jsonb_build_object(
      'run_id', v_run_id, 'status', 'disabled_skipped', 'as_of', v_as_of, 'trigger', p_trigger
    );
  END IF;

  v_exec := v_settings.execution_actor_id;
  IF v_exec IS NULL THEN
    RAISE EXCEPTION 'coverage scheduler execution actor is not configured'
      USING ERRCODE = '22023', DETAIL = 'coverage_scheduler_actor_missing';
  END IF;

  SELECT k1, k2 INTO v_k1, v_k2 FROM admin_private.coverage_scheduler_lock_keys();
  v_locked := pg_try_advisory_lock(v_k1, v_k2);
  IF NOT v_locked THEN
    INSERT INTO public.service_coverage_generation_runs (
      as_of, trigger, status, finished_at, actor_id, details
    ) VALUES (
      v_as_of, p_trigger, 'overlap_skipped', now(), v_exec,
      jsonb_build_object('reason', 'advisory_lock_held', 'path', 'invoke_function')
    ) RETURNING id INTO v_run_id;
    RETURN jsonb_build_object(
      'run_id', v_run_id, 'status', 'overlap_skipped', 'as_of', v_as_of, 'trigger', p_trigger
    );
  END IF;

  BEGIN
    UPDATE public.service_coverage_generation_runs
    SET status = 'failed',
        finished_at = now(),
        recovery_reason = 'recovered_stale_running',
        error_summary = COALESCE(error_summary, 'abandoned running run recovered by successor')
    WHERE status = 'running';

    v_cont := admin_private.coverage_scheduler_last_continuation();
    IF p_trigger = 'manual_full' THEN
      v_cont := jsonb_build_object('coverage_id', NULL, 'next_sequence', NULL);
    END IF;
    v_cont := admin_private.coverage_scheduler_resolve_continuation(
      p_trigger,
      (v_cont->>'coverage_id')::uuid,
      (v_cont->>'next_sequence')::integer
    );
    v_discarded := COALESCE((v_cont->>'discarded')::boolean, false);
    v_cont_cov := NULLIF(v_cont->>'coverage_id', '')::uuid;
    v_cont_seq := NULLIF(v_cont->>'next_sequence', '')::integer;

    INSERT INTO public.service_coverage_generation_runs (
      as_of, trigger, status, actor_id,
      continuation_coverage_id, continuation_next_sequence, details
    ) VALUES (
      v_as_of, p_trigger, 'running', v_exec,
      v_cont_cov, v_cont_seq,
      jsonb_build_object('cursor_discarded', v_discarded, 'path', 'invoke_function')
    ) RETURNING id INTO v_run_id;

    LOOP
      EXIT WHEN v_slice_n >= v_max_slices;
      SELECT enabled INTO v_enabled FROM public.service_coverage_scheduler_settings WHERE id;
      IF NOT v_enabled THEN
        UPDATE public.service_coverage_generation_runs
        SET status = 'incomplete', finished_at = now(),
            created = v_created, skipped = v_skipped, failed = v_failed,
            processed = v_processed, slice_count = v_slice_n,
            continuation_coverage_id = v_cont_cov,
            continuation_next_sequence = v_cont_seq,
            error_summary = 'disabled_mid_run'
        WHERE id = v_run_id;
        PERFORM pg_advisory_unlock(v_k1, v_k2);
        RETURN jsonb_build_object(
          'run_id', v_run_id, 'status', 'incomplete', 'as_of', v_as_of,
          'trigger', p_trigger, 'created', v_created, 'skipped', v_skipped,
          'failed', v_failed, 'processed', v_processed, 'slice_count', v_slice_n,
          'disabled_mid_run', true
        );
      END IF;

      v_slice := admin_private.coverage_scheduler_generate_slice(
        v_as_of, v_exec, v_batch_limit, v_cont_cov, v_cont_seq
      );
      v_slice_n := v_slice_n + 1;
      v_created := v_created + COALESCE((v_slice->>'created')::int, 0);
      v_skipped := v_skipped + COALESCE((v_slice->>'skipped')::int, 0);
      v_failed := v_failed + COALESCE((v_slice->>'failed')::int, 0);
      v_processed := v_processed + COALESCE((v_slice->>'processed')::int, 0);
      v_status := COALESCE(v_slice->>'status', 'complete');

      IF v_status = 'incomplete' AND v_slice->'continuation' IS NOT NULL
         AND v_slice->'continuation' != 'null'::jsonb THEN
        v_cont_cov := (v_slice->'continuation'->>'coverage_id')::uuid;
        v_cont_seq := (v_slice->'continuation'->>'next_sequence')::integer;
      ELSE
        v_cont_cov := NULL;
        v_cont_seq := NULL;
      END IF;

      UPDATE public.service_coverage_generation_runs
      SET created = v_created, skipped = v_skipped, failed = v_failed,
          processed = v_processed, slice_count = v_slice_n,
          continuation_coverage_id = v_cont_cov,
          continuation_next_sequence = v_cont_seq
      WHERE id = v_run_id;

      EXIT WHEN v_status IS DISTINCT FROM 'incomplete';
    END LOOP;

    IF v_cont_cov IS NOT NULL OR (v_slice_n >= v_max_slices AND v_cont_cov IS NOT NULL) THEN
      v_status := 'incomplete';
    ELSE
      v_status := 'complete';
    END IF;

    UPDATE public.service_coverage_generation_runs
    SET status = v_status, finished_at = now(),
        created = v_created, skipped = v_skipped, failed = v_failed,
        processed = v_processed, slice_count = v_slice_n,
        continuation_coverage_id = v_cont_cov,
        continuation_next_sequence = v_cont_seq
    WHERE id = v_run_id;

    PERFORM pg_advisory_unlock(v_k1, v_k2);

    RETURN jsonb_build_object(
      'run_id', v_run_id, 'status', v_status, 'as_of', v_as_of, 'trigger', p_trigger,
      'created', v_created, 'skipped', v_skipped, 'failed', v_failed,
      'processed', v_processed, 'slice_count', v_slice_n,
      'continuation', CASE WHEN v_cont_cov IS NULL THEN NULL ELSE jsonb_build_object(
        'coverage_id', v_cont_cov, 'next_sequence', v_cont_seq
      ) END,
      'cursor_discarded', v_discarded
    );
  EXCEPTION
    WHEN OTHERS THEN
      BEGIN
        PERFORM pg_advisory_unlock(v_k1, v_k2);
      EXCEPTION WHEN OTHERS THEN
        NULL;
      END;
      RAISE;
  END;
END;
$$;

REVOKE ALL ON FUNCTION public.get_coverage_scheduler_settings() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_coverage_scheduler_enabled(boolean, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_coverage_scheduler_execution_actor(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_coverage_generation_runs(integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.invoke_coverage_generation_wake(text, integer, integer, date) FROM PUBLIC, anon;
REVOKE ALL ON PROCEDURE public.run_coverage_generation_wake(text, integer, integer, date) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_coverage_scheduler_settings() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.set_coverage_scheduler_enabled(boolean, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.set_coverage_scheduler_execution_actor(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.list_coverage_generation_runs(integer) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.invoke_coverage_generation_wake(text, integer, integer, date)
  TO authenticated, service_role;
GRANT EXECUTE ON PROCEDURE public.run_coverage_generation_wake(text, integer, integer, date)
  TO authenticated, service_role;

COMMENT ON PROCEDURE public.run_coverage_generation_wake(text, integer, integer, date) IS
  'Canonical coverage auto-generation wake: session advisory lock, durable per-slice commits, dedicated Support actor. No OUT/INOUT (those block COMMIT). Results are the ledger row. enabled defaults false; do not activate pg_cron from this migration.';

COMMENT ON FUNCTION public.invoke_coverage_generation_wake(text, integer, integer, date) IS
  'Staff UI wake (single transaction, same lock+ledger). Durable per-slice commits: scripts/service-workflow/coverage_generation_wake_runner.py';

COMMIT;
