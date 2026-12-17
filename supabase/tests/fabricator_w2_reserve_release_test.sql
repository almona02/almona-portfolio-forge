-- FP-029 W2 rework — pgTAP for:
--   reserve_fabricator_material
--   release_fabricator_position
--   supersede_fabricator_position_release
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

CREATE TEMP TABLE w2_rpc_test_output (
  sequence_no INTEGER GENERATED ALWAYS AS IDENTITY,
  result TEXT NOT NULL
) ON COMMIT DROP;
INSERT INTO w2_rpc_test_output(result) SELECT plan(13);

-- Fixtures
INSERT INTO auth.users(id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
VALUES
  ('12000000-0000-4000-8000-0000000000a1', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'w2-owner@example.test', '', now(), now()),
  ('12000000-0000-4000-8000-0000000000a2', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'w2-other@example.test', '', now(), now());

INSERT INTO public.fabricator_profile_stock_availability(profile_id, metres_available, updated_by)
VALUES ('PS-W2-FRAME', 100, '12000000-0000-4000-8000-0000000000a1');

-- ---------------------------------------------------------------------------
-- reserve_fabricator_material
-- ---------------------------------------------------------------------------

INSERT INTO w2_rpc_test_output(result)
SELECT ok(
  (
    SELECT prosrc ILIKE '%pg_advisory_xact_lock%'
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'reserve_fabricator_material'
    LIMIT 1
  ),
  'reserve_fabricator_material serializes via pg_advisory_xact_lock'
);

SELECT set_config('request.jwt.claim.sub', '12000000-0000-4000-8000-0000000000a1', true);

INSERT INTO w2_rpc_test_output(result)
SELECT is(
  (SELECT public.reserve_fabricator_material('PS-W2-FRAME', 60, 'reserve-key-1', 'job-a') IS NOT NULL),
  true,
  'owner can reserve within server-side availability'
);

INSERT INTO w2_rpc_test_output(result)
SELECT is(
  (SELECT public.reserve_fabricator_material('PS-W2-FRAME', 60, 'reserve-key-1', 'job-a')),
  (SELECT id FROM public.fabricator_material_reservations
   WHERE owner_user_id = '12000000-0000-4000-8000-0000000000a1'
     AND idempotency_key = 'reserve-key-1'),
  'same idempotency_key returns the same reservation id'
);

INSERT INTO w2_rpc_test_output(result)
SELECT is(
  (SELECT count(*)::integer FROM public.fabricator_material_reservations
   WHERE profile_id = 'PS-W2-FRAME' AND idempotency_key = 'reserve-key-1'),
  1,
  'idempotent reserve does not insert a second row'
);

-- Second user over-reserve (60 already reserved of 100; request 50 → reject)
SELECT set_config('request.jwt.claim.sub', '12000000-0000-4000-8000-0000000000a2', true);
INSERT INTO w2_rpc_test_output(result)
SELECT throws_ilike(
  $$SELECT public.reserve_fabricator_material('PS-W2-FRAME', 50, 'reserve-key-other', 'job-b')$$,
  '%material over-reserve rejected%PS-W2-FRAME%',
  'over-reserve across users is rejected'
);

-- ---------------------------------------------------------------------------
-- release_fabricator_position + supersede
-- Hardener gate is out of scope for this W2 immutability proof — drop trigger
-- inside the rolled-back transaction so INSERT reaches the release row.
-- ---------------------------------------------------------------------------

SELECT set_config('request.jwt.claim.sub', '12000000-0000-4000-8000-0000000000a1', true);

DROP TRIGGER IF EXISTS trg_assert_hardener_on_position_release ON public.fabricator_position_releases;

CREATE TEMP TABLE w2_release_ids (id UUID) ON COMMIT DROP;

INSERT INTO w2_release_ids(id)
SELECT public.release_fabricator_position(
  '22000000-0000-4000-8000-0000000000a1'::uuid,
  '32000000-0000-4000-8000-0000000000a1'::uuid,
  'v2',
  1,
  'bom-fp-1',
  'stock-fp-1',
  'opt-fp-1',
  'bomhash0123456789abcdef',
  'ledgerhash0123456789abc',
  'catalogue@1',
  'rules@1',
  '{"settings":"approved"}'::jsonb,
  1,
  now(),
  'pricehash0123456789abcd',
  'controller/1',
  'post/1',
  '{"ok":true}'::jsonb,
  '{"productQr":"ALMONA_x_R1"}'::jsonb,
  'release:32000000-0000-4000-8000-0000000000a1:v2:1'
);

INSERT INTO w2_rpc_test_output(result)
SELECT ok(
  (SELECT id FROM w2_release_ids LIMIT 1) IS NOT NULL,
  'release_fabricator_position creates an active release'
);

-- Idempotent re-release
INSERT INTO w2_rpc_test_output(result)
SELECT is(
  public.release_fabricator_position(
    '22000000-0000-4000-8000-0000000000a1'::uuid,
    '32000000-0000-4000-8000-0000000000a1'::uuid,
    'v2',
    1,
    'bom-fp-1',
    'stock-fp-1',
    'opt-fp-1',
    'bomhash0123456789abcdef',
    'ledgerhash0123456789abc',
    'catalogue@1',
    'rules@1',
    '{"settings":"approved"}'::jsonb,
    1,
    now(),
    'pricehash0123456789abcd',
    'controller/1',
    'post/1',
    '{"ok":true}'::jsonb,
    '{"productQr":"ALMONA_x_R1"}'::jsonb,
    'release:32000000-0000-4000-8000-0000000000a1:v2:1'
  ),
  (SELECT id FROM w2_release_ids LIMIT 1),
  're-release with same (position, source, revision) is idempotent'
);

INSERT INTO w2_rpc_test_output(result)
SELECT is(
  (SELECT count(*)::integer FROM public.fabricator_position_releases
   WHERE position_id = '32000000-0000-4000-8000-0000000000a1'
     AND position_source = 'v2'
     AND revision = 1
     AND superseded_at IS NULL),
  1,
  'idempotent re-release leaves a single active row'
);

-- Immutability: direct UPDATE of fingerprints blocked
INSERT INTO w2_rpc_test_output(result)
SELECT throws_ok(
  format(
    $$UPDATE public.fabricator_position_releases SET bom_fingerprint = 'tampered' WHERE id = %L$$,
    (SELECT id FROM w2_release_ids LIMIT 1)
  ),
  'production release records are immutable — supersede instead',
  'immutability trigger blocks UPDATE of an active release'
);

INSERT INTO w2_rpc_test_output(result)
SELECT throws_ok(
  format(
    $$DELETE FROM public.fabricator_position_releases WHERE id = %L$$,
    (SELECT id FROM w2_release_ids LIMIT 1)
  ),
  'production release records are immutable',
  'immutability trigger blocks DELETE of an active release'
);

-- Supersede
INSERT INTO w2_rpc_test_output(result)
SELECT is(
  public.supersede_fabricator_position_release(
    '32000000-0000-4000-8000-0000000000a1'::uuid,
    'v2',
    1,
    'design changed'
  ),
  1,
  'supersede_fabricator_position_release marks the active release'
);

INSERT INTO w2_rpc_test_output(result)
SELECT is(
  (SELECT count(*)::integer FROM public.fabricator_position_releases
   WHERE position_id = '32000000-0000-4000-8000-0000000000a1'
     AND position_source = 'v2'
     AND revision = 1
     AND superseded_at IS NULL),
  0,
  'superseded row is no longer treated as active'
);

-- Re-release after supersede → new active row; old stays superseded
INSERT INTO w2_release_ids(id)
SELECT public.release_fabricator_position(
  '22000000-0000-4000-8000-0000000000a1'::uuid,
  '32000000-0000-4000-8000-0000000000a1'::uuid,
  'v2',
  1,
  'bom-fp-2',
  'stock-fp-2',
  'opt-fp-2',
  'bomhashABCDEF0123456789',
  'ledgerhashABCDEF0123456',
  'catalogue@2',
  'rules@2',
  '{"settings":"reapproved"}'::jsonb,
  2,
  now(),
  'pricehashABCDEF01234567',
  'controller/2',
  'post/2',
  '{"ok":true,"rev":2}'::jsonb,
  '{"productQr":"ALMONA_x_R1"}'::jsonb,
  'release:32000000-0000-4000-8000-0000000000a1:v2:1'
);

INSERT INTO w2_rpc_test_output(result)
SELECT ok(
  (
    SELECT count(*) FILTER (WHERE superseded_at IS NULL) = 1
       AND count(*) FILTER (WHERE superseded_at IS NOT NULL) = 1
       AND (SELECT id FROM w2_release_ids ORDER BY id DESC LIMIT 1)
           IS DISTINCT FROM (SELECT id FROM w2_release_ids ORDER BY id ASC LIMIT 1)
    FROM public.fabricator_position_releases
    WHERE position_id = '32000000-0000-4000-8000-0000000000a1'
      AND position_source = 'v2'
      AND revision = 1
  ),
  're-release after supersede creates a new active row; old stays superseded'
);

INSERT INTO w2_rpc_test_output(result) SELECT * FROM finish();
SELECT result FROM w2_rpc_test_output ORDER BY sequence_no;
ROLLBACK;
