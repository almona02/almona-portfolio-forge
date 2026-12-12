-- FP-029 W1-A / W1-E: catalogue source documents, compatibility matrix, price
-- provenance for the two Wave 1 nominated systems (caluminium-ps, kompen_60_eco).
--
-- HONESTY RULES (Wave 1 rework):
--   * Do NOT seed fabricator_manufacturing_authority_revisions with invented
--     sawKerfMm / trimCutMm / endDeductionMm / weldMm / stockLength /
--     occurrenceAllowance / miterPolicy. CALUMINIUM PS evidence does not define
--     approved kerf/trim — manufacturing authority must stay unavailable
--     (fail closed) until a genuine admin approval exists.
--   * Wire real pack/price evidence only. Cutting formulas mark
--     pending_external_fixture.
--   * content_sha256 is either a real digest of the payload or NULL.
--   * Never stamp an arbitrary auth.users row as approver.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------------
-- Source documents (pack / price evidence pointers)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fabricator_catalogue_source_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  system_pack_id TEXT NOT NULL,
  document_kind TEXT NOT NULL CHECK (document_kind IN (
    'system_pack', 'price_list', 'compatibility', 'cutting_rule'
  )),
  title TEXT NOT NULL,
  source_uri TEXT,
  -- Real digest of the referenced payload/doc, or NULL when not hashed yet.
  content_sha256 TEXT CHECK (content_sha256 IS NULL OR length(content_sha256) = 64),
  pack_revision BIGINT CHECK (pack_revision IS NULL OR pack_revision > 0),
  price_revision BIGINT CHECK (price_revision IS NULL OR price_revision > 0),
  evidence_status TEXT NOT NULL DEFAULT 'pending_external_fixture'
    CHECK (evidence_status IN (
      'evidence_backed', 'pending_external_fixture', 'illustrative', 'approved'
    )),
  approved_by UUID REFERENCES auth.users(id),
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_catalogue_source_docs_pack_kind_id
  ON public.fabricator_catalogue_source_documents (system_pack_id, document_kind, id);

CREATE INDEX IF NOT EXISTS idx_catalogue_source_docs_pack
  ON public.fabricator_catalogue_source_documents (system_pack_id, document_kind);

ALTER TABLE public.fabricator_catalogue_source_documents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fabricator_catalogue_source_documents FROM anon, authenticated;

-- ---------------------------------------------------------------------------
-- Compatibility matrix (frame / sash / bead / hardware / glazing)
-- status stays pending until manufacturing authority is genuinely approved.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fabricator_system_compatibility (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  system_pack_id TEXT NOT NULL,
  pack_revision BIGINT NOT NULL CHECK (pack_revision > 0),
  frame_profile_id TEXT NOT NULL,
  sash_profile_id TEXT NOT NULL,
  bead_profile_id TEXT,
  hardware_kit_id TEXT,
  glazing_type TEXT,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('approved', 'revoked', 'pending')),
  evidence_status TEXT NOT NULL DEFAULT 'pending_external_fixture'
    CHECK (evidence_status IN (
      'evidence_backed', 'pending_external_fixture', 'illustrative', 'approved'
    )),
  source_document_id UUID REFERENCES public.fabricator_catalogue_source_documents(id),
  approved_by UUID REFERENCES auth.users(id),
  approved_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_system_compat_combination
  ON public.fabricator_system_compatibility (
    system_pack_id, pack_revision, frame_profile_id, sash_profile_id,
    COALESCE(bead_profile_id, ''), COALESCE(hardware_kit_id, ''), COALESCE(glazing_type, '')
  );

CREATE INDEX IF NOT EXISTS idx_system_compat_active
  ON public.fabricator_system_compatibility (system_pack_id, pack_revision)
  WHERE status = 'approved' AND revoked_at IS NULL;

ALTER TABLE public.fabricator_system_compatibility ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fabricator_system_compatibility FROM anon, authenticated;

-- ---------------------------------------------------------------------------
-- Price revisions (versioned, dated). approved_by stays NULL until a real approver.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fabricator_price_revisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  system_pack_id TEXT NOT NULL,
  price_revision BIGINT NOT NULL CHECK (price_revision > 0),
  currency TEXT NOT NULL DEFAULT 'EGP',
  effective_from TIMESTAMPTZ NOT NULL,
  effective_until TIMESTAMPTZ,
  content_sha256 TEXT CHECK (content_sha256 IS NULL OR length(content_sha256) = 64),
  pricing_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  evidence_status TEXT NOT NULL DEFAULT 'pending_external_fixture'
    CHECK (evidence_status IN (
      'evidence_backed', 'pending_external_fixture', 'illustrative', 'approved'
    )),
  source_document_id UUID REFERENCES public.fabricator_catalogue_source_documents(id),
  approved_by UUID REFERENCES auth.users(id),
  approved_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (system_pack_id, price_revision),
  CHECK (
    pricing_payload = '{}'::jsonb
    OR (
      jsonb_typeof(pricing_payload -> 'profiles') = 'object'
      AND pricing_payload -> 'profiles' <> '{}'::jsonb
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_price_revisions_active
  ON public.fabricator_price_revisions (system_pack_id, price_revision)
  WHERE revoked_at IS NULL;

ALTER TABLE public.fabricator_price_revisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fabricator_price_revisions FROM anon, authenticated;

-- ---------------------------------------------------------------------------
-- Pose quote provenance columns (W1-B)
-- ---------------------------------------------------------------------------
ALTER TABLE public.fabricator_pose_quotes
  ADD COLUMN IF NOT EXISTS source_bom_hash TEXT,
  ADD COLUMN IF NOT EXISTS source_optimization_hash TEXT,
  ADD COLUMN IF NOT EXISTS catalogue_version TEXT,
  ADD COLUMN IF NOT EXISTS rule_version TEXT,
  ADD COLUMN IF NOT EXISTS price_revision BIGINT,
  ADD COLUMN IF NOT EXISTS price_as_of TIMESTAMPTZ;

-- ---------------------------------------------------------------------------
-- Seed REAL evidence pointers + CALUMINIUM dated EGP prices.
-- No manufacturing_authority_revisions insert. No fake approver.
-- ---------------------------------------------------------------------------

-- CALUMINIUM PS pack pointer (CALUMINIUM_PS_PACK in ps.ts)
INSERT INTO public.fabricator_catalogue_source_documents (
  id, system_pack_id, document_kind, title, source_uri,
  content_sha256, pack_revision, evidence_status, approved_by, approved_at
) VALUES (
  'a1000000-0000-4000-8000-0000000000a1',
  'caluminium-ps',
  'system_pack',
  'CALUMINIUM_PS_PACK (src/data/profileSystems/egyptian/caluminium/ps.ts)',
  'src/data/profileSystems/egyptian/caluminium/ps.ts',
  NULL, -- digest deferred to CI hash of the TS module; do not invent one
  1,
  'evidence_backed',
  NULL,
  NULL
) ON CONFLICT (id) DO NOTHING;

-- CALUMINIUM PS dated pricing (CALUMINIUM_PS_PRICING_EVIDENCE)
INSERT INTO public.fabricator_catalogue_source_documents (
  id, system_pack_id, document_kind, title, source_uri,
  content_sha256, price_revision, evidence_status, approved_by, approved_at
) VALUES (
  'a1000000-0000-4000-8000-0000000000a2',
  'caluminium-ps',
  'price_list',
  'CALUMINIUM_PS_PRICING_EVIDENCE (dated EGP workshop schedule)',
  'src/data/profileSystems/egyptian/caluminium/psPricingEvidence.ts',
  NULL, -- filled from payload digest below
  1,
  'evidence_backed',
  NULL,
  NULL
) ON CONFLICT (id) DO NOTHING;

-- Cutting rules: NOT supplier-approved — fail closed
INSERT INTO public.fabricator_catalogue_source_documents (
  id, system_pack_id, document_kind, title, source_uri,
  content_sha256, pack_revision, evidence_status, approved_by, approved_at
) VALUES (
  'a1000000-0000-4000-8000-0000000000a3',
  'caluminium-ps',
  'cutting_rule',
  'CALUMINIUM PS cutting kerf/trim/allowances — pending supplier fixture',
  'src/data/profileSystems/egyptian/caluminium/ps.ts',
  NULL,
  1,
  'pending_external_fixture',
  NULL,
  NULL
) ON CONFLICT (id) DO NOTHING;

-- Kompen 60 Eco pack (KOMPEN_60_ECO in upvc-systems.ts) — real profile ids
INSERT INTO public.fabricator_catalogue_source_documents (
  id, system_pack_id, document_kind, title, source_uri,
  content_sha256, pack_revision, evidence_status, approved_by, approved_at
) VALUES (
  'a1000000-0000-4000-8000-0000000000b1',
  'kompen_60_eco',
  'system_pack',
  'KOMPEN_60_ECO (src/data/upvc-systems.ts)',
  'src/data/upvc-systems.ts',
  NULL,
  1,
  'evidence_backed',
  NULL,
  NULL
) ON CONFLICT (id) DO NOTHING;

-- Kompen cutting / weld / burn-off — catalog notes exist but not manufacturing-approved
INSERT INTO public.fabricator_catalogue_source_documents (
  id, system_pack_id, document_kind, title, source_uri,
  content_sha256, pack_revision, evidence_status, approved_by, approved_at
) VALUES (
  'a1000000-0000-4000-8000-0000000000b3',
  'kompen_60_eco',
  'cutting_rule',
  'Kompen 60 Eco weld/burn-off — pending external manufacturing fixture',
  'src/data/upvc-systems.ts',
  NULL,
  1,
  'pending_external_fixture',
  NULL,
  NULL
) ON CONFLICT (id) DO NOTHING;

-- Compatibility rows from REAL pack profile ids. status=pending — not release-approved
-- until manufacturing authority exists (W1-E BLOCK without genuine approval).
INSERT INTO public.fabricator_system_compatibility (
  system_pack_id, pack_revision, frame_profile_id, sash_profile_id, bead_profile_id,
  hardware_kit_id, glazing_type, status, evidence_status, source_document_id,
  approved_by, approved_at
)
SELECT v.system_pack_id, v.pack_revision::bigint, v.frame_profile_id, v.sash_profile_id,
       v.bead_profile_id, v.hardware_kit_id, v.glazing_type, 'pending',
       'pending_external_fixture', v.source_document_id::uuid, NULL, NULL
FROM (VALUES
  ('caluminium-ps', 1::bigint, 'PS-6601-FRAME', 'PS-5600-SASH', 'PS-6601-BEAD',
   'kit-caluminium-ps-standard', '6mm Clear', 'a1000000-0000-4000-8000-0000000000a1'),
  ('caluminium-ps', 1::bigint, 'PS-6601-FRAME', 'PS-5600-SASH', 'PS-6601-BEAD',
   'kit-caluminium-ps-standard', '24mm IGU 6/12/6', 'a1000000-0000-4000-8000-0000000000a1'),
  ('kompen_60_eco', 1::bigint, 'KOMPEN-60-FRAME', 'KOMPEN-60-SASH', 'KOMPEN-60-GLAZING-BEAD-DOUBLE',
   NULL, '24mm IGU 4/16/4', 'a1000000-0000-4000-8000-0000000000b1')
) AS v(system_pack_id, pack_revision, frame_profile_id, sash_profile_id, bead_profile_id,
       hardware_kit_id, glazing_type, source_document_id)
WHERE NOT EXISTS (
  SELECT 1 FROM public.fabricator_system_compatibility c
  WHERE c.system_pack_id = v.system_pack_id
    AND c.pack_revision = v.pack_revision
    AND c.frame_profile_id = v.frame_profile_id
    AND c.sash_profile_id = v.sash_profile_id
    AND COALESCE(c.bead_profile_id, '') = COALESCE(v.bead_profile_id, '')
    AND COALESCE(c.hardware_kit_id, '') = COALESCE(v.hardware_kit_id, '')
    AND COALESCE(c.glazing_type, '') = COALESCE(v.glazing_type, '')
);

-- Real CALUMINIUM_PS_PRICING_EVIDENCE payload (EGP, dated). Digest = sha256(canonical JSON).
DO $$
DECLARE
  v_payload JSONB := $json${
    "systemPackId": "caluminium-ps",
    "currency": "EGP",
    "effectiveDate": "2026-10-01",
    "expiresAt": "2027-01-01",
    "source": {
      "kind": "workshop_schedule",
      "reference": "Cairo CALUMINIUM distributor workshop purchase schedule — PS members (PS-6601/9601/5600/4800/101 + sliding hardware kits)",
      "recordedAt": "2026-10-08",
      "market": "egypt"
    },
    "profiles": {
      "PS-6601-FRAME": 185,
      "PS-9601-FRAME": 220,
      "PS-6601-SASH": 165,
      "PS-6601-INTERLOCK": 95,
      "PS-6601-TRACK": 110,
      "PS-6601-BEAD": 42,
      "PS-5600-FRAME": 170,
      "PS-5600-SASH": 155,
      "PS-4800-FRAME": 145,
      "PS-101-MULLION": 310
    },
    "hardware": {
      "ps_sliding_roller": 15,
      "ps_interlock_kit": 45,
      "ps_hinge_kit": 12,
      "ps_sliding_handle": 40,
      "ps_sliding_lock": 60,
      "ps_corner_key_frame": 8,
      "ps_corner_key_sash": 5
    }
  }$json$::jsonb;
  v_digest TEXT := encode(digest(v_payload::text, 'sha256'), 'hex');
BEGIN
  UPDATE public.fabricator_catalogue_source_documents
  SET content_sha256 = v_digest
  WHERE id = 'a1000000-0000-4000-8000-0000000000a2'
    AND content_sha256 IS NULL;

  INSERT INTO public.fabricator_price_revisions (
    system_pack_id, price_revision, currency, effective_from, effective_until,
    content_sha256, pricing_payload, evidence_status, source_document_id,
    approved_by, approved_at
  ) VALUES (
    'caluminium-ps', 1, 'EGP',
    '2026-10-01T00:00:00Z'::timestamptz,
    '2027-01-01T00:00:00Z'::timestamptz,
    v_digest,
    v_payload,
    'evidence_backed',
    'a1000000-0000-4000-8000-0000000000a2',
    NULL, -- no genuine approver — do not invent auth.users
    NULL
  )
  ON CONFLICT (system_pack_id, price_revision) DO UPDATE
    SET pricing_payload = EXCLUDED.pricing_payload,
        content_sha256 = EXCLUDED.content_sha256,
        evidence_status = EXCLUDED.evidence_status,
        effective_from = EXCLUDED.effective_from,
        effective_until = EXCLUDED.effective_until;
END $$;

-- Kompen: no dated supplier price schedule in-repo → omit pricing_payload row
-- (never invent prices). Pack pointer + pending cutting evidence already seeded.

-- W1-E BLOCK report: manufacturing authority must remain empty for these packs
-- until a real admin approval with supplier-backed kerf/trim exists.
DO $$
DECLARE
  v_cal_auth BIGINT := 0;
  v_kom_auth BIGINT := 0;
BEGIN
  IF to_regclass('public.fabricator_manufacturing_authority_revisions') IS NOT NULL THEN
    SELECT count(*) INTO v_cal_auth
    FROM public.fabricator_manufacturing_authority_revisions
    WHERE system_pack_id = 'caluminium-ps' AND revoked_at IS NULL;

    SELECT count(*) INTO v_kom_auth
    FROM public.fabricator_manufacturing_authority_revisions
    WHERE system_pack_id = 'kompen_60_eco' AND revoked_at IS NULL;
  END IF;

  RAISE NOTICE
    'FP-029 W1-E BLOCK: manufacturing authority rows caluminium-ps=% kompen_60_eco=% — release stays fail-closed until genuine approval (no fabricated kerf/trim seed).',
    v_cal_auth, v_kom_auth;
END $$;

COMMIT;
