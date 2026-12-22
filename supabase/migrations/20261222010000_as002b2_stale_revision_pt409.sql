-- AS-002B2 forward remediation: replace the stale-revision exception code
-- 40001 with PT409 in correct_service_customer_party.
--
-- Supabase documents that custom error codes outside its reserved set can cause
-- retry loops in affected PostgREST versions:
--   https://supabase.com/kb/troubleshooting/high-cpu-and-infinite-transaction-retries-when-using-custom-error-codes-in-rpc-functions-77326b
--
-- PT409 is the supported "conflict" code that PostgREST maps to HTTP 409 without
-- retrying. Only the exception code changes; DETAIL = 'stale_revision', the
-- current-revision HINT, the exact RPC signature, authorization, ownership,
-- SECURITY DEFINER, fixed search_path, duplicate validation, advisory locks,
-- revision checks, audit behavior, and all function privileges are preserved.
-- CREATE OR REPLACE preserves the existing owner and grants.

CREATE OR REPLACE FUNCTION public.correct_service_customer_party(
  p_party_id uuid,
  p_expected_revision integer,
  p_customer_type text DEFAULT NULL,
  p_display_name text DEFAULT NULL,
  p_phone text DEFAULT NULL,
  p_email text DEFAULT NULL,
  p_governorate text DEFAULT NULL,
  p_contact_consent text DEFAULT NULL,
  p_correction_reason text DEFAULT NULL,
  p_confirmed_match_ids uuid[] DEFAULT NULL,
  p_duplicate_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid uuid := NULLIF(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid);
  v_role text;
  v_party public.service_customer_parties%ROWTYPE;
  v_next public.service_customer_parties%ROWTYPE;
  v_customer_type text;
  v_display_name text;
  v_email text;
  v_governorate text;
  v_contact_consent text;
  v_phone text;
  v_norm_phone text;
  v_norm_name text;
  v_matched uuid[];
  v_confirmed uuid[];
  v_current uuid[];
  v_changed jsonb := '[]'::jsonb;
BEGIN
  v_role := admin_private.as002b2_actor_role();

  SELECT * INTO v_party
  FROM public.service_customer_parties p
  WHERE p.id = p_party_id
    AND admin_private.as002b2_has_center_access(p.service_center_id)
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Customer party not found' USING ERRCODE = 'P0002';
  END IF;

  IF p_expected_revision IS NULL OR p_expected_revision <> v_party.revision THEN
    RAISE EXCEPTION 'Stale revision: the customer party was updated elsewhere'
      USING ERRCODE = 'PT409', DETAIL = 'stale_revision',
            HINT = v_party.revision::text;
  END IF;

  -- Resolve new values (NULL => leave unchanged). Phone changes renormalize.
  v_customer_type := lower(btrim(COALESCE(NULLIF(p_customer_type, ''), v_party.customer_type)));
  IF v_customer_type NOT IN ('individual', 'company') THEN
    RAISE EXCEPTION 'Customer type must be individual or company' USING ERRCODE = '22023';
  END IF;

  v_display_name := btrim(COALESCE(NULLIF(p_display_name, ''), v_party.display_name));
  IF v_display_name = '' THEN
    RAISE EXCEPTION 'Customer name is required' USING ERRCODE = '22023';
  END IF;
  IF length(v_display_name) > 300 THEN
    RAISE EXCEPTION 'Customer name must be 300 characters or fewer' USING ERRCODE = '22023';
  END IF;

  v_contact_consent := lower(btrim(COALESCE(NULLIF(p_contact_consent, ''), v_party.contact_consent)));
  IF v_contact_consent NOT IN ('unknown', 'granted', 'declined') THEN
    RAISE EXCEPTION 'Invalid contact consent' USING ERRCODE = '22023';
  END IF;

  IF p_phone IS DISTINCT FROM NULL THEN
    v_phone := NULLIF(btrim(p_phone), '');
  ELSE
    v_phone := v_party.phone;
  END IF;
  v_norm_phone := admin_private.as002b2_normalize_phone(v_phone);
  v_norm_name := admin_private.as002b2_normalize_name(v_display_name);

  IF p_email IS DISTINCT FROM NULL THEN
    v_email := NULLIF(btrim(p_email), '');
  ELSE
    v_email := v_party.email;
  END IF;

  IF p_governorate IS DISTINCT FROM NULL THEN
    v_governorate := NULLIF(btrim(p_governorate), '');
  ELSE
    v_governorate := v_party.governorate;
  END IF;

  -- Serialize with concurrent registrations/corrections on the new phone/name.
  PERFORM admin_private.as002b2_acquire_duplicate_locks(v_party.service_center_id, v_norm_phone, v_norm_name);

  -- A correction must not silently introduce a matching party; require the same
  -- exact match-set confirmation + audited reason as registration.
  SELECT array_agg(p.id) INTO v_matched
  FROM public.service_customer_parties p
  WHERE p.service_center_id = v_party.service_center_id
    AND p.id <> v_party.id
    AND (
      (v_norm_phone IS NOT NULL AND p.phone_normalized = v_norm_phone)
      OR admin_private.as002b2_normalize_name(p.display_name) = v_norm_name
    );

  v_confirmed := admin_private.as002b2_canonical_ids(p_confirmed_match_ids);
  v_current := admin_private.as002b2_canonical_ids(v_matched);

  IF v_confirmed <> v_current THEN
    RAISE EXCEPTION 'Correction would introduce a duplicate customer party; confirmation required'
      USING ERRCODE = '23505', DETAIL = 'duplicate_match_requires_confirmation',
            HINT = COALESCE(array_to_string(v_current, ','), '');
  END IF;

  IF v_current <> ARRAY[]::uuid[] THEN
    IF NULLIF(btrim(COALESCE(p_duplicate_reason, '')), '') IS NULL THEN
      RAISE EXCEPTION 'A duplicate reason is required when confirming a matching correction'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  -- Track changed fields (values stay in the private audit).
  IF v_customer_type IS DISTINCT FROM v_party.customer_type THEN
    v_changed := v_changed || jsonb_build_array(jsonb_build_object('field', 'customer_type', 'before', v_party.customer_type, 'after', v_customer_type));
  END IF;
  IF v_display_name IS DISTINCT FROM v_party.display_name THEN
    v_changed := v_changed || jsonb_build_array(jsonb_build_object('field', 'display_name', 'before', v_party.display_name, 'after', v_display_name));
  END IF;
  IF v_phone IS DISTINCT FROM v_party.phone THEN
    v_changed := v_changed || jsonb_build_array(jsonb_build_object('field', 'phone', 'before', v_party.phone, 'after', v_phone));
  END IF;
  IF v_email IS DISTINCT FROM v_party.email THEN
    v_changed := v_changed || jsonb_build_array(jsonb_build_object('field', 'email', 'before', v_party.email, 'after', v_email));
  END IF;
  IF v_governorate IS DISTINCT FROM v_party.governorate THEN
    v_changed := v_changed || jsonb_build_array(jsonb_build_object('field', 'governorate', 'before', v_party.governorate, 'after', v_governorate));
  END IF;
  IF v_contact_consent IS DISTINCT FROM v_party.contact_consent THEN
    v_changed := v_changed || jsonb_build_array(jsonb_build_object('field', 'contact_consent', 'before', v_party.contact_consent, 'after', v_contact_consent));
  END IF;

  UPDATE public.service_customer_parties
  SET customer_type = v_customer_type,
      display_name = v_display_name,
      phone = v_phone,
      phone_normalized = v_norm_phone,
      email = v_email,
      governorate = v_governorate,
      contact_consent = v_contact_consent,
      revision = v_party.revision + 1,
      updated_at = now()
  WHERE id = p_party_id
  RETURNING * INTO v_next;

  INSERT INTO public.service_customer_party_audit (
    party_id, service_center_id, actor_id, actor_role, action, details
  ) VALUES (
    v_next.id, v_next.service_center_id, v_uid, v_role, 'party_corrected',
    jsonb_build_object(
      'reason', btrim(COALESCE(p_correction_reason, '')),
      'revision_from', v_party.revision,
      'revision_to', v_next.revision,
      'changed_fields', v_changed
    )
  );

  IF v_current <> ARRAY[]::uuid[] THEN
    INSERT INTO public.service_customer_party_audit (
      party_id, service_center_id, actor_id, actor_role, action, details
    ) VALUES (
      v_next.id, v_next.service_center_id, v_uid, v_role, 'duplicate_confirmed',
      jsonb_build_object(
        'reason', btrim(p_duplicate_reason),
        'matched_party_ids', to_jsonb(v_current),
        'source', 'correction'
      )
    );
  END IF;

  RETURN admin_private.as002b2_party_json(v_next);
END;
$$;

REVOKE ALL ON FUNCTION public.correct_service_customer_party(
  uuid, integer, text, text, text, text, text, text, text, uuid[], text
) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.correct_service_customer_party(
  uuid, integer, text, text, text, text, text, text, text, uuid[], text
) TO authenticated;
