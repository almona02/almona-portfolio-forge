-- FP-029 W2 residual: concurrent release collapses onto existing active row.
-- ON CONFLICT against partial unique uq_fabricator_position_releases_active
-- then re-SELECT the winner id (no unique-violation leak to clients).

BEGIN;

-- Drop leftover full uniques so supersede → re-release can insert a new active row.
ALTER TABLE public.fabricator_position_releases
  DROP CONSTRAINT IF EXISTS fabricator_position_releases_position_id_position_source_re_key;
DROP INDEX IF EXISTS public.fabricator_position_releases_position_id_position_source_re_key;
DROP INDEX IF EXISTS public.fabricator_position_releases_position_rev_uidx;

-- Allow the same logical release key after supersede (active-only uniqueness).
DROP INDEX IF EXISTS idx_fabricator_position_releases_idempotency;
CREATE UNIQUE INDEX IF NOT EXISTS idx_fabricator_position_releases_idempotency_active
  ON public.fabricator_position_releases (idempotency_key)
  WHERE superseded_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_fabricator_position_releases_active
  ON public.fabricator_position_releases (position_id, position_source, revision)
  WHERE superseded_at IS NULL;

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
  ON CONFLICT (position_id, position_source, revision) WHERE superseded_at IS NULL
  DO NOTHING
  RETURNING id INTO v_id;

  IF v_id IS NULL THEN
    SELECT id INTO v_id
    FROM public.fabricator_position_releases
    WHERE position_id = p_position_id
      AND position_source = p_position_source
      AND revision = p_revision
      AND superseded_at IS NULL;
  END IF;

  IF v_id IS NULL THEN
    RAISE EXCEPTION 'release freeze race unresolved';
  END IF;

  RETURN v_id;
END;
$$;

COMMIT;
