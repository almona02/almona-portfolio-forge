-- FP-029 W2: drop leftover full unique indexes on (position_id, position_source, revision)
-- so re-release after supersede can create a new active row. Active-only uniqueness
-- remains via uq_fabricator_position_releases_active.

BEGIN;

ALTER TABLE public.fabricator_position_releases
  DROP CONSTRAINT IF EXISTS fabricator_position_releases_position_id_position_source_re_key;

DROP INDEX IF EXISTS public.fabricator_position_releases_position_id_position_source_re_key;
DROP INDEX IF EXISTS public.fabricator_position_releases_position_rev_uidx;
DROP INDEX IF EXISTS public.fabricator_position_releases_position_id_position_source_revision_key;

-- Ensure active-only uniqueness exists.
CREATE UNIQUE INDEX IF NOT EXISTS uq_fabricator_position_releases_active
  ON public.fabricator_position_releases (position_id, position_source, revision)
  WHERE superseded_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_fabricator_position_releases_idempotency_active
  ON public.fabricator_position_releases (idempotency_key)
  WHERE superseded_at IS NULL;

COMMIT;
