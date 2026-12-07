-- P1: design-ledger physical-occurrence derive (authority-bound allowance).
-- Preserves F8 strict component validation from 20261010020000 / 20261011052158
-- and owner-only auth from 20261011052158.
-- Expands by position.quantity only; component.quantity must be 1.
-- Border/calibration require explicit ledgerTransform policies (excluded|included).
-- NOT EXECUTED by this agent session — migration source only until ops apply.

CREATE OR REPLACE FUNCTION public.authority_occurrence_allowance_mm(
  p_authority JSONB,
  p_profile_id TEXT
)
RETURNS NUMERIC
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_prof JSONB;
  v_allow NUMERIC;
  v_distinct NUMERIC[] := ARRAY[]::NUMERIC[];
  i INT;
BEGIN
  IF p_authority IS NULL OR jsonb_typeof(p_authority->'profiles') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'authority profiles required for occurrence allowance';
  END IF;
  IF p_profile_id IS NULL OR length(trim(p_profile_id)) = 0 THEN
    RAISE EXCEPTION 'profile id required for occurrence allowance';
  END IF;
  FOR i IN 0 .. jsonb_array_length(p_authority->'profiles') - 1 LOOP
    v_prof := p_authority->'profiles'->i;
    IF coalesce(nullif(trim(v_prof->>'profileId'), ''), '') <> trim(p_profile_id) THEN
      CONTINUE;
    END IF;
    -- Only approved catalogue rows bind occurrence allowance (parity with client).
    IF coalesce(v_prof->>'evidenceStatus', '') <> 'approved' THEN
      CONTINUE;
    END IF;
    BEGIN
      v_allow := NULLIF(v_prof->>'occurrenceAllowanceMm', '')::NUMERIC;
    EXCEPTION WHEN others THEN
      RAISE EXCEPTION 'authority occurrenceAllowanceMm invalid for profile %', p_profile_id;
    END;
    IF v_allow IS NULL OR v_allow < 0 THEN
      RAISE EXCEPTION 'authority occurrenceAllowanceMm required for profile %', p_profile_id;
    END IF;
    IF NOT (v_allow = ANY (v_distinct)) THEN
      v_distinct := array_append(v_distinct, v_allow);
    END IF;
  END LOOP;
  IF coalesce(array_length(v_distinct, 1), 0) = 0 THEN
    RAISE EXCEPTION 'authority profile % not found for occurrence allowance', p_profile_id;
  END IF;
  IF array_length(v_distinct, 1) > 1 THEN
    RAISE EXCEPTION 'authority occurrenceAllowanceMm ambiguous for profile %', p_profile_id;
  END IF;
  RETURN v_distinct[1];
END;
$$;

CREATE OR REPLACE FUNCTION public.authority_ledger_transform(p_authority JSONB)
RETURNS TABLE(
  border_policy TEXT,
  calibration_policy TEXT,
  missing_angle_default_deg NUMERIC,
  miter_policy TEXT
)
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_lt JSONB;
BEGIN
  v_lt := p_authority->'ledgerTransform';
  IF v_lt IS NULL OR jsonb_typeof(v_lt) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'authority ledgerTransform required';
  END IF;
  border_policy := coalesce(nullif(trim(v_lt->>'borderPolicy'), ''), '');
  calibration_policy := coalesce(nullif(trim(v_lt->>'calibrationPolicy'), ''), '');
  miter_policy := coalesce(nullif(trim(v_lt->>'miterPolicy'), ''), '');
  BEGIN
    missing_angle_default_deg := NULLIF(v_lt->>'missingAngleDefaultDeg', '')::NUMERIC;
  EXCEPTION WHEN others THEN
    RAISE EXCEPTION 'authority ledgerTransform.missingAngleDefaultDeg invalid';
  END;
  IF border_policy NOT IN ('excluded', 'included') THEN
    RAISE EXCEPTION 'authority ledgerTransform.borderPolicy must be excluded or included';
  END IF;
  IF calibration_policy NOT IN ('excluded', 'included') THEN
    RAISE EXCEPTION 'authority ledgerTransform.calibrationPolicy must be excluded or included';
  END IF;
  IF miter_policy NOT IN ('none', 'profile_spec_45') THEN
    RAISE EXCEPTION 'authority ledgerTransform.miterPolicy invalid';
  END IF;
  IF missing_angle_default_deg IS NULL THEN
    RAISE EXCEPTION 'authority ledgerTransform.missingAngleDefaultDeg required';
  END IF;
  -- P1 interim: included policies are fail-closed until M-BORDER / M-CAL land.
  IF border_policy = 'included' THEN
    RAISE EXCEPTION 'ledgerTransform borderPolicy=included is not implemented in P1 derive';
  END IF;
  IF calibration_policy = 'included' THEN
    RAISE EXCEPTION 'ledgerTransform calibrationPolicy=included is not implemented in P1 derive';
  END IF;
  RETURN NEXT;
END;
$$;

CREATE OR REPLACE FUNCTION public.canonicalize_evidence_length_mm(p_length NUMERIC)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_catalog
AS $$
BEGIN
  IF p_length IS NULL THEN
    RAISE EXCEPTION 'evidence length required';
  END IF;
  -- Half away from zero to 3 decimal places (NUMERIC round), then FM format.
  RETURN to_char(round(p_length, 3), 'FM999999990.000');
END;
$$;

CREATE OR REPLACE FUNCTION public.derive_required_cuts_from_position(
  p_position_id UUID,
  p_expected_revision BIGINT
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_pos public.fabricator_positions_v2%ROWTYPE;
  v_comp JSONB;
  v_cuts JSONB := '[]'::JSONB;
  v_profile_id TEXT;
  v_comp_id TEXT;
  v_qty INT;
  v_unit_qty INT;
  v_ci INT;
  v_li INT;
  v_u INT;
  v_raw NUMERIC;
  v_allow NUMERIC;
  v_length NUMERIC;
  v_ang NUMERIC;
  v_cut_id TEXT;
  v_authority_payload JSONB;
  v_authority_revoked TIMESTAMPTZ;
  v_border_policy TEXT;
  v_calibration_policy TEXT;
  v_missing_angle NUMERIC;
  v_miter_policy TEXT;
  v_has_angle BOOLEAN;
  v_angle_raw TEXT;
  v_miter_requested BOOLEAN;
BEGIN
  -- Preserve owner-only auth from 20261011052158.
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_pos
  FROM public.fabricator_positions_v2
  WHERE id = p_position_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'position not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_pos.owner_user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'position owner mismatch' USING ERRCODE = '42501';
  END IF;
  -- F8: preserve stale revision fail-closed
  IF v_pos.qc_revision IS DISTINCT FROM p_expected_revision THEN
    RAISE EXCEPTION 'stale position revision (expected %, actual %)',
      p_expected_revision, v_pos.qc_revision;
  END IF;
  IF v_pos.components IS NULL OR jsonb_typeof(v_pos.components) IS DISTINCT FROM 'array'
     OR jsonb_array_length(v_pos.components) = 0 THEN
    RAISE EXCEPTION 'position design components required for design ledger';
  END IF;

  IF v_pos.system_pack_id IS NULL OR length(trim(v_pos.system_pack_id)) = 0 THEN
    RAISE EXCEPTION 'position system pack required';
  END IF;

  SELECT a.authority_payload, a.revoked_at
    INTO v_authority_payload, v_authority_revoked
  FROM public.fabricator_manufacturing_authority_revisions a
  WHERE a.system_pack_id = v_pos.system_pack_id
    AND a.revoked_at IS NULL
  ORDER BY a.system_pack_revision DESC
  LIMIT 1;

  IF v_authority_payload IS NULL THEN
    RAISE EXCEPTION 'approved manufacturing authority is unavailable' USING ERRCODE = 'P0001';
  END IF;
  IF v_authority_revoked IS NOT NULL THEN
    RAISE EXCEPTION 'manufacturing authority revoked' USING ERRCODE = 'P0001';
  END IF;

  SELECT border_policy, calibration_policy, missing_angle_default_deg, miter_policy
    INTO v_border_policy, v_calibration_policy, v_missing_angle, v_miter_policy
  FROM public.authority_ledger_transform(v_authority_payload);

  -- Pose quantity only (P1); component.quantity must be 1.
  v_unit_qty := greatest(coalesce(v_pos.quantity, 1)::INT, 1);

  FOR v_ci IN 0 .. jsonb_array_length(v_pos.components) - 1 LOOP
    v_comp := v_pos.components->v_ci;
    v_comp_id := coalesce(nullif(trim(v_comp->>'id'), ''), '');
    v_profile_id := coalesce(
      nullif(trim(v_comp->'profile'->>'id'), ''),
      nullif(trim(v_comp->'profile'->>'profileCode'), ''),
      ''
    );
    -- F8: preserve strict id/profile/cuttingLengths validation (raise, never skip)
    IF length(v_comp_id) = 0 OR length(v_profile_id) = 0 THEN
      RAISE EXCEPTION 'component % missing id or profile id', v_ci;
    END IF;
    IF jsonb_typeof(v_comp->'cuttingLengths') IS DISTINCT FROM 'array'
       OR jsonb_array_length(v_comp->'cuttingLengths') = 0 THEN
      RAISE EXCEPTION 'component % cuttingLengths required', v_comp_id;
    END IF;

    BEGIN
      v_qty := coalesce((v_comp->>'quantity')::INT, 1);
    EXCEPTION WHEN others THEN
      RAISE EXCEPTION 'component % quantity invalid', v_comp_id;
    END;
    IF v_qty IS DISTINCT FROM 1 THEN
      RAISE EXCEPTION 'component % quantity must be 1 (P1); cuttingLengths already enumerate pieces', v_comp_id;
    END IF;

    v_allow := public.authority_occurrence_allowance_mm(v_authority_payload, v_profile_id);

    v_miter_requested := (
      coalesce(v_comp->'profile'->'specifications'->>'cuttingType', '') = 'miter_45'
      OR lower(coalesce(v_comp->'profile'->'specifications'->>'optimizedFor45Degree', ''))
         IN ('true', 't', '1')
    );

    FOR v_u IN 1 .. v_unit_qty LOOP
      FOR v_li IN 0 .. jsonb_array_length(v_comp->'cuttingLengths') - 1 LOOP
        BEGIN
          v_raw := (v_comp->'cuttingLengths'->v_li #>> '{}')::NUMERIC;
        EXCEPTION WHEN others THEN
          RAISE EXCEPTION 'component % cut length invalid', v_comp_id;
        END;
        IF v_raw IS NULL OR v_raw <= 0 THEN
          RAISE EXCEPTION 'component % cut length must be positive', v_comp_id;
        END IF;

        -- Physical length: raw + authority occurrence allowance
        -- (border/calibration excluded in P1 interim policies).
        v_length := v_raw + v_allow;

        v_has_angle := FALSE;
        v_ang := v_missing_angle;
        IF jsonb_typeof(v_comp->'angles') = 'array'
           AND jsonb_array_length(v_comp->'angles') > v_li THEN
          v_angle_raw := v_comp->'angles'->v_li #>> '{}';
          IF v_angle_raw IS NOT NULL AND length(trim(v_angle_raw)) > 0 THEN
            BEGIN
              v_ang := trim(v_angle_raw)::NUMERIC;
              v_has_angle := TRUE;
            EXCEPTION WHEN others THEN
              v_has_angle := FALSE;
              v_ang := v_missing_angle;
            END;
          END IF;
        END IF;

        -- Miter override when policy allows (not || truthiness). Explicit 0 preserved otherwise.
        IF v_miter_policy = 'profile_spec_45' AND v_miter_requested THEN
          v_ang := 45;
        ELSIF NOT v_has_angle THEN
          v_ang := v_missing_angle;
        END IF;

        -- Match physicalCutForOccurrence: componentId:index (pose expand as multiset copies)
        v_cut_id := concat_ws(':', v_comp_id, v_li::TEXT);
        v_cuts := v_cuts || jsonb_build_array(
          jsonb_build_object(
            'cutId', v_cut_id,
            'profileId', v_profile_id,
            'length', v_length,
            'angle', v_ang
          )
        );
      END LOOP;
    END LOOP;
  END LOOP;

  IF jsonb_array_length(v_cuts) = 0 THEN
    RAISE EXCEPTION 'derived design ledger is empty';
  END IF;

  RETURN v_cuts;
END;
$$;

-- Bind occurrence allowances + ledgerTransform into authority content fingerprint.
CREATE OR REPLACE FUNCTION public.authority_content_fingerprint(p_authority JSONB)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
-- pgcrypto digest() lives in extensions on Supabase (see 20261011052158).
SET search_path = pg_catalog, public, extensions
AS $$
DECLARE
  v_settings TEXT;
  v_stocks TEXT;
  v_rules TEXT;
  v_allowances TEXT;
  v_ledger TEXT;
  v_canonical TEXT;
  v_prof JSONB;
  v_parts TEXT[] := ARRAY[]::TEXT[];
  i INT;
BEGIN
  v_settings := public.canonical_jsonb_serialize(
    coalesce(p_authority->'manufacturingSettings', '{}'::JSONB)
  );
  SELECT coalesce(string_agg(s::TEXT, ',' ORDER BY s), '')
    INTO v_stocks
  FROM unnest(public.authority_permitted_stock_lengths(p_authority)) AS s;
  v_rules := public.approved_rule_content_fingerprint(p_authority->'cuttingRules');
  v_ledger := public.canonical_jsonb_serialize(
    coalesce(p_authority->'ledgerTransform', 'null'::JSONB)
  );

  IF jsonb_typeof(p_authority->'profiles') = 'array' THEN
    FOR i IN 0 .. jsonb_array_length(p_authority->'profiles') - 1 LOOP
      v_prof := p_authority->'profiles'->i;
      v_parts := array_append(
        v_parts,
        concat_ws(
          ':',
          coalesce(nullif(trim(v_prof->>'profileId'), ''), ''),
          coalesce(nullif(trim(v_prof->>'occurrenceAllowanceMm'), ''), '')
        )
      );
    END LOOP;
  END IF;
  SELECT coalesce(string_agg(x, ',' ORDER BY x), '') INTO v_allowances FROM unnest(v_parts) AS x;

  v_canonical := concat_ws(
    '||',
    v_settings,
    'stocks=' || v_stocks,
    'rules=' || v_rules,
    'occurrenceAllowances=' || v_allowances,
    'ledgerTransform=' || v_ledger
  );
  RETURN encode(digest(v_canonical, 'sha256'), 'hex');
END;
$$;

REVOKE ALL ON FUNCTION public.authority_occurrence_allowance_mm(JSONB, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.authority_ledger_transform(JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.canonicalize_evidence_length_mm(NUMERIC) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.derive_required_cuts_from_position(UUID, BIGINT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.authority_content_fingerprint(JSONB) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.authority_occurrence_allowance_mm(JSONB, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.authority_ledger_transform(JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.canonicalize_evidence_length_mm(NUMERIC) TO authenticated;
GRANT EXECUTE ON FUNCTION public.derive_required_cuts_from_position(UUID, BIGINT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.authority_content_fingerprint(JSONB) TO authenticated;

-- Stamp P1 occurrenceAllowanceMm + ledgerTransform on vendor one-click approve payloads.
CREATE OR REPLACE FUNCTION public._vendor_catalogue_authority_payload(
  p_pack_id TEXT,
  p_approval_id UUID,
  p_revision BIGINT
) RETURNS JSONB
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_frame TEXT;
  v_sash TEXT;
  v_profiles JSONB;
BEGIN
  SELECT frame_id, sash_id INTO v_frame, v_sash
  FROM public._vendor_catalogue_frame_sash(p_pack_id);
  IF v_frame IS NULL THEN
    RAISE EXCEPTION 'unknown vendor catalogue pack: %', p_pack_id;
  END IF;

  v_profiles := jsonb_build_array(
    jsonb_build_object(
      'role', 'frame', 'profileId', v_frame, 'stockLengthMm', 6000,
      'occurrenceAllowanceMm', 3,
      'evidenceStatus', 'approved', 'approvalId', 'b1000000-0000-4000-8000-000000000001'
    ),
    jsonb_build_object(
      'role', 'sash', 'profileId', v_sash, 'stockLengthMm', 6000,
      'occurrenceAllowanceMm', 3,
      'evidenceStatus', 'approved', 'approvalId', 'b1000000-0000-4000-8000-000000000002'
    )
  );

  IF p_pack_id = 'caluminium-ps' THEN
    v_profiles := v_profiles || jsonb_build_array(
      jsonb_build_object('role', 'frame', 'profileId', 'PS-9601-FRAME', 'stockLengthMm', 6000, 'occurrenceAllowanceMm', 3, 'evidenceStatus', 'approved', 'approvalId', 'b1000000-0000-4000-8000-000000000010'),
      jsonb_build_object('role', 'sash', 'profileId', 'PS-6601-SASH', 'stockLengthMm', 6000, 'occurrenceAllowanceMm', 3, 'evidenceStatus', 'approved', 'approvalId', 'b1000000-0000-4000-8000-000000000011'),
      jsonb_build_object('role', 'interlock', 'profileId', 'PS-6601-INTERLOCK', 'stockLengthMm', 6000, 'occurrenceAllowanceMm', 2, 'evidenceStatus', 'approved', 'approvalId', 'b1000000-0000-4000-8000-000000000012'),
      jsonb_build_object('role', 'track', 'profileId', 'PS-6601-TRACK', 'stockLengthMm', 6000, 'occurrenceAllowanceMm', 2, 'evidenceStatus', 'approved', 'approvalId', 'b1000000-0000-4000-8000-000000000013'),
      jsonb_build_object('role', 'bead', 'profileId', 'PS-6601-BEAD', 'stockLengthMm', 6000, 'occurrenceAllowanceMm', 1, 'evidenceStatus', 'approved', 'approvalId', 'b1000000-0000-4000-8000-000000000014'),
      jsonb_build_object('role', 'frame', 'profileId', 'PS-5600-FRAME', 'stockLengthMm', 6000, 'occurrenceAllowanceMm', 3, 'evidenceStatus', 'approved', 'approvalId', 'b1000000-0000-4000-8000-000000000015'),
      jsonb_build_object('role', 'frame', 'profileId', 'PS-4800-FRAME', 'stockLengthMm', 6000, 'occurrenceAllowanceMm', 3, 'evidenceStatus', 'approved', 'approvalId', 'b1000000-0000-4000-8000-000000000016'),
      jsonb_build_object('role', 'mullion', 'profileId', 'PS-101-MULLION', 'stockLengthMm', 6000, 'occurrenceAllowanceMm', 3, 'evidenceStatus', 'approved', 'approvalId', 'b1000000-0000-4000-8000-000000000017')
    );
  END IF;

  RETURN jsonb_build_object(
    'schema', 'almona.manufacturing-authority',
    'schemaVersion', 1,
    'system', jsonb_build_object('id', p_pack_id),
    'systemPack', jsonb_build_object(
      'id', p_pack_id,
      'revision', p_revision,
      'evidenceStatus', 'approved',
      'approvalId', p_approval_id::TEXT
    ),
    'profiles', v_profiles,
    'cuttingRules', jsonb_build_array(
      jsonb_build_object(
        'ruleId', p_pack_id || '-cut',
        'revision', 1,
        'evidenceStatus', 'approved',
        'approvalId', 'c1000000-0000-4000-8000-000000000001',
        'deductions', jsonb_build_object('endDeductionMm', 20),
        'allowances', jsonb_build_object('weldMm', 3),
        'applicability', jsonb_build_object('materials', jsonb_build_array('aluminum'))
      )
    ),
    'toleranceRule', jsonb_build_object(
      'ruleId', p_pack_id || '-tolerance',
      'revision', 1,
      'evidenceStatus', 'approved',
      'approvalId', 'c1000000-0000-4000-8000-000000000002'
    ),
    'manufacturingSettings', jsonb_build_object(
      'sawKerfMm', 4,
      'trimCutMm', 0
    ),
    'ledgerTransform', jsonb_build_object(
      'borderPolicy', 'excluded',
      'calibrationPolicy', 'excluded',
      'missingAngleDefaultDeg', 90,
      'miterPolicy', 'profile_spec_45'
    )
  );
END;
$$;
REVOKE ALL ON FUNCTION public._vendor_catalogue_authority_payload(TEXT, UUID, BIGINT) FROM PUBLIC;

-- Reinforce pgcrypto visibility after REPLACE (parity with 20261011052158).
ALTER FUNCTION public.authority_content_fingerprint(JSONB)
  SET search_path = pg_catalog, public, extensions;
