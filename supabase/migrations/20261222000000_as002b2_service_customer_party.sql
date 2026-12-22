-- AS-002B2-R1: Account-free service customer party registration.
--
-- Forward-only / additive. Does NOT alter previously applied migrations, the
-- production-qualified AS-002B1 canonical intake boundary, machine identity, or
-- the Fabricator workshop-customer ownership model. Replay-safe on both
-- enum-typed production (profiles.role = user_role) and text-typed staging.
--
-- Introduces a bounded service-specific party model:
--   service_centers
--   service_center_memberships
--   service_center_membership_events   (R1: append-only grant/revoke history)
--   service_customer_parties
--   service_customer_party_audit
--
-- A customer party exists independently of auth.users. No synthetic Auth
-- user, placeholder email, or employee-owned customer identity is ever created.
-- The optional future contracts (verified party_user_link and effective-dated
-- asset_party_relationship) are documented only; they are NOT activated here.
--
-- Authorization uses the authoritative profiles.role plus explicit active
-- service-center membership AND an active service center (centralized predicate
-- admin_private.as002b2_has_center_access). All customer operations derive the
-- employee identity from the authenticated session (auth.uid()); no
-- client-supplied actor parameter exists, so employee identity cannot be
-- spoofed. Retrieval/correction never disclose a party's existence outside the
-- employee's own active center.
--
-- All tables are private (RLS enabled, no client grants, no permissive
-- policies). Every operation is a bounded, explicitly authorized SECURITY
-- DEFINER RPC. EXECUTE is granted to `authenticated` only; it is explicitly
-- revoked from PUBLIC, anon, authenticated (re-granted) and service_role.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

BEGIN;
SET LOCAL lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 0) Private helper schema (reuses admin_private if Slice 0 already created it)
-- ---------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS admin_private;
REVOKE ALL ON SCHEMA admin_private FROM PUBLIC;
REVOKE ALL ON SCHEMA admin_private FROM anon;

-- ---------------------------------------------------------------------------
-- 1) Phone normalization (deterministic, lossless lookup form)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION admin_private.as002b2_translate_arabic_digits(p_text text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog
AS $$
  SELECT translate(
    p_text,
    E'\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669'
    || E'\u06F0\u06F1\u06F2\u06F3\u06F4\u06F5\u06F6\u06F7\u06F8\u06F9',
    '01234567890123456789'
  );
$$;
REVOKE ALL ON FUNCTION admin_private.as002b2_translate_arabic_digits(text) FROM PUBLIC, anon, authenticated, service_role;

-- Preserves the original `phone` verbatim (trim only) on the party row; this
-- function derives a normalized lookup representation WITHOUT discarding
-- meaningful digits. Arabic-Indic (U+0660..U+0669) and Eastern Arabic-Indic
-- (U+06F0..U+06F9) digits are first translated to ASCII 0-9.
--   * translate Arabic-Indic / Eastern Arabic-Indic digits to ASCII;
--   * strip every non-digit except a leading '+';
--   * leading '+'        -> international form kept as-is (e.g. '+1 415...' -> '+1415...');
--   * leading '00'       -> '00' replaced by '+' (e.g. '002010...' -> '+2010...');
--   * Egyptian local     -> leading '0' + 10 digits -> '+20' + 10 digits (01012345678 -> '+201012345678');
--   * Egyptian no-plus   -> '20' + 10 digits       -> '+' + digits   (201012345678 -> '+201012345678');
--   * otherwise          -> digits kept as-is (never truncates international digits).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION admin_private.as002b2_normalize_phone(p_phone text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = pg_catalog
AS $$
DECLARE
  v_phone text := p_phone;
  v_leading_plus boolean;
  v_digits text;
BEGIN
  IF v_phone IS NULL THEN RETURN NULL; END IF;
  v_phone := btrim(v_phone);
  IF v_phone = '' THEN RETURN NULL; END IF;
  v_phone := admin_private.as002b2_translate_arabic_digits(v_phone);
  v_leading_plus := (left(v_phone, 1) = '+');
  v_digits := regexp_replace(v_phone, '[^0-9]', '', 'g');
  IF v_digits = '' THEN RETURN NULL; END IF;
  IF v_leading_plus THEN
    RETURN '+' || v_digits;
  END IF;
  IF left(v_digits, 2) = '00' AND length(v_digits) > 2 THEN
    RETURN '+' || substr(v_digits, 3);
  END IF;
  IF length(v_digits) = 11 AND left(v_digits, 1) = '0' THEN
    RETURN '+20' || substr(v_digits, 2);
  END IF;
  IF length(v_digits) = 12 AND left(v_digits, 2) = '20' THEN
    RETURN '+' || v_digits;
  END IF;
  RETURN v_digits;
END;
$$;
REVOKE ALL ON FUNCTION admin_private.as002b2_normalize_phone(text) FROM PUBLIC, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2) Display-name normalization for duplicate detection (advisory, not identity)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION admin_private.as002b2_normalize_name(p_name text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog
AS $$
  SELECT NULLIF(regexp_replace(lower(btrim(COALESCE(p_name, ''))), '\s+', ' ', 'g'), '');
$$;
REVOKE ALL ON FUNCTION admin_private.as002b2_normalize_name(text) FROM PUBLIC, anon, authenticated, service_role;

-- LIKE/ILIKE metacharacter escaping for literal customer searches.
CREATE OR REPLACE FUNCTION admin_private.as002b2_like_escape(p_text text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog
AS $$
  SELECT replace(replace(replace(p_text, '\', '\\'), '%', '\%'), '_', '\_');
$$;
REVOKE ALL ON FUNCTION admin_private.as002b2_like_escape(text) FROM PUBLIC, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3) sha-256 helper (pgcrypto schema resolved once so the fixed search_path
--    SECURITY DEFINER RPCs below stay fully qualified; works whether pgcrypto
--    is installed in public or in the Supabase `extensions` schema)
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_schema text;
  v_digest text;
BEGIN
  SELECT n.nspname INTO v_schema
  FROM pg_catalog.pg_extension e
  JOIN pg_catalog.pg_namespace n ON n.oid = e.extnamespace
  WHERE e.extname = 'pgcrypto';
  v_digest := quote_ident(COALESCE(v_schema, 'public')) || '.digest';
  EXECUTE format(
    $fn$CREATE OR REPLACE FUNCTION admin_private.as002b2_sha256(p_text text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog
AS $body$
  SELECT encode(%s(p_text::text, 'sha256'), 'hex');
$body$;$fn$,
    v_digest
  );
END $$;
REVOKE ALL ON FUNCTION admin_private.as002b2_sha256(text) FROM PUBLIC, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4) Schema: service centers and center membership (+ append-only events)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.service_centers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  governorate text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.service_center_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  service_center_id uuid NOT NULL REFERENCES public.service_centers(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'active'
    CONSTRAINT service_center_memberships_status_chk CHECK (status IN ('active', 'revoked')),
  granted_by uuid REFERENCES public.profiles(id),
  granted_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  revoked_by uuid REFERENCES public.profiles(id),
  CONSTRAINT service_center_memberships_profile_center_uniq UNIQUE (service_center_id, profile_id)
);

CREATE INDEX IF NOT EXISTS idx_service_center_memberships_profile_active
  ON public.service_center_memberships (profile_id) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_service_center_memberships_center_active
  ON public.service_center_memberships (service_center_id) WHERE status = 'active';

-- Append-only membership grant/revoke history (actor, center, target, timestamp).
CREATE TABLE IF NOT EXISTS public.service_center_membership_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  service_center_id uuid NOT NULL REFERENCES public.service_centers(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  actor_id uuid NOT NULL REFERENCES public.profiles(id),
  action text NOT NULL
    CONSTRAINT service_center_membership_events_action_chk CHECK (action IN ('granted', 'revoked')),
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_service_center_membership_events_center
  ON public.service_center_membership_events (service_center_id, created_at);
CREATE INDEX IF NOT EXISTS idx_service_center_membership_events_profile
  ON public.service_center_membership_events (profile_id, created_at);

-- ---------------------------------------------------------------------------
-- 5) Schema: service customer parties (account-free)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.service_customer_parties (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  service_center_id uuid NOT NULL REFERENCES public.service_centers(id) ON DELETE CASCADE,
  customer_type text NOT NULL
    CONSTRAINT service_customer_parties_type_chk CHECK (customer_type IN ('individual', 'company')),
  display_name text NOT NULL,
  phone text,
  phone_normalized text,
  email text,
  governorate text,
  contact_consent text NOT NULL DEFAULT 'unknown'
    CONSTRAINT service_customer_parties_consent_chk CHECK (contact_consent IN ('unknown', 'granted', 'declined')),
  created_by_employee_id uuid NOT NULL REFERENCES public.profiles(id),
  revision integer NOT NULL DEFAULT 1
    CONSTRAINT service_customer_parties_revision_chk CHECK (revision >= 1),
  creation_idempotency_key text,
  creation_payload_hash text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Actor-scoped durable idempotency: different employees reusing the same key
-- stay independent; the same employee reusing a key with a changed payload is
-- rejected by hash comparison.
CREATE UNIQUE INDEX IF NOT EXISTS idx_service_customer_parties_creation_idempotency
  ON public.service_customer_parties (created_by_employee_id, creation_idempotency_key)
  WHERE creation_idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_service_customer_parties_center_phone
  ON public.service_customer_parties (service_center_id, phone_normalized)
  WHERE phone_normalized IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_service_customer_parties_center_name
  ON public.service_customer_parties (service_center_id, display_name);

-- ---------------------------------------------------------------------------
-- 6) Schema: customer party audit (creation + corrections)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.service_customer_party_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  party_id uuid NOT NULL REFERENCES public.service_customer_parties(id) ON DELETE CASCADE,
  service_center_id uuid NOT NULL REFERENCES public.service_centers(id),
  actor_id uuid NOT NULL REFERENCES public.profiles(id),
  actor_role text NOT NULL,
  action text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_service_customer_party_audit_party
  ON public.service_customer_party_audit (party_id, created_at);
CREATE INDEX IF NOT EXISTS idx_service_customer_party_audit_center
  ON public.service_customer_party_audit (service_center_id, created_at);

-- ---------------------------------------------------------------------------
-- 7) RLS + least privilege (no direct client or service-role access)
-- ---------------------------------------------------------------------------
ALTER TABLE public.service_centers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_center_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_center_membership_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_customer_parties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_customer_party_audit ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.service_centers FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON public.service_center_memberships FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON public.service_center_membership_events FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON public.service_customer_parties FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON public.service_customer_party_audit FROM PUBLIC, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 8) Centralized authorization helpers (SECURITY DEFINER)
--    as002b2_actor_role(): authenticates the session and returns the caller's
--    authoritative profile role, enforcing the directory role allow-list.
--    as002b2_has_center_access(center): single predicate — an active membership
--    in an ACTIVE center. as002b2_assert_center_access(center) composes both
--    and raises on failure, returning the role for audit.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION admin_private.as002b2_actor_role()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid uuid := NULLIF(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid);
  v_role text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF COALESCE((auth.jwt() ->> 'is_anonymous')::boolean, false) THEN
    RAISE EXCEPTION 'Anonymous authentication is not permitted' USING ERRCODE = '42501';
  END IF;

  SELECT p.role::text INTO v_role FROM public.profiles p WHERE p.id = v_uid;
  IF v_role IS NULL THEN
    RAISE EXCEPTION 'Unknown actor' USING ERRCODE = '42501';
  END IF;

  IF v_role NOT IN ('admin', 'sales_rep', 'support') THEN
    RAISE EXCEPTION 'Role not permitted for the service customer directory' USING ERRCODE = '42501';
  END IF;

  RETURN v_role;
END;
$$;
REVOKE ALL ON FUNCTION admin_private.as002b2_actor_role() FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.as002b2_has_center_access(p_center_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.service_center_memberships m
    JOIN public.service_centers c ON c.id = m.service_center_id
    WHERE m.profile_id = NULLIF(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid)
      AND m.service_center_id = p_center_id
      AND m.status = 'active'
      AND c.is_active = true
  );
$$;
REVOKE ALL ON FUNCTION admin_private.as002b2_has_center_access(uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.as002b2_assert_center_access(p_center_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_role text;
BEGIN
  v_role := admin_private.as002b2_actor_role();

  IF p_center_id IS NULL THEN
    RAISE EXCEPTION 'Service center is required' USING ERRCODE = '22023';
  END IF;

  IF NOT admin_private.as002b2_has_center_access(p_center_id) THEN
    RAISE EXCEPTION 'Employee has no active membership in an active service center'
      USING ERRCODE = '42501';
  END IF;

  RETURN v_role;
END;
$$;
REVOKE ALL ON FUNCTION admin_private.as002b2_assert_center_access(uuid) FROM PUBLIC, anon, authenticated, service_role;

-- Party projection helper (used by every RPC below for a consistent contract).
CREATE OR REPLACE FUNCTION admin_private.as002b2_party_json(p public.service_customer_parties)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = pg_catalog, public
AS $$
  SELECT jsonb_build_object(
    'id', p.id,
    'service_center_id', p.service_center_id,
    'customer_type', p.customer_type,
    'display_name', p.display_name,
    'phone', p.phone,
    'phone_normalized', p.phone_normalized,
    'email', p.email,
    'governorate', p.governorate,
    'contact_consent', p.contact_consent,
    'revision', p.revision,
    'created_by_employee_id', p.created_by_employee_id,
    'created_at', p.created_at,
    'updated_at', p.updated_at
  );
$$;
REVOKE ALL ON FUNCTION admin_private.as002b2_party_json(public.service_customer_parties) FROM PUBLIC, anon, authenticated, service_role;

-- Serialize duplicate detection + registration/correction on (center, phone)
-- and (center, normalized name). Advisory xact locks are acquired in a
-- consistent (sorted) order to avoid deadlocks and are auto-released at
-- commit/rollback.
CREATE OR REPLACE FUNCTION admin_private.as002b2_acquire_duplicate_locks(
  p_center_id uuid,
  p_norm_phone text,
  p_norm_name text
)
RETURNS void
LANGUAGE plpgsql
VOLATILE
SET search_path = pg_catalog
AS $$
DECLARE
  v_a bigint;
  v_b bigint;
  v_tmp bigint;
BEGIN
  v_a := hashtextextended('as002b2:phone:' || p_center_id::text || ':' || COALESCE(p_norm_phone, ''), 0);
  v_b := hashtextextended('as002b2:name:' || p_center_id::text || ':' || COALESCE(p_norm_name, ''), 0);
  IF v_a > v_b THEN
    v_tmp := v_a; v_a := v_b; v_b := v_tmp;
  END IF;
  PERFORM pg_advisory_xact_lock(v_a);
  IF v_b <> v_a THEN
    PERFORM pg_advisory_xact_lock(v_b);
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION admin_private.as002b2_acquire_duplicate_locks(uuid, text, text) FROM PUBLIC, anon, authenticated, service_role;

-- Canonicalize a matching-party-id set: dedupe + sort, empty when NULL.
CREATE OR REPLACE FUNCTION admin_private.as002b2_canonical_ids(p_ids uuid[])
RETURNS uuid[]
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog
AS $$
  SELECT COALESCE(
    ARRAY(SELECT x FROM unnest(COALESCE(p_ids, ARRAY[]::uuid[])) AS x GROUP BY x ORDER BY x),
    ARRAY[]::uuid[]
  );
$$;
REVOKE ALL ON FUNCTION admin_private.as002b2_canonical_ids(uuid[]) FROM PUBLIC, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 9) RPC: list employee-authorized service centers
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.list_employee_service_centers()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid uuid := NULLIF(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid);
  v_role text;
  v_result jsonb;
BEGIN
  v_role := admin_private.as002b2_actor_role();

  SELECT jsonb_build_object(
    'centers', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', c.id,
        'name', c.name,
        'slug', c.slug,
        'governorate', c.governorate,
        'is_active', c.is_active
      ) ORDER BY c.name)
      FROM public.service_centers c
      JOIN public.service_center_memberships m
        ON m.service_center_id = c.id
       AND m.profile_id = v_uid
       AND m.status = 'active'
      WHERE c.is_active = true
    ), '[]'::jsonb)
  ) INTO v_result;

  RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION public.list_employee_service_centers() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.list_employee_service_centers() TO authenticated;

-- ---------------------------------------------------------------------------
-- 10) RPC: search service customer parties (authorized center only)
--      deterministic ordering + LIMIT before JSON aggregation; hard cap;
--      wildcard-safe literal matching; normalized phone lookup.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.search_service_customer_parties(
  p_center_id uuid,
  p_query text DEFAULT NULL,
  p_phone text DEFAULT NULL,
  p_customer_type text DEFAULT NULL,
  p_limit integer DEFAULT 20
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_role text;
  v_norm_phone text;
  v_norm_phone_digits text;
  v_query text;
  v_query_esc text;
  v_query_norm text;
  v_query_digits text;
  v_result jsonb;
BEGIN
  v_role := admin_private.as002b2_assert_center_access(p_center_id);

  v_norm_phone := admin_private.as002b2_normalize_phone(p_phone);
  v_norm_phone_digits := NULLIF(regexp_replace(COALESCE(v_norm_phone, ''), '[^0-9]', '', 'g'), '');

  v_query := NULLIF(btrim(COALESCE(p_query, '')), '');
  v_query_esc := NULLIF(admin_private.as002b2_like_escape(v_query), '');
  -- Only treat the free-text query as a phone when it is phone-like (>= 7 digits).
  -- Arabic-Indic / Eastern Arabic-Indic digits are translated to ASCII FIRST so
  -- they count toward the phone-like guard. A name with a few ASCII digits
  -- (e.g. "Ahmed_100") is not misread as a phone.
  v_query_digits := NULLIF(regexp_replace(
    admin_private.as002b2_translate_arabic_digits(COALESCE(v_query, '')), '[^0-9]', '', 'g'
  ), '');
  v_query_norm := NULL;
  IF length(COALESCE(v_query_digits, '')) >= 7 THEN
    v_query_norm := admin_private.as002b2_normalize_phone(v_query);
  ELSE
    -- Not phone-like: do not match phone_normalized at all.
    v_query_digits := NULL;
  END IF;

  IF p_limit IS NULL OR p_limit < 1 THEN p_limit := 20; END IF;
  IF p_limit > 100 THEN p_limit := 100; END IF;

  SELECT jsonb_build_object(
    'parties', COALESCE((
      SELECT jsonb_agg(x.party ORDER BY x.updated_at DESC, x.id)
      FROM (
        SELECT admin_private.as002b2_party_json(p) AS party, p.updated_at, p.id
        FROM public.service_customer_parties p
        WHERE p.service_center_id = p_center_id
          AND (
            (v_query_esc IS NOT NULL AND (
              p.display_name ILIKE '%' || v_query_esc || '%' ESCAPE '\'
              OR p.phone ILIKE '%' || v_query_esc || '%' ESCAPE '\'
              OR p.email ILIKE '%' || v_query_esc || '%' ESCAPE '\'
            ))
            OR (v_query_norm IS NOT NULL AND p.phone_normalized = v_query_norm)
            OR (v_query_digits IS NOT NULL AND p.phone_normalized LIKE '%' || v_query_digits || '%')
            OR (v_norm_phone IS NOT NULL AND p.phone_normalized = v_norm_phone)
            OR (v_norm_phone_digits IS NOT NULL AND p.phone_normalized LIKE '%' || v_norm_phone_digits || '%')
          )
          AND (p_customer_type IS NULL OR p.customer_type = p_customer_type)
        ORDER BY p.updated_at DESC, p.id
        LIMIT p_limit
      ) x
    ), '[]'::jsonb)
  ) INTO v_result;

  RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION public.search_service_customer_parties(uuid, text, text, text, integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.search_service_customer_parties(uuid, text, text, text, integer) TO authenticated;

-- ---------------------------------------------------------------------------
-- 11) RPC: register service customer party
--      - stable actor-scoped idempotency key
--      - identical retry returns the original party
--      - changed payload with the same key is rejected
--      - concurrent identical retries create one record
--      - duplicate detection + registration atomic via advisory xact locks
--      - duplicate confirmation is bound to the exact matching-id set
--      - customer record + creation audit commit atomically
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.register_service_customer_party(
  uuid, text, text, text, text, text, text, text, boolean, text
);
CREATE OR REPLACE FUNCTION public.register_service_customer_party(
  p_center_id uuid,
  p_customer_type text,
  p_display_name text,
  p_phone text DEFAULT NULL,
  p_email text DEFAULT NULL,
  p_governorate text DEFAULT NULL,
  p_contact_consent text DEFAULT 'unknown',
  p_idempotency_key text DEFAULT NULL,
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
  v_customer_type text;
  v_display_name text;
  v_email text;
  v_governorate text;
  v_contact_consent text;
  v_phone text;
  v_norm_phone text;
  v_norm_name text;
  v_key text;
  v_payload jsonb;
  v_hash text;
  v_existing public.service_customer_parties%ROWTYPE;
  v_party public.service_customer_parties%ROWTYPE;
  v_matched uuid[];
  v_confirmed uuid[];
  v_current uuid[];
BEGIN
  v_role := admin_private.as002b2_assert_center_access(p_center_id);

  -- Validate required fields.
  v_display_name := btrim(COALESCE(p_display_name, ''));
  IF v_display_name = '' THEN
    RAISE EXCEPTION 'Customer name is required' USING ERRCODE = '22023';
  END IF;
  IF length(v_display_name) > 300 THEN
    RAISE EXCEPTION 'Customer name must be 300 characters or fewer' USING ERRCODE = '22023';
  END IF;

  v_customer_type := lower(btrim(COALESCE(p_customer_type, '')));
  IF v_customer_type NOT IN ('individual', 'company') THEN
    RAISE EXCEPTION 'Customer type must be individual or company' USING ERRCODE = '22023';
  END IF;

  v_contact_consent := lower(btrim(COALESCE(NULLIF(p_contact_consent, ''), 'unknown')));
  IF v_contact_consent NOT IN ('unknown', 'granted', 'declined') THEN
    RAISE EXCEPTION 'Invalid contact consent' USING ERRCODE = '22023';
  END IF;

  v_phone := NULLIF(btrim(COALESCE(p_phone, '')), '');
  v_norm_phone := admin_private.as002b2_normalize_phone(v_phone);
  v_norm_name := admin_private.as002b2_normalize_name(v_display_name);
  v_email := NULLIF(btrim(COALESCE(p_email, '')), '');
  v_governorate := NULLIF(btrim(COALESCE(p_governorate, '')), '');

  v_key := NULLIF(btrim(COALESCE(p_idempotency_key, '')), '');
  IF v_key IS NULL THEN
    RAISE EXCEPTION 'Idempotency key is required' USING ERRCODE = '22023';
  END IF;

  -- Canonical request fingerprint over every persisted field.
  v_payload := jsonb_build_object(
    'service_center_id', p_center_id,
    'customer_type', v_customer_type,
    'display_name', v_display_name,
    'phone', v_phone,
    'phone_normalized', v_norm_phone,
    'email', v_email,
    'governorate', v_governorate,
    'contact_consent', v_contact_consent
  );
  v_hash := admin_private.as002b2_sha256(v_payload::text);

  -- Serialize duplicate detection + registration on (center, phone) and
  -- (center, name) so concurrent independent requests cannot both pass the
  -- duplicate check and insert silently.
  PERFORM admin_private.as002b2_acquire_duplicate_locks(p_center_id, v_norm_phone, v_norm_name);

  -- Idempotency fast path (actor-scoped), re-checked under the lock.
  SELECT * INTO v_existing
  FROM public.service_customer_parties sp
  WHERE sp.created_by_employee_id = v_uid AND sp.creation_idempotency_key = v_key;
  IF FOUND THEN
    IF v_existing.creation_payload_hash IS DISTINCT FROM v_hash THEN
      RAISE EXCEPTION 'Idempotency key reused with a different payload' USING ERRCODE = '23505';
    END IF;
    RETURN admin_private.as002b2_party_json(v_existing);
  END IF;

  -- Duplicate detection (advisory; shared phone or name is NOT identity),
  -- evaluated against the current candidates under the lock.
  SELECT array_agg(p.id) INTO v_matched
  FROM public.service_customer_parties p
  WHERE p.service_center_id = p_center_id
    AND (
      (v_norm_phone IS NOT NULL AND p.phone_normalized = v_norm_phone)
      OR admin_private.as002b2_normalize_name(p.display_name) = v_norm_name
    );

  -- Server-authoritative match-set binding: the caller's canonicalized
  -- confirmed set must equal the canonicalized current matching set exactly
  -- (including a previously nonempty confirmed set that has since become empty).
  v_confirmed := admin_private.as002b2_canonical_ids(p_confirmed_match_ids);
  v_current := admin_private.as002b2_canonical_ids(v_matched);

  IF v_confirmed <> v_current THEN
    RAISE EXCEPTION 'Possible duplicate customer parties require confirmation'
      USING ERRCODE = '23505', DETAIL = 'duplicate_match_requires_confirmation',
            HINT = COALESCE(array_to_string(v_current, ','), '');
  END IF;

  IF v_current <> ARRAY[]::uuid[] THEN
    IF NULLIF(btrim(COALESCE(p_duplicate_reason, '')), '') IS NULL THEN
      RAISE EXCEPTION 'A duplicate reason is required when confirming a separate matching party'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  -- Insert (atomic with audit). Concurrent identical retries serialize on the
  -- partial unique index and resolve to the original row.
  BEGIN
    INSERT INTO public.service_customer_parties (
      service_center_id, customer_type, display_name, phone, phone_normalized,
      email, governorate, contact_consent, created_by_employee_id, revision,
      creation_idempotency_key, creation_payload_hash
    ) VALUES (
      p_center_id, v_customer_type, v_display_name, v_phone, v_norm_phone,
      v_email, v_governorate, v_contact_consent, v_uid, 1,
      v_key, v_hash
    )
    RETURNING * INTO v_party;
  EXCEPTION WHEN unique_violation THEN
    SELECT * INTO v_existing
    FROM public.service_customer_parties sp
    WHERE sp.created_by_employee_id = v_uid AND sp.creation_idempotency_key = v_key;
    IF NOT FOUND THEN
      RAISE;
    END IF;
    IF v_existing.creation_payload_hash IS DISTINCT FROM v_hash THEN
      RAISE EXCEPTION 'Idempotency key reused with a different payload' USING ERRCODE = '23505';
    END IF;
    RETURN admin_private.as002b2_party_json(v_existing);
  END;

  -- Creation audit (actual actor, never a client-supplied identity).
  INSERT INTO public.service_customer_party_audit (
    party_id, service_center_id, actor_id, actor_role, action, details
  ) VALUES (
    v_party.id, p_center_id, v_uid, v_role, 'party_created',
    jsonb_build_object(
      'idempotency_key', v_key,
      'payload_hash', v_hash,
      'customer_type', v_customer_type,
      'revision', v_party.revision,
      'confirmed_match_ids', to_jsonb(v_current)
    )
  );

  IF v_current <> ARRAY[]::uuid[] THEN
    INSERT INTO public.service_customer_party_audit (
      party_id, service_center_id, actor_id, actor_role, action, details
    ) VALUES (
      v_party.id, p_center_id, v_uid, v_role, 'duplicate_confirmed',
      jsonb_build_object(
        'reason', btrim(p_duplicate_reason),
        'matched_party_ids', to_jsonb(v_current)
      )
    );
  END IF;

  RETURN admin_private.as002b2_party_json(v_party);
END;
$$;
REVOKE ALL ON FUNCTION public.register_service_customer_party(
  uuid, text, text, text, text, text, text, text, uuid[], text
) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.register_service_customer_party(
  uuid, text, text, text, text, text, text, text, uuid[], text
) TO authenticated;

-- ---------------------------------------------------------------------------
-- 12) RPC: retrieve authorized customer party (center-scoped, no disclosure)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_service_customer_party(p_party_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_role text;
  v_party public.service_customer_parties%ROWTYPE;
BEGIN
  v_role := admin_private.as002b2_actor_role();

  -- Only reveal the party when the caller holds an active membership in its
  -- active center; otherwise report "not found" (no existence disclosure).
  SELECT * INTO v_party
  FROM public.service_customer_parties p
  WHERE p.id = p_party_id
    AND admin_private.as002b2_has_center_access(p.service_center_id);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Customer party not found' USING ERRCODE = 'P0002';
  END IF;

  RETURN admin_private.as002b2_party_json(v_party);
END;
$$;
REVOKE ALL ON FUNCTION public.get_service_customer_party(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_service_customer_party(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 13) RPC: correct customer party with revision checking and duplicate guard
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.correct_service_customer_party(
  uuid, integer, text, text, text, text, text, text, text, boolean, text
);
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
      USING ERRCODE = '40001', DETAIL = 'stale_revision',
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

-- ---------------------------------------------------------------------------
-- 14) Admin RPCs: bootstrap the pilot center and manage memberships
--     (separately authorized; never auto-grant membership to existing staff;
--     append-only grant/revoke events)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_create_service_center(
  p_name text,
  p_slug text,
  p_governorate text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid uuid := NULLIF(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid);
  v_role text;
  v_center public.service_centers%ROWTYPE;
BEGIN
  v_role := admin_private.as002b2_actor_role();
  IF v_role IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'Only admin may create service centers' USING ERRCODE = '42501';
  END IF;

  IF NULLIF(btrim(p_name), '') IS NULL OR NULLIF(btrim(p_slug), '') IS NULL THEN
    RAISE EXCEPTION 'Center name and slug are required' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.service_centers (name, slug, governorate)
  VALUES (btrim(p_name), lower(btrim(p_slug)), NULLIF(btrim(COALESCE(p_governorate, '')), ''))
  RETURNING * INTO v_center;

  RETURN jsonb_build_object(
    'id', v_center.id, 'name', v_center.name, 'slug', v_center.slug,
    'governorate', v_center.governorate, 'is_active', v_center.is_active
  );
END;
$$;
REVOKE ALL ON FUNCTION public.admin_create_service_center(text, text, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_create_service_center(text, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_provision_service_center_membership(
  p_center_id uuid,
  p_profile_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid uuid := NULLIF(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid);
  v_role text;
  v_target_role text;
  v_m public.service_center_memberships%ROWTYPE;
  v_existing public.service_center_memberships%ROWTYPE;
BEGIN
  v_role := admin_private.as002b2_actor_role();
  IF v_role IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'Only admin may provision memberships' USING ERRCODE = '42501';
  END IF;

  IF p_center_id IS NULL OR p_profile_id IS NULL THEN
    RAISE EXCEPTION 'Center and profile are required' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.service_centers WHERE id = p_center_id AND is_active = true) THEN
    RAISE EXCEPTION 'Active service center not found' USING ERRCODE = 'P0002';
  END IF;
  SELECT p.role::text INTO v_target_role FROM public.profiles p WHERE p.id = p_profile_id;
  IF v_target_role IS NULL THEN
    RAISE EXCEPTION 'Profile not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_target_role NOT IN ('admin', 'sales_rep', 'support') THEN
    RAISE EXCEPTION 'Only admin/sales_rep/support profiles may hold center membership'
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_existing FROM public.service_center_memberships
  WHERE service_center_id = p_center_id AND profile_id = p_profile_id
  FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO public.service_center_memberships (
      service_center_id, profile_id, status, granted_by, granted_at
    ) VALUES (p_center_id, p_profile_id, 'active', v_uid, now())
    RETURNING * INTO v_m;
  ELSE
    UPDATE public.service_center_memberships
    SET status = 'active', granted_by = v_uid, granted_at = now(),
        revoked_at = NULL, revoked_by = NULL
    WHERE id = v_existing.id
    RETURNING * INTO v_m;
  END IF;

  INSERT INTO public.service_center_membership_events (
    service_center_id, profile_id, actor_id, action, details
  ) VALUES (
    p_center_id, p_profile_id, v_uid, 'granted',
    jsonb_build_object('membership_id', v_m.id)
  );

  RETURN jsonb_build_object(
    'id', v_m.id, 'service_center_id', v_m.service_center_id,
    'profile_id', v_m.profile_id, 'status', v_m.status
  );
END;
$$;
REVOKE ALL ON FUNCTION public.admin_provision_service_center_membership(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_provision_service_center_membership(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_revoke_service_center_membership(
  p_center_id uuid,
  p_profile_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid uuid := NULLIF(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid);
  v_role text;
  v_m public.service_center_memberships%ROWTYPE;
BEGIN
  v_role := admin_private.as002b2_actor_role();
  IF v_role IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'Only admin may revoke memberships' USING ERRCODE = '42501';
  END IF;

  IF p_center_id IS NULL OR p_profile_id IS NULL THEN
    RAISE EXCEPTION 'Center and profile are required' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_m FROM public.service_center_memberships
  WHERE service_center_id = p_center_id AND profile_id = p_profile_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Membership not found' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.service_center_memberships
  SET status = 'revoked', revoked_at = now(), revoked_by = v_uid
  WHERE id = v_m.id
  RETURNING * INTO v_m;

  INSERT INTO public.service_center_membership_events (
    service_center_id, profile_id, actor_id, action, details
  ) VALUES (
    p_center_id, p_profile_id, v_uid, 'revoked',
    jsonb_build_object('membership_id', v_m.id)
  );

  RETURN jsonb_build_object(
    'id', v_m.id, 'service_center_id', v_m.service_center_id,
    'profile_id', v_m.profile_id, 'status', v_m.status
  );
END;
$$;
REVOKE ALL ON FUNCTION public.admin_revoke_service_center_membership(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_revoke_service_center_membership(uuid, uuid) TO authenticated;

COMMIT;
