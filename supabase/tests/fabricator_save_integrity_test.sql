-- Save-integrity database integration test (predicates + revision trigger).
-- NOT run in this environment (no live Supabase). Run against a disposable schema:
--   psql "$SUPABASE_DB_URL" -f supabase/tests/fabricator_save_integrity_test.sql
--
-- Establishes the database-level guarantees the client relies on:
--   1. The expected-parent WHERE predicate rejects a re-parenting attempt (0 rows affected).
--   2. The expected-revision predicate rejects a stale write (0 rows affected).
--   3. A valid UPDATE bumps qc_revision via bump_fabricator_qc_revision.
--   4. A payload that omits project_id leaves the parent unchanged.

BEGIN;

-- Fixtures (owner-scoped). Assume `profiles` row '00000000-0000-0000-0000-000000000001' exists or is created by the suite.
DO $$
DECLARE
  v_owner UUID := '00000000-0000-0000-0000-000000000001';
  v_project UUID := gen_random_uuid();
  v_pos UUID := gen_random_uuid();
  v_other_project UUID := gen_random_uuid();
  v_rows INT;
  v_rev BIGINT;
BEGIN
  INSERT INTO public.fabricator_projects_v2 (id, owner_user_id, project_code, project_name, client_name, system_pack_id)
    VALUES (v_project, v_owner, 'SAVEINT-' || v_project, 'Save Integrity', 'Client', 'rock60'),
           (v_other_project, v_owner, 'SAVEINT-OTHER-' || v_other_project, 'Other', 'Client', 'rock60');

  INSERT INTO public.fabricator_positions_v2 (id, project_id, owner_user_id, pos_number, type, overall_width_mm, overall_height_mm, qc_revision)
    VALUES (v_pos, v_project, v_owner, '1', 'window', 1200, 1400, 3);

  -- 1. Expected-parent predicate: a re-parenting UPDATE matches zero rows and changes nothing.
  UPDATE public.fabricator_positions_v2
     SET overall_width_mm = 1300
   WHERE id = v_pos AND owner_user_id = v_owner AND project_id = v_other_project AND qc_revision = 3;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 0 THEN RAISE EXCEPTION 're-parenting predicate matched % rows (expected 0)', v_rows; END IF;

  -- 2. Expected-revision predicate: a stale write matches zero rows.
  UPDATE public.fabricator_positions_v2
     SET overall_width_mm = 1300
   WHERE id = v_pos AND owner_user_id = v_owner AND project_id = v_project AND qc_revision = 99;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 0 THEN RAISE EXCEPTION 'stale revision predicate matched % rows (expected 0)', v_rows; END IF;

  -- 3. Valid update (same parent + revision) bumps qc_revision.
  UPDATE public.fabricator_positions_v2
     SET overall_width_mm = 1300
   WHERE id = v_pos AND owner_user_id = v_owner AND project_id = v_project AND qc_revision = 3;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN RAISE EXCEPTION 'valid update affected % rows (expected 1)', v_rows; END IF;
  SELECT qc_revision INTO v_rev FROM public.fabricator_positions_v2 WHERE id = v_pos;
  IF v_rev <> 4 THEN RAISE EXCEPTION 'expected qc_revision 4, got %', v_rev; END IF;

  -- 3b. Two updates using the SAME expected revision: exactly one succeeds.
  --     The first already consumed qc_revision = 3 and bumped to 4; a second writer
  --     still holding revision 3 must match zero rows.
  UPDATE public.fabricator_positions_v2
     SET overall_width_mm = 1400
   WHERE id = v_pos AND owner_user_id = v_owner AND project_id = v_project AND qc_revision = 3;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 0 THEN RAISE EXCEPTION 'second same-revision update affected % rows (expected 0)', v_rows; END IF;

  -- 4. A payload without project_id cannot re-parent: assert parent still v_project.
  IF EXISTS (SELECT 1 FROM public.fabricator_positions_v2 WHERE id = v_pos AND project_id <> v_project) THEN
    RAISE EXCEPTION 'parent changed unexpectedly';
  END IF;

  RAISE NOTICE 'save-integrity db test PASSED';
END $$;

ROLLBACK;
