-- FP-029 W2-B/exit: two users cannot over-reserve the same material.
-- Atomic reserve with profile-level lock + availability check.

BEGIN;

CREATE OR REPLACE FUNCTION public.reserve_fabricator_material(
  p_profile_id TEXT,
  p_metres NUMERIC,
  p_available_metres NUMERIC,
  p_idempotency_key TEXT,
  p_job_id TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_existing UUID;
  v_reserved NUMERIC;
  v_id UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'authentication required' USING ERRCODE = '42501';
  END IF;
  IF coalesce(length(trim(p_profile_id)), 0) < 1 THEN
    RAISE EXCEPTION 'profile_id required';
  END IF;
  IF p_metres IS NULL OR p_metres <= 0 THEN
    RAISE EXCEPTION 'positive metres required';
  END IF;
  IF p_available_metres IS NULL OR p_available_metres < 0 THEN
    RAISE EXCEPTION 'available metres required';
  END IF;
  IF coalesce(length(trim(p_idempotency_key)), 0) < 8 THEN
    RAISE EXCEPTION 'idempotency key required';
  END IF;

  -- Serialize reserves for this profile across sessions.
  PERFORM pg_advisory_xact_lock(hashtext('fabricator_material:' || trim(p_profile_id)));

  SELECT id INTO v_existing
  FROM public.fabricator_material_reservations
  WHERE owner_user_id = v_uid
    AND idempotency_key = trim(p_idempotency_key);
  IF v_existing IS NOT NULL THEN
    RETURN v_existing;
  END IF;

  SELECT coalesce(sum(metres), 0) INTO v_reserved
  FROM public.fabricator_material_reservations
  WHERE profile_id = trim(p_profile_id);

  IF v_reserved + p_metres > p_available_metres THEN
    RAISE EXCEPTION 'material over-reserve rejected for profile % (reserved %, request %, available %)',
      trim(p_profile_id), v_reserved, p_metres, p_available_metres;
  END IF;

  INSERT INTO public.fabricator_material_reservations (
    owner_user_id, profile_id, metres, job_id, idempotency_key
  ) VALUES (
    v_uid, trim(p_profile_id), p_metres, p_job_id, trim(p_idempotency_key)
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.reserve_fabricator_material(TEXT, NUMERIC, NUMERIC, TEXT, TEXT)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reserve_fabricator_material(TEXT, NUMERIC, NUMERIC, TEXT, TEXT)
  TO authenticated;

COMMIT;
