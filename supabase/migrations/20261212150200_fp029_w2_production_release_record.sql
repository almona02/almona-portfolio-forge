-- FP-029 W2-E: immutable production release record bindings + server write path.
-- Extends fabricator_position_releases with catalogue/rule/settings/BOM hash /
-- piece ledger / price snapshot / controller / validation / approver.
-- Design/settings change invalidation via supersede RPC.

BEGIN;

ALTER TABLE public.fabricator_position_releases
  ADD COLUMN IF NOT EXISTS bom_hash TEXT,
  ADD COLUMN IF NOT EXISTS piece_ledger_hash TEXT,
  ADD COLUMN IF NOT EXISTS catalogue_version TEXT,
  ADD COLUMN IF NOT EXISTS rule_version TEXT,
  ADD COLUMN IF NOT EXISTS settings_provenance JSONB,
  ADD COLUMN IF NOT EXISTS price_revision BIGINT,
  ADD COLUMN IF NOT EXISTS price_as_of TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS price_snapshot_hash TEXT,
  ADD COLUMN IF NOT EXISTS controller_version TEXT,
  ADD COLUMN IF NOT EXISTS postprocessor_version TEXT,
  ADD COLUMN IF NOT EXISTS validation_evidence JSONB,
  ADD COLUMN IF NOT EXISTS approved_by UUID REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS superseded_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS supersede_reason TEXT;

-- Immutability: block UPDATE/DELETE of active (non-superseded) release rows.
CREATE OR REPLACE FUNCTION public.fabricator_position_releases_immutable()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'production release records are immutable';
  END IF;
  IF OLD.superseded_at IS NULL
     AND (
       NEW.bom_fingerprint IS DISTINCT FROM OLD.bom_fingerprint
       OR NEW.stock_fingerprint IS DISTINCT FROM OLD.stock_fingerprint
       OR NEW.optimization_fingerprint IS DISTINCT FROM OLD.optimization_fingerprint
       OR NEW.bom_hash IS DISTINCT FROM OLD.bom_hash
       OR NEW.piece_ledger_hash IS DISTINCT FROM OLD.piece_ledger_hash
       OR NEW.catalogue_version IS DISTINCT FROM OLD.catalogue_version
       OR NEW.rule_version IS DISTINCT FROM OLD.rule_version
       OR NEW.settings_provenance IS DISTINCT FROM OLD.settings_provenance
       OR NEW.price_revision IS DISTINCT FROM OLD.price_revision
       OR NEW.price_snapshot_hash IS DISTINCT FROM OLD.price_snapshot_hash
       OR NEW.release_payload IS DISTINCT FROM OLD.release_payload
     ) THEN
    RAISE EXCEPTION 'production release records are immutable — supersede instead';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_fabricator_position_releases_immutable ON public.fabricator_position_releases;
CREATE TRIGGER trg_fabricator_position_releases_immutable
  BEFORE UPDATE OR DELETE ON public.fabricator_position_releases
  FOR EACH ROW EXECUTE FUNCTION public.fabricator_position_releases_immutable();

-- Server write path: bind identity + hashes; approver = auth.uid().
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
  ON CONFLICT (position_id, position_source, revision) DO NOTHING
  RETURNING id INTO v_id;

  IF v_id IS NULL THEN
    SELECT id INTO v_id
    FROM public.fabricator_position_releases
    WHERE position_id = p_position_id
      AND position_source = p_position_source
      AND revision = p_revision
      AND superseded_at IS NULL;
  END IF;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.release_fabricator_position(
  UUID, UUID, TEXT, BIGINT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB,
  BIGINT, TIMESTAMPTZ, TEXT, TEXT, TEXT, JSONB, JSONB, TEXT
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.release_fabricator_position(
  UUID, UUID, TEXT, BIGINT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB,
  BIGINT, TIMESTAMPTZ, TEXT, TEXT, TEXT, JSONB, JSONB, TEXT
) TO authenticated;

-- Invalidate (supersede) when design/settings change for the same revision.
CREATE OR REPLACE FUNCTION public.supersede_fabricator_position_release(
  p_position_id UUID,
  p_position_source TEXT,
  p_revision BIGINT,
  p_reason TEXT
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_count INTEGER := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'authentication required' USING ERRCODE = '42501';
  END IF;
  IF coalesce(length(trim(p_reason)), 0) < 3 THEN
    RAISE EXCEPTION 'supersede reason required';
  END IF;

  UPDATE public.fabricator_position_releases
  SET superseded_at = now(),
      supersede_reason = trim(p_reason)
  WHERE position_id = p_position_id
    AND position_source = p_position_source
    AND revision = p_revision
    AND owner_user_id = v_uid
    AND superseded_at IS NULL;

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.supersede_fabricator_position_release(UUID, TEXT, BIGINT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.supersede_fabricator_position_release(UUID, TEXT, BIGINT, TEXT) TO authenticated;

-- Prefer server RPC for inserts going forward.
REVOKE INSERT ON public.fabricator_position_releases FROM authenticated;

COMMIT;
