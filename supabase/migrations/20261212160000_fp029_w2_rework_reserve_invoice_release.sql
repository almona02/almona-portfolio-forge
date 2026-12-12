-- FP-029 W2 rework:
-- 1) reserve_fabricator_material derives availability server-side (no client metres).
-- 2) create_invoice_from_order returns {invoice_id, reused}.
-- 3) Partial unique on active position releases so supersede is real.

BEGIN;

-- Authoritative stock pool for profile metres (server-derived availability).
CREATE TABLE IF NOT EXISTS public.fabricator_profile_stock_availability (
  profile_id TEXT PRIMARY KEY,
  metres_available NUMERIC(12, 3) NOT NULL CHECK (metres_available >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID REFERENCES auth.users(id)
);

ALTER TABLE public.fabricator_profile_stock_availability ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS fabricator_profile_stock_availability_select ON public.fabricator_profile_stock_availability;
CREATE POLICY fabricator_profile_stock_availability_select
  ON public.fabricator_profile_stock_availability
  FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS fabricator_profile_stock_availability_write ON public.fabricator_profile_stock_availability;
CREATE POLICY fabricator_profile_stock_availability_write
  ON public.fabricator_profile_stock_availability
  FOR ALL TO authenticated
  USING (updated_by = auth.uid())
  WITH CHECK (updated_by = auth.uid());

COMMENT ON TABLE public.fabricator_profile_stock_availability IS
  'FP-029 W2: server-side metres pool for reserve_fabricator_material. Clients must not supply availability.';

-- Drop old trusted-caller signature.
DROP FUNCTION IF EXISTS public.reserve_fabricator_material(TEXT, NUMERIC, NUMERIC, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.reserve_fabricator_material(
  p_profile_id TEXT,
  p_metres NUMERIC,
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
  v_available NUMERIC;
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

  SELECT metres_available INTO v_available
  FROM public.fabricator_profile_stock_availability
  WHERE profile_id = trim(p_profile_id)
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'profile stock availability missing for % — declare server-side pool first',
      trim(p_profile_id);
  END IF;

  SELECT coalesce(sum(metres), 0) INTO v_reserved
  FROM public.fabricator_material_reservations
  WHERE profile_id = trim(p_profile_id);

  IF v_reserved + p_metres > v_available THEN
    RAISE EXCEPTION 'material over-reserve rejected for profile % (reserved %, request %, available %)',
      trim(p_profile_id), v_reserved, p_metres, v_available;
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

REVOKE ALL ON FUNCTION public.reserve_fabricator_material(TEXT, NUMERIC, TEXT, TEXT)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reserve_fabricator_material(TEXT, NUMERIC, TEXT, TEXT)
  TO authenticated;

COMMENT ON FUNCTION public.reserve_fabricator_material(TEXT, NUMERIC, TEXT, TEXT) IS
  'FP-029 W2: availability is read from fabricator_profile_stock_availability (server-side). Clients do not supply metres_available.';

-- Invoice RPC: return reused flag.
DROP FUNCTION IF EXISTS public.create_invoice_from_order(uuid, uuid, text, timestamptz);

CREATE FUNCTION public.create_invoice_from_order(
  p_order_id uuid,
  p_customer_id uuid,
  p_invoice_number text,
  p_due_date timestamptz DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_order public.orders;
  v_existing public.invoices;
  v_id uuid;
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'authentication required' USING ERRCODE='42501'; END IF;
  SELECT * INTO v_order FROM public.orders WHERE id=p_order_id AND user_id=v_uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'order unavailable' USING ERRCODE='42501'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.fabricator_customers WHERE id=p_customer_id AND owner_user_id=v_uid) THEN
    RAISE EXCEPTION 'customer unavailable' USING ERRCODE='42501';
  END IF;
  SELECT * INTO v_existing FROM public.invoices WHERE order_id=p_order_id;
  IF FOUND THEN
    IF v_existing.customer_id <> p_customer_id THEN RAISE EXCEPTION 'order already invoiced to another customer'; END IF;
    RETURN jsonb_build_object('invoice_id', v_existing.id, 'reused', true);
  END IF;
  IF p_invoice_number IS NULL OR length(trim(p_invoice_number)) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'invoice number required';
  END IF;
  INSERT INTO public.invoices(owner_user_id,customer_id,order_id,invoice_number,status,currency,
    subtotal,tax_amount,discount_amount,shipping_cost,total_amount,due_date,billing_address)
  VALUES(v_uid,p_customer_id,p_order_id,trim(p_invoice_number),'sent',coalesce(v_order.currency,'EGP'),
    v_order.subtotal,coalesce(v_order.tax_amount,0),coalesce(v_order.discount_amount,0),
    coalesce(v_order.shipping_cost,0),v_order.total_amount,p_due_date,v_order.billing_address)
  RETURNING id INTO v_id;
  RETURN jsonb_build_object('invoice_id', v_id, 'reused', false);
END;
$function$;

REVOKE ALL ON FUNCTION public.create_invoice_from_order(uuid,uuid,text,timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_invoice_from_order(uuid,uuid,text,timestamptz) TO authenticated;

-- Active-only uniqueness for position releases (supersede then optional re-freeze).
ALTER TABLE public.fabricator_position_releases
  DROP CONSTRAINT IF EXISTS fabricator_position_releases_position_id_position_source_revision_key;

DROP INDEX IF EXISTS fabricator_position_releases_position_id_position_source_revision_key;

CREATE UNIQUE INDEX IF NOT EXISTS uq_fabricator_position_releases_active
  ON public.fabricator_position_releases (position_id, position_source, revision)
  WHERE superseded_at IS NULL;

-- Align release RPC conflict target with partial unique index.
CREATE OR REPLACE FUNCTION public.release_fabricator_position(
  p_project_id UUID,
  p_position_id UUID,
  p_position_source TEXT,
  p_revision BIGINT,
  p_bom_fingerprint TEXT,
  p_stock_fingerprint TEXT,
  p_optimization_fingerprint TEXT,
  p_bom_hash TEXT,
  p_piece_ledger_hash TEXT,
  p_catalogue_version TEXT,
  p_rule_version TEXT,
  p_settings_provenance JSONB,
  p_price_revision BIGINT,
  p_price_as_of TIMESTAMPTZ,
  p_price_snapshot_hash TEXT,
  p_controller_version TEXT,
  p_postprocessor_version TEXT,
  p_validation_evidence JSONB,
  p_release_payload JSONB,
  p_idempotency_key TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_id UUID;
  v_existing UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_revision IS NULL OR p_revision < 1 THEN
    RAISE EXCEPTION 'positive revision required';
  END IF;
  IF coalesce(length(trim(p_bom_hash)), 0) < 16 THEN
    RAISE EXCEPTION 'bom_hash required';
  END IF;
  IF coalesce(length(trim(p_piece_ledger_hash)), 0) < 16 THEN
    RAISE EXCEPTION 'piece_ledger_hash required';
  END IF;
  IF coalesce(length(trim(p_catalogue_version)), 0) < 1 THEN
    RAISE EXCEPTION 'catalogue_version required';
  END IF;
  IF coalesce(length(trim(p_rule_version)), 0) < 1 THEN
    RAISE EXCEPTION 'rule_version required';
  END IF;
  IF p_idempotency_key IS NULL OR length(trim(p_idempotency_key)) < 8 THEN
    RAISE EXCEPTION 'idempotency key required';
  END IF;

  SELECT id INTO v_existing
  FROM public.fabricator_position_releases
  WHERE position_id = p_position_id
    AND position_source = p_position_source
    AND revision = p_revision
    AND superseded_at IS NULL;

  IF v_existing IS NOT NULL THEN
    RETURN v_existing;
  END IF;

  INSERT INTO public.fabricator_position_releases (
    owner_user_id, project_id, position_id, position_source, revision,
    idempotency_key, bom_fingerprint, stock_fingerprint, optimization_fingerprint,
    bom_hash, piece_ledger_hash, catalogue_version, rule_version,
    settings_provenance, price_revision, price_as_of, price_snapshot_hash,
    controller_version, postprocessor_version, validation_evidence,
    approved_by, release_payload
  ) VALUES (
    v_uid, p_project_id, p_position_id, p_position_source, p_revision,
    trim(p_idempotency_key), p_bom_fingerprint, p_stock_fingerprint, p_optimization_fingerprint,
    trim(p_bom_hash), trim(p_piece_ledger_hash), trim(p_catalogue_version), trim(p_rule_version),
    coalesce(p_settings_provenance, '{}'::jsonb), p_price_revision, p_price_as_of, p_price_snapshot_hash,
    p_controller_version, p_postprocessor_version, coalesce(p_validation_evidence, '{}'::jsonb),
    v_uid, coalesce(p_release_payload, '{}'::jsonb)
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

COMMIT;
