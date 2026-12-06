-- P1 physical derive parity. Disposable fixtures; all writes rolled back.
BEGIN;
SET LOCAL search_path TO public, extensions, pg_temp;
SELECT plan(16);

INSERT INTO auth.users(id, instance_id, aud, role, email, created_at, updated_at)
VALUES (
  '14100000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'p1-owner@example.test', now(), now()
);

INSERT INTO public.fabricator_projects_v2(
  id, owner_user_id, project_code, project_name, client_name, system_pack_id
) VALUES (
  '24100000-0000-0000-0000-000000000001',
  '14100000-0000-0000-0000-000000000001',
  'P1-DERIVE', 'P1 derive', 'Test', 'caluminium-ps'
);

INSERT INTO public.fabricator_manufacturing_authority_revisions(
  approval_id, system_pack_id, system_pack_revision, authority_payload, approved_by
) VALUES (
  '41100000-0000-0000-0000-000000000001',
  'caluminium-ps',
  1,
  '{
    "schema":"almona.manufacturing-authority",
    "schemaVersion":1,
    "system":{"id":"caluminium-ps"},
    "systemPack":{"id":"caluminium-ps","revision":1,"evidenceStatus":"approved","approvalId":"41100000-0000-0000-0000-000000000001"},
    "profiles":[
      {"role":"frame","profileId":"PS-FRAME","stockLengthMm":6000,"occurrenceAllowanceMm":3,"evidenceStatus":"approved","approvalId":"51100000-0000-0000-0000-000000000001"},
      {"role":"sash","profileId":"PS-SASH","stockLengthMm":6000,"occurrenceAllowanceMm":2,"evidenceStatus":"approved","approvalId":"51100000-0000-0000-0000-000000000002"}
    ],
    "cuttingRules":[{"ruleId":"ps-cut","revision":1,"evidenceStatus":"approved","approvalId":"61100000-0000-0000-0000-000000000001","deductions":{},"allowances":{},"applicability":{}}],
    "toleranceRule":{"ruleId":"ps-tol","revision":1,"evidenceStatus":"approved","approvalId":"61100000-0000-0000-0000-000000000002"},
    "manufacturingSettings":{"sawKerfMm":3,"trimCutMm":0},
    "ledgerTransform":{"borderPolicy":"excluded","calibrationPolicy":"excluded","missingAngleDefaultDeg":90,"miterPolicy":"profile_spec_45"}
  }'::JSONB,
  '14100000-0000-0000-0000-000000000001'
);

INSERT INTO public.fabricator_positions_v2(
  id, project_id, owner_user_id, overall_width_mm, overall_height_mm,
  system_pack_id, qc_revision, quantity, components
) VALUES (
  '34100000-0000-0000-0000-000000000001',
  '24100000-0000-0000-0000-000000000001',
  '14100000-0000-0000-0000-000000000001',
  1500, 1800, 'caluminium-ps', 1, 1,
  '[{"id":"frame_top","profile":{"id":"PS-FRAME"},"cuttingLengths":[1500],"angles":[45],"quantity":1}]'::jsonb
);

SELECT set_config('request.jwt.claims','{"sub":"14100000-0000-0000-0000-000000000001","role":"authenticated"}',true);

-- Physical length = raw 1500 + occurrenceAllowanceMm 3
SELECT is(
  public.derive_required_cuts_from_position('34100000-0000-0000-0000-000000000001', 1),
  '[{"cutId":"frame_top:0","profileId":"PS-FRAME","length":1503,"angle":45}]'::jsonb,
  'P1 derive emits physical length with authority occurrence allowance'
);

SELECT is(
  public.canonicalize_evidence_length_mm(1503.0004),
  '1503.000',
  'canonicalize half-away below half stays'
);

SELECT is(
  public.canonicalize_evidence_length_mm(1503.0005),
  '1503.001',
  'canonicalize half-away at .5 rounds away from zero'
);

-- F8: missing cuttingLengths raises (never skip)
UPDATE public.fabricator_positions_v2
SET components = '[{"id":"bad","profile":{"id":"PS-FRAME"},"quantity":1}]'::jsonb
WHERE id = '34100000-0000-0000-0000-000000000001';

SELECT throws_ok(
  $$SELECT public.derive_required_cuts_from_position('34100000-0000-0000-0000-000000000001',1)$$,
  'component bad cuttingLengths required',
  'F8 missing cuttingLengths raises'
);

-- F8: missing id/profile raises
UPDATE public.fabricator_positions_v2
SET components = '[{"cuttingLengths":[1500],"quantity":1}]'::jsonb
WHERE id = '34100000-0000-0000-0000-000000000001';

SELECT throws_ok(
  $$SELECT public.derive_required_cuts_from_position('34100000-0000-0000-0000-000000000001',1)$$,
  'component 0 missing id or profile id',
  'F8 missing id/profile raises'
);

-- component.quantity ≠ 1 rejected
UPDATE public.fabricator_positions_v2
SET components = '[{"id":"frame_top","profile":{"id":"PS-FRAME"},"cuttingLengths":[1500],"angles":[45],"quantity":2}]'::jsonb
WHERE id = '34100000-0000-0000-0000-000000000001';

SELECT throws_ok(
  $$SELECT public.derive_required_cuts_from_position('34100000-0000-0000-0000-000000000001',1)$$,
  'component frame_top quantity must be 1 (P1); cuttingLengths already enumerate pieces',
  'component.quantity≠1 rejected'
);

-- Pose quantity expands multiset with shared cutId
UPDATE public.fabricator_positions_v2
SET quantity = 2,
    components = '[{"id":"frame_top","profile":{"id":"PS-FRAME"},"cuttingLengths":[1500],"angles":[45],"quantity":1}]'::jsonb
WHERE id = '34100000-0000-0000-0000-000000000001';

SELECT is(
  jsonb_array_length(public.derive_required_cuts_from_position('34100000-0000-0000-0000-000000000001', 1)),
  2,
  'pose quantity expands physical multiset'
);

SELECT is(
  (public.derive_required_cuts_from_position('34100000-0000-0000-0000-000000000001', 1)->0->>'cutId'),
  'frame_top:0',
  'pose expand keeps shared cutId'
);

SELECT is(
  (public.derive_required_cuts_from_position('34100000-0000-0000-0000-000000000001', 1)->0->>'length'),
  '1503',
  'pose expand keeps physical length'
);

-- Explicit angle 0 preserved (not coerced by missing default)
UPDATE public.fabricator_positions_v2
SET quantity = 1,
    components = '[{"id":"frame_top","profile":{"id":"PS-FRAME"},"cuttingLengths":[1500],"angles":[0],"quantity":1}]'::jsonb
WHERE id = '34100000-0000-0000-0000-000000000001';

SELECT is(
  (public.derive_required_cuts_from_position('34100000-0000-0000-0000-000000000001', 1)->0->>'angle'),
  '0',
  'explicit angle 0 preserved'
);

-- Fingerprint includes occurrence allowances + ledgerTransform and is callable (digest/search_path).
SELECT ok(
  length(public.authority_content_fingerprint(
    (SELECT authority_payload FROM public.fabricator_manufacturing_authority_revisions
     WHERE approval_id = '41100000-0000-0000-0000-000000000001')
  )) = 64,
  'authority_content_fingerprint returns sha256 hex'
);

SELECT isnt(
  public.authority_content_fingerprint(
    (SELECT authority_payload FROM public.fabricator_manufacturing_authority_revisions
     WHERE approval_id = '41100000-0000-0000-0000-000000000001')
  ),
  public.authority_content_fingerprint(
    (SELECT jsonb_set(authority_payload, '{profiles,0,occurrenceAllowanceMm}', '9'::jsonb)
     FROM public.fabricator_manufacturing_authority_revisions
     WHERE approval_id = '41100000-0000-0000-0000-000000000001')
  ),
  'fingerprint changes when occurrenceAllowanceMm changes'
);

SELECT throws_ok(
  $$SELECT public.authority_ledger_transform('{"ledgerTransform":{"borderPolicy":"included","calibrationPolicy":"excluded","missingAngleDefaultDeg":90,"miterPolicy":"profile_spec_45"}}'::jsonb)$$,
  'ledgerTransform borderPolicy=included is not implemented in P1 derive',
  'included borderPolicy fails closed in P1'
);

-- Missing allowance raises
SELECT throws_ok(
  $$SELECT public.authority_occurrence_allowance_mm(
    '{"profiles":[{"profileId":"PS-FRAME","stockLengthMm":6000,"evidenceStatus":"approved"}]}'::jsonb,
    'PS-FRAME'
  )$$,
  'authority occurrenceAllowanceMm required for profile PS-FRAME',
  'missing occurrenceAllowanceMm raises'
);

-- Distinct allowances for the same profile are ambiguous (no silent first-match).
SELECT throws_ok(
  $$SELECT public.authority_occurrence_allowance_mm(
    '{"profiles":[
      {"profileId":"PS-FRAME","stockLengthMm":6000,"occurrenceAllowanceMm":3,"evidenceStatus":"approved"},
      {"profileId":"PS-FRAME","stockLengthMm":6500,"occurrenceAllowanceMm":5,"evidenceStatus":"approved"}
    ]}'::jsonb,
    'PS-FRAME'
  )$$,
  'authority occurrenceAllowanceMm ambiguous for profile PS-FRAME',
  'ambiguous occurrenceAllowanceMm raises'
);

-- Mixed valid + missing allowance among matching approved rows raises (no silent drop).
SELECT throws_ok(
  $$SELECT public.authority_occurrence_allowance_mm(
    '{"profiles":[
      {"profileId":"PS-FRAME","stockLengthMm":6000,"occurrenceAllowanceMm":3,"evidenceStatus":"approved"},
      {"profileId":"PS-FRAME","stockLengthMm":6500,"evidenceStatus":"approved"}
    ]}'::jsonb,
    'PS-FRAME'
  )$$,
  'authority occurrenceAllowanceMm required for profile PS-FRAME',
  'mixed valid+missing occurrenceAllowanceMm raises'
);

SELECT * FROM finish();
ROLLBACK;
