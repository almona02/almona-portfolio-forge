-- FP-029 W1-C — pgTAP proof for transition_execution_stage
-- (a) same idempotency_key → same receipt, no second consumption
-- (b) mid-function error rolls back stage + consumption
-- (c) cross-owner denied
-- (d) FOR UPDATE present (serializes concurrent transitions)
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

DO $reset_pgtap$
BEGIN
  IF to_regclass('pg_temp.__tcache__') IS NOT NULL THEN EXECUTE 'DROP TABLE pg_temp.__tcache__'; END IF;
  IF to_regclass('pg_temp.__tresults__') IS NOT NULL THEN EXECUTE 'DROP TABLE pg_temp.__tresults__'; END IF;
  IF to_regclass('pg_temp.__tcache___numb_seq') IS NOT NULL THEN EXECUTE 'DROP SEQUENCE pg_temp.__tcache___numb_seq'; END IF;
  IF to_regclass('pg_temp.__tresults___numb_seq') IS NOT NULL THEN EXECUTE 'DROP SEQUENCE pg_temp.__tresults___numb_seq'; END IF;
END;
$reset_pgtap$;

BEGIN;
SET LOCAL search_path TO public, extensions, pg_temp;

CREATE TEMP TABLE execution_transition_test_output (
  sequence_no INTEGER GENERATED ALWAYS AS IDENTITY,
  result TEXT NOT NULL
) ON COMMIT DROP;
INSERT INTO execution_transition_test_output(result) SELECT plan(9);

-- Fixture users + production project + stage
INSERT INTO auth.users(id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
VALUES
  ('11000000-0000-4000-8000-0000000000e1', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'exec-owner@example.test', '', now(), now()),
  ('11000000-0000-4000-8000-0000000000e2', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'exec-other@example.test', '', now(), now());

INSERT INTO public.production_projects(id, user_id, name, grouping_mode, status)
VALUES ('21000000-0000-4000-8000-0000000000e1', '11000000-0000-4000-8000-0000000000e1',
        'W1-C Exec Test', 'none', 'in_progress');

INSERT INTO public.execution_stages(
  id, production_project_id, stage_id, stage_name, description, status, estimated_duration_minutes
) VALUES (
  '31000000-0000-4000-8000-0000000000e1',
  '21000000-0000-4000-8000-0000000000e1',
  'material_prep', 'Material Prep', 'W1-C fixture', 'pending', 30
);

-- (d) FOR UPDATE serializes concurrent transitions — prove the lock is in the body
INSERT INTO execution_transition_test_output(result)
SELECT ok(
  (
    SELECT prosrc ILIKE '%FOR UPDATE%'
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'transition_execution_stage'
    LIMIT 1
  ),
  'transition_execution_stage locks the stage row FOR UPDATE'
);

-- (c) cross-owner denied
SELECT set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-0000000000e2', true);
INSERT INTO execution_transition_test_output(result)
SELECT throws_ok(
  $$SELECT public.transition_execution_stage(
      '31000000-0000-4000-8000-0000000000e1'::uuid,
      'in_progress',
      NULL,
      'cross-owner-key'
    )$$,
  'cross-owner execution access denied',
  'cross-owner transition is denied'
);

-- Owner starts the stage
SELECT set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-0000000000e1', true);
INSERT INTO execution_transition_test_output(result)
SELECT is(
  (SELECT public.transition_execution_stage(
      '31000000-0000-4000-8000-0000000000e1'::uuid,
      'in_progress',
      NULL,
      'start-1'
    ) ->> 'status'),
  'in_progress',
  'owner can transition pending → in_progress'
);

-- (a) complete with consumption, then replay same idempotency key
INSERT INTO execution_transition_test_output(result)
SELECT is(
  (SELECT public.transition_execution_stage(
      '31000000-0000-4000-8000-0000000000e1'::uuid,
      'completed',
      jsonb_build_object(
        'notes', 'done',
        'timeSpentMinutes', 12,
        'qualityScore', 95,
        'consumptionData', jsonb_build_array(
          jsonb_build_object(
            'bomItemId', 'bom-1',
            'itemCategory', 'profile',
            'itemCode', 'PS-6601-FRAME',
            'itemName', 'Frame',
            'plannedQuantity', 1,
            'actualQuantity', 1,
            'unit', 'bar'
          )
        )
      ),
      'complete-idem-1'
    ) ->> 'status'),
  'completed',
  'owner completes stage with consumption'
);

INSERT INTO execution_transition_test_output(result)
SELECT is(
  (SELECT public.transition_execution_stage(
      '31000000-0000-4000-8000-0000000000e1'::uuid,
      'completed',
      -- Identical payload required: mismatch raises (fail-closed).
      jsonb_build_object(
        'notes', 'done',
        'timeSpentMinutes', 12,
        'qualityScore', 95,
        'consumptionData', jsonb_build_array(
          jsonb_build_object(
            'bomItemId', 'bom-1',
            'itemCategory', 'profile',
            'itemCode', 'PS-6601-FRAME',
            'itemName', 'Frame',
            'plannedQuantity', 1,
            'actualQuantity', 1,
            'unit', 'bar'
          )
        )
      ),
      'complete-idem-1'
    ) ->> 'idempotency_key'),
  'complete-idem-1',
  'same idempotency_key returns the same receipt'
);

INSERT INTO execution_transition_test_output(result)
SELECT is(
  (SELECT count(*)::integer FROM public.inventory_consumption
   WHERE execution_stage_id = '31000000-0000-4000-8000-0000000000e1'),
  1,
  'idempotent replay does not insert a second consumption row'
);

-- (b) mid-function error rolls back stage update + consumption
-- Reset a fresh pending stage for the rollback case
INSERT INTO public.execution_stages(
  id, production_project_id, stage_id, stage_name, description, status, estimated_duration_minutes
) VALUES (
  '31000000-0000-4000-8000-0000000000e2',
  '21000000-0000-4000-8000-0000000000e1',
  'frame_assembly', 'Frame Assembly', 'W1-C rollback fixture', 'in_progress', 30
);

CREATE OR REPLACE FUNCTION pg_temp.force_consumption_failure()
RETURNS trigger
LANGUAGE plpgsql
AS $trig$
BEGIN
  IF NEW.item_code = 'FORCE_ROLLBACK' THEN
    RAISE EXCEPTION 'forced consumption failure for rollback proof';
  END IF;
  RETURN NEW;
END;
$trig$;

CREATE TRIGGER trg_w1c_force_consumption_fail
  BEFORE INSERT ON public.inventory_consumption
  FOR EACH ROW
  EXECUTE FUNCTION pg_temp.force_consumption_failure();

INSERT INTO execution_transition_test_output(result)
SELECT throws_ok(
  $$SELECT public.transition_execution_stage(
      '31000000-0000-4000-8000-0000000000e2'::uuid,
      'completed',
      jsonb_build_object(
        'notes', 'should roll back',
        'consumptionData', jsonb_build_array(
          jsonb_build_object(
            'bomItemId', 'bom-x',
            'itemCategory', 'profile',
            'itemCode', 'FORCE_ROLLBACK',
            'itemName', 'Boom',
            'plannedQuantity', 1,
            'actualQuantity', 1,
            'unit', 'bar'
          )
        )
      ),
      'rollback-key-1'
    )$$,
  'forced consumption failure for rollback proof',
  'consumption failure aborts the RPC'
);

INSERT INTO execution_transition_test_output(result)
SELECT is(
  (SELECT status FROM public.execution_stages
   WHERE id = '31000000-0000-4000-8000-0000000000e2'),
  'in_progress',
  'failed transition rolls back the stage status update'
);

INSERT INTO execution_transition_test_output(result)
SELECT is(
  (SELECT count(*)::integer FROM public.inventory_consumption
   WHERE execution_stage_id = '31000000-0000-4000-8000-0000000000e2'),
  0,
  'failed transition leaves no consumption rows'
);

INSERT INTO execution_transition_test_output(result) SELECT * FROM finish();
SELECT result FROM execution_transition_test_output ORDER BY sequence_no;
ROLLBACK;
