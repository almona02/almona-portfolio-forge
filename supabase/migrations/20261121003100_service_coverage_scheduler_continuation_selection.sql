-- Correction: continuation selection for coverage auto-generation (on 211e66f4).
-- A wake may resume a cursor only when the latest *relevant* ledger run still
-- represents an unfinished chain. After that chain completes, later wakes are
-- cursor-free; older incomplete rows must not reactivate consumed cursors.
--
-- Non-progress outcomes:
--   overlap_skipped  — look past (loser never held the chain; do not lose progress)
--   disabled_skipped — look past (no work; do not revive a finished chain, and do
--                      not drop an unfinished one that remains the latest relevant)
--
-- Durable per-slice commits: scripts/service-workflow/coverage_generation_wake_runner.py
-- This migration does not enable the scheduler or install cron.

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION admin_private.coverage_scheduler_last_continuation()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_run public.service_coverage_generation_runs%ROWTYPE;
BEGIN
  -- Latest relevant run only. Skip overlap_skipped / disabled_skipped so they
  -- neither erase an unfinished chain nor look like a terminal complete.
  SELECT *
  INTO v_run
  FROM public.service_coverage_generation_runs
  WHERE status NOT IN ('overlap_skipped', 'disabled_skipped')
  ORDER BY started_at DESC, id DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('coverage_id', NULL, 'next_sequence', NULL);
  END IF;

  -- Unfinished chain: resume its committed continuation.
  IF v_run.status IN ('incomplete', 'failed', 'running')
     AND v_run.continuation_coverage_id IS NOT NULL
     AND v_run.continuation_next_sequence IS NOT NULL THEN
    RETURN jsonb_build_object(
      'coverage_id', v_run.continuation_coverage_id,
      'next_sequence', v_run.continuation_next_sequence
    );
  END IF;

  -- complete (or unfinished without a cursor) → cursor-free. Never scan older
  -- incomplete rows for a consumed cursor.
  RETURN jsonb_build_object('coverage_id', NULL, 'next_sequence', NULL);
END;
$$;

COMMENT ON FUNCTION admin_private.coverage_scheduler_last_continuation() IS
  'Select continuation from the latest relevant ledger run (skip overlap_skipped/disabled_skipped). '
  'Resume only when that run is unfinished with a committed cursor; after complete, cursor-free.';

-- Correct durability comments: SQL PROCEDURE / invoke do not provide Python per-slice durability.
COMMENT ON PROCEDURE public.run_coverage_generation_wake(text, integer, integer, date) IS
  'Same lock+ledger wake semantics in one PostgreSQL session. Does NOT provide per-slice '
  'COMMIT durability (COMMIT is not used here). Supported durable runner: '
  'scripts/service-workflow/coverage_generation_wake_runner.py. enabled defaults false; '
  'do not activate pg_cron from this migration.';

COMMENT ON FUNCTION public.invoke_coverage_generation_wake(text, integer, integer, date) IS
  'Staff UI / PostgREST wake (single transaction, same lock+ledger + continuation rule). '
  'Not per-slice durable. Supported durable runner: '
  'scripts/service-workflow/coverage_generation_wake_runner.py';

COMMIT;
