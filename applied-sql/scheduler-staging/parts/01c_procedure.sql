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
