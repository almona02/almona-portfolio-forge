-- AS-002B3: account-free physical machine registration, initially one owner
-- or operator relationship per newly registered physical machine.
-- Never backfill account ownership, change ticket/coverage authority, or activate warranty.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Fail closed on an incompatible deployment; never relax legacy owner constraints.
DO $$
BEGIN
  IF to_regclass('public.machines') IS NULL
     OR to_regclass('public.service_customer_parties') IS NULL
     OR to_regclass('public.service_centers') IS NULL
     OR to_regprocedure('admin_private.as002b2_assert_center_access(uuid)') IS NULL
     OR to_regprocedure('public.machine_serial_canonical_v1(text)') IS NULL THEN
    RAISE EXCEPTION 'AS-002B3 prerequisites missing';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_attribute
                 WHERE attrelid = 'public.machines'::regclass
                   AND attname = 'owner_id' AND NOT attnotnull AND NOT attisdropped)
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class
                    WHERE oid = 'public.machines'::regclass AND relrowsecurity AND NOT relforcerowsecurity
                      AND pg_get_userbyid(relowner)=current_user) THEN
    RAISE EXCEPTION 'AS-002B3 requires nullable machine account owner and existing RLS';
  END IF;
END $$;

-- Do not replace a hosted definition that differs from the pinned PR1 sources.
-- Normalize CRLF to LF only; every other character and all metadata remain pinned.
DO $$
DECLARE f record;
BEGIN
  FOR f IN SELECT * FROM (VALUES
    ('public.register_machine_identity(text,text,text,text,text,boolean,date,boolean,text[],text,text,text,text,text)','befbdc709f3e8b09121929df2d56e90a'),
    ('public.machine_duplicate_detect(text,text)','641dff79adef65f9b071cb5fa7b9deff')
  ) AS expected(signature,body_md5)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc p
        WHERE p.oid=to_regprocedure(f.signature) AND md5(replace(p.prosrc, E'\r\n', E'\n'))=f.body_md5
          AND p.prosecdef AND pg_get_userbyid(p.proowner)=current_user
          AND 'search_path=pg_catalog, public'=ANY(p.proconfig)) THEN
      RAISE EXCEPTION 'AS-002B3 legacy definition drift: %',f.signature;
    END IF;
  END LOOP;
END $$;

-- Lock while the serial reservation index is seeded and legacy writers are fenced.
LOCK TABLE public.machines IN ACCESS EXCLUSIVE MODE;
ALTER TABLE public.machines ADD COLUMN as002b3_center_id uuid
  REFERENCES public.service_centers(id) ON DELETE RESTRICT;
ALTER TABLE public.machines ADD CONSTRAINT as002b3_no_account_owner
  CHECK (as002b3_center_id IS NULL OR owner_id IS NULL);
CREATE UNIQUE INDEX as002b3_machine_center_key ON public.machines(id, as002b3_center_id);
CREATE UNIQUE INDEX as002b3_party_center_key ON public.service_customer_parties(id, service_center_id);

-- Hide the new account-free rows from all historical browser machine policies.
-- New reads must use the explicit membership-scoped RPC below.
CREATE POLICY as002b3_legacy_machine_boundary ON public.machines
  AS RESTRICTIVE FOR ALL TO PUBLIC
  USING (as002b3_center_id IS NULL) WITH CHECK (as002b3_center_id IS NULL);

CREATE TABLE public.asset_party_relationship (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  machine_id uuid NOT NULL,
  party_id uuid NOT NULL,
  service_center_id uuid NOT NULL REFERENCES public.service_centers(id) ON DELETE RESTRICT,
  relationship_type text NOT NULL CHECK (relationship_type IN ('owner','operator')),
  effective_from date NOT NULL DEFAULT current_date,
  effective_until date CHECK (effective_until > effective_from),
  created_by_employee_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  idempotency_key text NOT NULL CHECK (length(idempotency_key) BETWEEN 1 AND 128),
  payload_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (machine_id, service_center_id) REFERENCES public.machines(id,as002b3_center_id) ON DELETE RESTRICT,
  FOREIGN KEY (party_id, service_center_id) REFERENCES public.service_customer_parties(id,service_center_id) ON DELETE RESTRICT,
  UNIQUE (created_by_employee_id,idempotency_key)
);
CREATE UNIQUE INDEX as002b3_one_initial_relationship
  ON public.asset_party_relationship(machine_id) WHERE effective_until IS NULL;
CREATE INDEX as002b3_party_relationship_lookup
  ON public.asset_party_relationship(service_center_id,party_id,created_at DESC,id);

CREATE TABLE public.asset_party_relationship_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  relationship_id uuid NOT NULL REFERENCES public.asset_party_relationship(id) ON DELETE RESTRICT,
  actor_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  actor_role text NOT NULL,
  action text NOT NULL CHECK (action = 'registered'),
  details jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX as002b3_one_registration_event
  ON public.asset_party_relationship_audit(relationship_id,action);

ALTER TABLE public.asset_party_relationship ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.asset_party_relationship_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.asset_party_relationship,public.asset_party_relationship_audit
  FROM PUBLIC,anon,authenticated,service_role;

-- Reserve exact canonical serial strings across brands (conservative review boundary).
-- Old/retired serials are retained. Legacy-to-legacy duplicates are not disturbed.
-- A transactional unique row, rather than an advisory check alone, also serializes
-- the legacy and new INSERT/UPDATE paths in the presence of concurrent transactions.
CREATE TABLE admin_private.as002b3_serial_reservation (
  serial_key text PRIMARY KEY,
  account_free_machine_id uuid,
  legacy_seen boolean NOT NULL,
  CHECK ((account_free_machine_id IS NOT NULL) <> legacy_seen)
);
ALTER TABLE admin_private.as002b3_serial_reservation ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON admin_private.as002b3_serial_reservation FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO admin_private.as002b3_serial_reservation(serial_key,legacy_seen)
SELECT DISTINCT public.machine_serial_canonical_v1(x.serial),true
FROM public.machines m
CROSS JOIN LATERAL unnest(ARRAY[m.serial_number,m.serial_number_raw,m.serial_canonical]) x(serial)
WHERE public.machine_serial_canonical_v1(x.serial) IS NOT NULL;
CREATE INDEX as002b3_serial_advisory_idx ON admin_private.as002b3_serial_reservation
  (public.machine_serial_separator_insensitive_v1(serial_key));

-- A browser or service client cannot mint the new marker. It is set only by
-- the database owner executing the authorized definer RPC. No transfer/edit/delete
-- of a B3 machine is enabled in this slice, including by legacy privileged paths.
CREATE FUNCTION admin_private.as002b3_machine_marker_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.as002b3_center_id IS NOT NULL AND current_user <>
       (SELECT pg_get_userbyid(relowner) FROM pg_class WHERE oid='public.machines'::regclass) THEN
      RAISE EXCEPTION 'Machine registration authority required' USING ERRCODE='42501';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.as002b3_center_id IS NOT NULL THEN
    RAISE EXCEPTION 'Account-free machine changes are not enabled' USING ERRCODE='42501';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.as002b3_center_id IS DISTINCT FROM OLD.as002b3_center_id THEN
      RAISE EXCEPTION 'Machine identity cannot be converted by this path' USING ERRCODE='42501';
    END IF;
    RETURN NEW;
  END IF;
  RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION admin_private.as002b3_machine_marker_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER as002b3_00_marker_guard BEFORE INSERT OR UPDATE OR DELETE ON public.machines
  FOR EACH ROW EXECUTE FUNCTION admin_private.as002b3_machine_marker_guard();

CREATE FUNCTION admin_private.as002b3_reserve_serial()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE k text; sep text; reservation admin_private.as002b3_serial_reservation%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.serial_number IS NOT DISTINCT FROM OLD.serial_number
       AND NEW.serial_number_raw IS NOT DISTINCT FROM OLD.serial_number_raw
       AND NEW.serial_canonical IS NOT DISTINCT FROM OLD.serial_canonical THEN
      RETURN NEW;
    END IF;
  END IF;
  FOR k IN SELECT DISTINCT public.machine_serial_canonical_v1(s) FROM
    unnest(ARRAY[NEW.serial_number,NEW.serial_number_raw,NEW.serial_canonical]) AS u(s)
    WHERE public.machine_serial_canonical_v1(s) IS NOT NULL ORDER BY 1
  LOOP
    -- Advisory match detection is not an exact-match block.
    sep := public.machine_serial_separator_insensitive_v1(k);
    IF sep IS NOT NULL THEN
      PERFORM pg_advisory_xact_lock(hashtextextended('as002b3:serial-advisory:'||sep,0));
    END IF;
    IF NEW.as002b3_center_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM admin_private.as002b3_serial_reservation
      WHERE serial_key<>k AND public.machine_serial_separator_insensitive_v1(serial_key)=sep
    ) THEN
      NEW.identity_review_status := 'duplicate_review';
    END IF;
    INSERT INTO admin_private.as002b3_serial_reservation AS rs(serial_key,account_free_machine_id,legacy_seen)
    VALUES (k,CASE WHEN NEW.as002b3_center_id IS NOT NULL THEN NEW.id END, NEW.as002b3_center_id IS NULL)
    ON CONFLICT (serial_key) DO UPDATE SET serial_key=EXCLUDED.serial_key
    RETURNING rs.* INTO reservation;
    IF (NEW.as002b3_center_id IS NULL AND NOT reservation.legacy_seen)
       OR (NEW.as002b3_center_id IS NOT NULL AND
          (reservation.legacy_seen OR reservation.account_free_machine_id IS DISTINCT FROM NEW.id)) THEN
      RAISE EXCEPTION 'Machine registration requires identity review'
        USING ERRCODE='PT409', DETAIL='machine_identity_review_required';
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION admin_private.as002b3_reserve_serial() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER as002b3_10_reserve_serial BEFORE INSERT OR UPDATE OF serial_number,serial_number_raw,serial_canonical
  ON public.machines FOR EACH ROW EXECUTE FUNCTION admin_private.as002b3_reserve_serial();

-- No account-free assets may enter legacy ticket, quote, coverage or identity
-- evidence workflows in B3. Guard the known legacy FK consumers; unknown FK
-- consumers must be reconciled by an operator before this migration can apply.
CREATE FUNCTION admin_private.as002b3_legacy_reference_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE mid uuid;
BEGIN
  mid := (to_jsonb(NEW)->>TG_ARGV[0])::uuid;
  IF mid IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.machines WHERE id=mid AND as002b3_center_id IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Account-free machine linkage is not enabled in this workflow' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION admin_private.as002b3_legacy_reference_guard() FROM PUBLIC,anon,authenticated,service_role;

DO $$
DECLARE item record; f record; t regclass;
BEGIN
  FOR f IN SELECT c.conrelid::regclass::text AS rel, ns.nspname AS sch, cl.relname AS tbl, a.attname AS col,
                  cardinality(c.conkey) AS cols
    FROM pg_constraint c JOIN pg_class cl ON cl.oid=c.conrelid
    JOIN pg_namespace ns ON ns.oid=cl.relnamespace
    JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=c.conkey[1]
    WHERE c.contype='f' AND c.confrelid='public.machines'::regclass
      AND c.conrelid <> 'public.asset_party_relationship'::regclass
  LOOP
    IF f.sch <> 'public' OR f.cols <> 1 OR (f.tbl,f.col) NOT IN (
      ('service_tickets','machine_id'),('quotes','machine_id'),
      ('service_machine_coverages','machine_id'),('machine_identity_events','machine_id'),
      ('machine_duplicate_cases','candidate_machine_id')
    ) THEN
      RAISE EXCEPTION 'AS-002B3 unreviewed machine FK consumer: %.%',f.rel,f.col;
    END IF;
  END LOOP;
  FOR item IN SELECT * FROM (VALUES
      ('service_tickets','machine_id'),('quotes','machine_id'),
      ('service_machine_coverages','machine_id'),('machine_identity_events','machine_id'),
      ('machine_duplicate_cases','candidate_machine_id')
    ) AS v(tbl,col)
  LOOP
    t := to_regclass('public.'||item.tbl);
    IF t IS NOT NULL AND EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid=t AND attname=item.col AND NOT attisdropped) THEN
      EXECUTE format('CREATE TRIGGER as002b3_legacy_asset_guard BEFORE INSERT OR UPDATE OF %I ON %s FOR EACH ROW EXECUTE FUNCTION admin_private.as002b3_legacy_reference_guard(%L)',item.col,t,item.col);
    END IF;
  END LOOP;
END $$;

-- Public callers cannot mutate either relationship table. Even a database
-- writer is not given a B3 relationship edit/delete operation.
CREATE FUNCTION admin_private.as002b3_immutable_history()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
  RAISE EXCEPTION 'Asset relationship history is immutable in AS-002B3' USING ERRCODE='42501';
END $$;
REVOKE ALL ON FUNCTION admin_private.as002b3_immutable_history() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER as002b3_relationship_immutable BEFORE UPDATE OR DELETE ON public.asset_party_relationship
  FOR EACH ROW EXECUTE FUNCTION admin_private.as002b3_immutable_history();
CREATE TRIGGER as002b3_audit_immutable BEFORE UPDATE OR DELETE ON public.asset_party_relationship_audit
  FOR EACH ROW EXECUTE FUNCTION admin_private.as002b3_immutable_history();

CREATE FUNCTION admin_private.as002b3_assert_party(p_center uuid,p_party uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor_role text;
BEGIN
  actor_role := admin_private.as002b2_assert_center_access(p_center);
  IF NOT EXISTS (SELECT 1 FROM public.service_customer_parties
                 WHERE id=p_party AND service_center_id=p_center) THEN
    RAISE EXCEPTION 'Customer party not found' USING ERRCODE='P0002';
  END IF;
  RETURN actor_role;
END $$;
REVOKE ALL ON FUNCTION admin_private.as002b3_assert_party(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION admin_private.as002b3_asset_json(p_relationship uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('relationship_id',r.id,'machine_id',m.id,'party_id',r.party_id,
    'service_center_id',r.service_center_id,'relationship_type',r.relationship_type,
    'effective_from',r.effective_from,'brand',m.brand,'model',m.model,
    'serial_number',m.serial_number_raw,'identity_review_status',m.identity_review_status,'purchase_date',m.purchase_date,
    'installation_date',m.installation_date,'warranty_expiry',m.warranty_expiry)
 FROM public.asset_party_relationship r
 JOIN public.machines m ON m.id=r.machine_id AND m.as002b3_center_id=r.service_center_id
 WHERE r.id=p_relationship
$$;
REVOKE ALL ON FUNCTION admin_private.as002b3_asset_json(uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.list_service_customer_assets(p_center uuid,p_party uuid,p_limit integer DEFAULT 50,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  PERFORM admin_private.as002b3_assert_party(p_center,p_party);
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 OR p_offset IS NULL OR p_offset<0 THEN
    RAISE EXCEPTION 'Invalid pagination' USING ERRCODE='22023';
  END IF;
  RETURN coalesce((SELECT jsonb_agg(admin_private.as002b3_asset_json(q.id) ORDER BY q.created_at DESC,q.id)
    FROM (SELECT id,created_at FROM public.asset_party_relationship
          WHERE service_center_id=p_center AND party_id=p_party AND effective_until IS NULL
          ORDER BY created_at DESC,id LIMIT p_limit OFFSET p_offset) q),'[]'::jsonb);
END $$;

-- Generic review gate: never return foreign party/owner/asset identifiers.
-- Exact serial reservation remains authoritative at insert; separator-only matches
-- are advisory (not asserted as identical and not a hard registration block).
CREATE FUNCTION public.check_service_asset_serial(p_center uuid,p_party uuid,p_serial text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE k text; sep text; v_existing uuid; v_exact boolean; v_advisory boolean;
BEGIN
  PERFORM admin_private.as002b3_assert_party(p_center,p_party);
  k := public.machine_serial_canonical_v1(p_serial);
  IF k IS NULL OR length(k)>128 THEN RAISE EXCEPTION 'Manufacturer serial required' USING ERRCODE='22023'; END IF;
  SELECT r.id INTO v_existing FROM public.asset_party_relationship r
  JOIN public.machines m ON m.id=r.machine_id
  WHERE r.service_center_id=p_center AND r.party_id=p_party AND m.serial_canonical=k
    AND r.effective_until IS NULL;
  IF FOUND THEN RETURN jsonb_build_object('state','existing','asset',admin_private.as002b3_asset_json(v_existing)); END IF;
  SELECT EXISTS(SELECT 1 FROM admin_private.as002b3_serial_reservation WHERE serial_key=k) INTO v_exact;
  sep := public.machine_serial_separator_insensitive_v1(k);
  SELECT EXISTS(SELECT 1 FROM admin_private.as002b3_serial_reservation
                WHERE serial_key<>k AND public.machine_serial_separator_insensitive_v1(serial_key)=sep)
    INTO v_advisory;
  RETURN jsonb_build_object('state',CASE WHEN v_exact THEN 'review_required' ELSE 'available' END,
                            'advisory',v_advisory);
END $$;

-- No persisted raw form data in browser storage; the immutable receipt supports
-- recovery by actor-scoped key without inventing a result on a missing receipt.
CREATE FUNCTION public.get_service_asset_registration(p_key text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE rel public.asset_party_relationship%ROWTYPE;
BEGIN
  PERFORM admin_private.as002b2_actor_role();
  SELECT * INTO rel FROM public.asset_party_relationship WHERE created_by_employee_id=auth.uid() AND idempotency_key=p_key;
  IF NOT FOUND THEN RETURN NULL; END IF;
  PERFORM admin_private.as002b3_assert_party(rel.service_center_id,rel.party_id);
  RETURN admin_private.as002b3_asset_json(rel.id);
END $$;

CREATE FUNCTION public.register_service_customer_asset(
  p_center uuid,p_party uuid,p_brand text,p_model text,p_serial text,
  p_relationship_type text,p_key text,p_expected_employee uuid,p_purchase_date date DEFAULT NULL,
  p_installation_date date DEFAULT NULL,p_warranty_expiry date DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE role_name text; actor uuid := auth.uid(); k text; fp text;
        brand text := nullif(btrim(p_brand),''); model text := nullif(btrim(p_model),'');
        raw text := nullif(btrim(p_serial),''); v_mid uuid; v_rid uuid;
        existing public.asset_party_relationship%ROWTYPE; review_state text;
BEGIN
  IF actor IS NULL OR actor IS DISTINCT FROM p_expected_employee THEN
    RAISE EXCEPTION 'Employee session changed' USING ERRCODE='42501';
  END IF;
  role_name := admin_private.as002b3_assert_party(p_center,p_party);
  IF p_key IS NULL OR length(p_key) NOT BETWEEN 1 AND 128 OR btrim(p_key)<>p_key
     OR brand IS NULL OR length(brand)>120 OR model IS NULL OR length(model)>120
     OR raw IS NULL OR length(raw)>128 OR p_relationship_type IS NULL
     OR p_relationship_type NOT IN ('owner','operator') THEN
    RAISE EXCEPTION 'Invalid machine registration fields' USING ERRCODE='22023';
  END IF;
  k := public.machine_serial_canonical_v1(raw);
  -- Reserved internal provisional references cannot be recorded as manufacturer serials.
  IF k LIKE 'ALM-%' OR k IN ('UNKNOWN','N/A','NA','NONE') THEN
    RAISE EXCEPTION 'Manufacturer serial required; provisional intake is a separate evidence workflow' USING ERRCODE='22023';
  END IF;
  fp := admin_private.as002b2_sha256(jsonb_build_array(p_center,p_party,brand,model,raw,
        p_relationship_type,p_purchase_date,p_installation_date,p_warranty_expiry)::text);
  PERFORM pg_advisory_xact_lock(hashtextextended('as002b3:actor:'||actor::text,0));
  SELECT * INTO existing FROM public.asset_party_relationship
    WHERE created_by_employee_id=actor AND idempotency_key=p_key;
  IF FOUND THEN
    IF existing.payload_hash IS DISTINCT FROM fp THEN
      RAISE EXCEPTION 'Registration key already used with different payload' USING ERRCODE='PT409',DETAIL='idempotency_conflict';
    END IF;
    RETURN admin_private.as002b3_asset_json(existing.id);
  END IF;
  -- Protect against a revocation racing this write (lock exact center and membership).
  PERFORM 1 FROM public.service_centers c JOIN public.service_center_memberships m ON m.service_center_id=c.id
    WHERE c.id=p_center AND c.is_active AND m.profile_id=actor AND m.status='active' FOR SHARE OF c,m;
  IF NOT FOUND THEN RAISE EXCEPTION 'Active center membership required' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM public.profiles p WHERE p.id=actor AND p.role::text=role_name FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Employee role changed' USING ERRCODE='42501'; END IF;

  INSERT INTO public.machines(name,model,brand,serial_number,serial_number_raw,serial_canonical,
      serial_normalization_version,owner_id,purchase_date,installation_date,warranty_expiry,warranty_valid,
      catalog_link_status,catalog_uncertain,identity_lifecycle,identity_review_status,identity_confidence,
      manufacturer_validation_status,registration_source,as002b3_center_id)
  VALUES(model,model,brand,raw,raw,k,'v1_retain_separators',NULL,p_purchase_date,p_installation_date,
      p_warranty_expiry,false,'uncatalogued',false,'active','clear','unchecked','unchecked','as002b3_employee_registration',p_center)
  RETURNING id,identity_review_status INTO v_mid,review_state;
  INSERT INTO public.asset_party_relationship(machine_id,party_id,service_center_id,relationship_type,
      created_by_employee_id,idempotency_key,payload_hash)
  VALUES(v_mid,p_party,p_center,p_relationship_type,actor,p_key,fp)
  RETURNING id INTO v_rid;
  INSERT INTO public.asset_party_relationship_audit(relationship_id,actor_id,actor_role,action,details)
  VALUES(v_rid,actor,role_name,'registered',jsonb_build_object('machine_id',v_mid,'party_id',p_party,
    'service_center_id',p_center,'relationship_type',p_relationship_type,'identity_review_status',review_state,'serial_normalization_version','v1_retain_separators'));
  RETURN admin_private.as002b3_asset_json(v_rid);
END $$;

REVOKE ALL ON FUNCTION public.list_service_customer_assets(uuid,uuid,integer,integer),
  public.check_service_asset_serial(uuid,uuid,text),
  public.get_service_asset_registration(text),
  public.register_service_customer_asset(uuid,uuid,text,text,text,text,text,uuid,date,date,date)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.list_service_customer_assets(uuid,uuid,integer,integer),
  public.check_service_asset_serial(uuid,uuid,text),
  public.get_service_asset_registration(text),
  public.register_service_customer_asset(uuid,uuid,text,text,text,text,text,uuid,date,date,date)
  TO authenticated;

-- Compatibility: legacy machine registration and duplicate search must not
-- inspect new center-private physical rows. Their existing bodies/signatures
-- are reproduced from the pinned baseline with only that predicate added.
CREATE OR REPLACE FUNCTION public.register_machine_identity(
  p_name text,
  p_model text,
  p_serial_raw text DEFAULT NULL,
  p_brand text DEFAULT NULL,
  p_catalog_model_id text DEFAULT NULL,
  p_catalog_uncertain boolean DEFAULT false,
  p_installation_date date DEFAULT NULL,
  p_warranty_valid boolean DEFAULT NULL,
  p_photo_urls text[] DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL,
  p_registration_source text DEFAULT 'web_registration',
  p_site_label text DEFAULT NULL,
  p_missing_serial_reason text DEFAULT NULL,
  p_catalog_link_status text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := public.machine_actor_role();
  v_canon text;
  v_sep text;
  v_existing public.machines%ROWTYPE;
  v_other public.machines%ROWTYPE;
  v_new public.machines%ROWTYPE;
  v_case_id uuid;
  v_confidence text;
  v_review text := 'clear';
  v_alm text;
  v_payload_fp text;
  v_catalog_status text;
  v_catalog_uncertain boolean;
  v_own_sep_review boolean := false;
  v_foreign_exact boolean := false;
  v_foreign_sep boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  v_canon := public.machine_serial_canonical_v1(p_serial_raw);
  v_sep := public.machine_serial_separator_insensitive_v1(p_serial_raw);
  v_catalog_status := public.machine_resolve_catalog_link_status(
    p_catalog_model_id, p_catalog_uncertain, p_catalog_link_status
  );
  IF v_catalog_status = 'linked' AND nullif(btrim(p_catalog_model_id), '') IS NULL THEN
    RAISE EXCEPTION 'catalog_link_status linked requires catalog_model_id' USING ERRCODE = '22023';
  END IF;
  v_catalog_uncertain := (v_catalog_status = 'uncertain');
  v_payload_fp := md5(concat_ws('|',
    coalesce(p_name, ''), coalesce(p_model, ''), coalesce(v_canon, ''),
    coalesce(p_brand, ''), coalesce(p_catalog_model_id, ''),
    coalesce(v_catalog_status, ''), coalesce(p_idempotency_key, '')
  ));

  -- Idempotency: same actor + key -> same machine; conflicting payload rejected
  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM public.machines m
    WHERE m.as002b3_center_id IS NULL AND m.owner_id = v_uid
      AND m.registration_idempotency_key = p_idempotency_key
    LIMIT 1;

    IF FOUND THEN
      IF coalesce(v_existing.serial_canonical, '') IS DISTINCT FROM coalesce(v_canon, '')
         OR coalesce(v_existing.model, '') IS DISTINCT FROM coalesce(p_model, '')
         OR coalesce(v_existing.brand, '') IS DISTINCT FROM coalesce(p_brand, '') THEN
        RAISE EXCEPTION 'Idempotency key reused with conflicting payload' USING ERRCODE = '22023';
      END IF;

      INSERT INTO public.machine_identity_events (
        machine_id, actor_id, actor_role, event_type, provenance,
        after_values, reason, visibility
      ) VALUES (
        v_existing.id, v_uid, v_role, 'idempotent_replay', p_registration_source,
        jsonb_build_object('idempotency_key', p_idempotency_key),
        'concurrent or retried registration',
        'owner_visible'
      );

      RETURN jsonb_build_object(
        'machine_id', v_existing.id,
        'idempotent', true,
        'identity_review_status', v_existing.identity_review_status,
        'identity_confidence', v_existing.identity_confidence,
        'catalog_link_status', v_existing.catalog_link_status,
        'provisional_asset_ref', CASE
          WHEN public.machine_is_staff() THEN v_existing.provisional_asset_ref
          ELSE NULL
        END
      );
    END IF;
  END IF;

  IF v_canon IS NULL THEN
    IF p_missing_serial_reason IS NULL OR btrim(p_missing_serial_reason) = '' THEN
      RAISE EXCEPTION 'missing_serial_reason required when serial is absent' USING ERRCODE = '22023';
    END IF;
    -- Spec 4.2: plate-area photo evidence required for provisional registration.
    -- Gate is registration-path only; grandfathered legacy rows are unaffected.
    IF p_photo_urls IS NULL
       OR coalesce(cardinality(p_photo_urls), 0) = 0
       OR NOT EXISTS (
         SELECT 1
         FROM unnest(p_photo_urls) AS u(url)
         WHERE nullif(btrim(url), '') IS NOT NULL
       ) THEN
      RAISE EXCEPTION 'plate_area_photo_evidence_required when serial is absent'
        USING ERRCODE = '22023';
    END IF;
    v_confidence := 'provisional';
    v_alm := public.machine_allocate_alm_ref();
  ELSE
    v_confidence := 'unchecked';
    v_alm := NULL;
  END IF;

  -- Own exact canonical match -> return same machine (non-conflicting retry without key)
  IF v_canon IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM public.machines m
    WHERE m.as002b3_center_id IS NULL AND m.owner_id = v_uid
      AND m.serial_canonical = v_canon
      AND coalesce(m.brand, '') = coalesce(p_brand, '')
    ORDER BY m.created_at ASC
    LIMIT 1;

    IF FOUND THEN
      RETURN jsonb_build_object(
        'machine_id', v_existing.id,
        'idempotent', true,
        'identity_review_status', v_existing.identity_review_status,
        'identity_confidence', v_existing.identity_confidence,
        'catalog_link_status', v_existing.catalog_link_status,
        'provisional_asset_ref', CASE
          WHEN public.machine_is_staff() THEN v_existing.provisional_asset_ref
          ELSE NULL
        END
      );
    END IF;

    -- Own separator-insensitive advisory (authorized records only) may open local review
    SELECT EXISTS (
      SELECT 1 FROM public.machines m
      WHERE m.as002b3_center_id IS NULL AND m.owner_id = v_uid
        AND public.machine_serial_separator_insensitive_v1(m.serial_number_raw) = v_sep
        AND m.serial_canonical IS DISTINCT FROM v_canon
        AND coalesce(m.brand, '') = coalesce(p_brand, '')
    ) INTO v_own_sep_review;
    IF v_own_sep_review THEN
      v_review := 'duplicate_review';
    END IF;
  END IF;

  -- Foreign exact / sep-insensitive: staff-only case. Customer-visible review/status
  -- must NOT change in a way that discloses the foreign match.
  IF v_canon IS NOT NULL THEN
    SELECT * INTO v_other
    FROM public.machines m
    WHERE m.as002b3_center_id IS NULL AND m.serial_canonical = v_canon
      AND coalesce(m.brand, '') = coalesce(p_brand, '')
      AND m.owner_id IS DISTINCT FROM v_uid
    ORDER BY m.created_at ASC
    LIMIT 1;

    IF FOUND THEN
      v_foreign_exact := true;
      INSERT INTO public.machine_duplicate_cases (
        brand, serial_canonical, serial_raw, candidate_machine_id,
        incoming_owner_id, created_by, separator_insensitive_flag
      ) VALUES (
        p_brand, v_canon, p_serial_raw, v_other.id, v_uid, v_uid, false
      ) RETURNING id INTO v_case_id;
    ELSIF v_sep IS NOT NULL THEN
      IF EXISTS (
        SELECT 1 FROM public.machines m
        WHERE m.as002b3_center_id IS NULL AND public.machine_serial_separator_insensitive_v1(m.serial_number_raw) = v_sep
          AND m.serial_canonical IS DISTINCT FROM v_canon
          AND coalesce(m.brand, '') = coalesce(p_brand, '')
          AND m.owner_id IS DISTINCT FROM v_uid
      ) THEN
        v_foreign_sep := true;
        INSERT INTO public.machine_duplicate_cases (
          brand, serial_canonical, serial_raw, candidate_machine_id,
          incoming_owner_id, created_by, separator_insensitive_flag
        ) VALUES (
          p_brand, v_canon, p_serial_raw, NULL, v_uid, v_uid, true
        ) RETURNING id INTO v_case_id;
      END IF;
    END IF;
  END IF;

  INSERT INTO public.machines (
    name, model, serial_number, serial_number_raw, serial_canonical,
    serial_normalization_version, brand, catalog_model_id, catalog_uncertain,
    catalog_link_status,
    owner_id, installation_date, warranty_valid, photo_urls,
    provisional_asset_ref, identity_lifecycle, identity_review_status,
    identity_confidence, manufacturer_validation_status, legacy_gaps,
    registration_source, registration_idempotency_key, site_label
  ) VALUES (
    coalesce(nullif(btrim(p_name), ''), coalesce(p_model, 'Machine')),
    coalesce(nullif(btrim(p_model), ''), 'unknown'),
    CASE WHEN v_canon IS NULL THEN NULL ELSE btrim(p_serial_raw) END,
    CASE WHEN v_canon IS NULL THEN NULL ELSE btrim(p_serial_raw) END,
    v_canon,
    'v1_retain_separators',
    nullif(btrim(p_brand), ''),
    CASE WHEN v_catalog_status = 'linked' THEN nullif(btrim(p_catalog_model_id), '') ELSE NULL END,
    v_catalog_uncertain,
    v_catalog_status,
    v_uid,
    p_installation_date,
    coalesce(p_warranty_valid, false),
    p_photo_urls,
    v_alm,
    'active',
    v_review,
    v_confidence,
    CASE WHEN v_canon IS NULL THEN 'not_applicable' ELSE 'unchecked' END,
    CASE
      WHEN v_canon IS NULL THEN jsonb_build_array('manufacturer_serial_not_recorded', p_missing_serial_reason)
      WHEN v_catalog_status <> 'linked' THEN jsonb_build_array('catalog_unlinked')
      ELSE '[]'::jsonb
    END,
    p_registration_source,
    p_idempotency_key,
    p_site_label
  )
  RETURNING * INTO v_new;

  -- Owner-visible registration event: no foreign case ids / match indicators
  INSERT INTO public.machine_identity_events (
    machine_id, actor_id, actor_role, event_type, provenance,
    after_values, reason, visibility
  ) VALUES (
    v_new.id, v_uid, v_role, 'registered', p_registration_source,
    jsonb_build_object(
      'identity_confidence', v_new.identity_confidence,
      'identity_review_status', v_new.identity_review_status,
      'catalog_link_status', v_new.catalog_link_status,
      'payload_fp', v_payload_fp
    ),
    p_missing_serial_reason,
    'owner_visible'
  );

  -- Staff-only duplicate-case trail (never customer-visible history)
  IF v_case_id IS NOT NULL THEN
    INSERT INTO public.machine_identity_events (
      machine_id, actor_id, actor_role, event_type, provenance,
      after_values, reason, visibility
    ) VALUES (
      v_new.id, v_uid, v_role, 'duplicate_case_opened', 'duplicate_detection',
      jsonb_build_object(
        'duplicate_case_id', v_case_id,
        'match_kind', CASE
          WHEN v_foreign_exact THEN 'foreign_exact_canonical'
          WHEN v_foreign_sep THEN 'foreign_separator_insensitive'
          ELSE 'unspecified'
        END,
        'separator_insensitive_flag', v_foreign_sep,
        -- candidate id is staff-only; never returned to customers
        'candidate_machine_id', CASE WHEN v_foreign_exact THEN v_other.id ELSE NULL END
      ),
      'Staff review case; customer response unchanged',
      'staff_only'
    );
  END IF;

  -- Customer response depends only on authorized (own) review state.
  -- Foreign matches must not flip needs_staff_review / review status here.
  RETURN jsonb_build_object(
    'machine_id', v_new.id,
    'idempotent', false,
    'identity_review_status', v_new.identity_review_status,
    'identity_confidence', v_new.identity_confidence,
    'catalog_link_status', v_new.catalog_link_status,
    'provisional_asset_ref', CASE
      WHEN public.machine_is_staff() THEN v_new.provisional_asset_ref
      ELSE NULL
    END,
    'needs_staff_review', (v_review = 'duplicate_review' AND v_own_sep_review),
    'message', 'registered'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.machine_duplicate_detect(
  p_serial_raw text,
  p_brand text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_canon text := public.machine_serial_canonical_v1(p_serial_raw);
  v_sep text := public.machine_serial_separator_insensitive_v1(p_serial_raw);
  v_staff boolean := public.machine_is_staff();
  v_own jsonb := '[]'::jsonb;
  v_staff_hits jsonb := '[]'::jsonb;
  v_flag_own boolean := false;
  v_flag_staff boolean := false;
  v_foreign_exact boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF v_canon IS NULL THEN
    RETURN jsonb_build_object(
      'own_matches', '[]'::jsonb,
      'staff_matches', '[]'::jsonb,
      'review_flag_separator_insensitive', false,
      'foreign_match_exists', NULL
    );
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'machine_id', m.id,
    'identity_lifecycle', m.identity_lifecycle,
    'identity_review_status', m.identity_review_status,
    'model', m.model
  ) ORDER BY m.created_at), '[]'::jsonb)
  INTO v_own
  FROM public.machines m
  WHERE m.as002b3_center_id IS NULL AND m.owner_id = v_uid
    AND m.serial_canonical = v_canon
    AND coalesce(m.brand, '') = coalesce(p_brand, '');

  -- Customer-visible sep flag: authorized (own) records only
  SELECT EXISTS (
    SELECT 1 FROM public.machines m
    WHERE m.as002b3_center_id IS NULL AND m.owner_id = v_uid
      AND public.machine_serial_separator_insensitive_v1(m.serial_number_raw) = v_sep
      AND m.serial_canonical IS DISTINCT FROM v_canon
      AND coalesce(m.brand, '') = coalesce(p_brand, '')
  ) INTO v_flag_own;

  IF v_staff THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'machine_id', m.id,
      'identity_lifecycle', m.identity_lifecycle,
      'identity_review_status', m.identity_review_status,
      'model', m.model,
      'registration_year', extract(year FROM m.created_at)::int,
      'masked_serial', CASE
        WHEN m.serial_number_raw IS NULL THEN NULL
        WHEN length(m.serial_number_raw) <= 4 THEN '****'
        ELSE repeat('*', greatest(length(m.serial_number_raw) - 4, 0)) || right(m.serial_number_raw, 4)
      END
      -- owner_id intentionally omitted from default staff list payload for least disclosure
    ) ORDER BY m.created_at), '[]'::jsonb)
    INTO v_staff_hits
    FROM public.machines m
    WHERE m.as002b3_center_id IS NULL AND m.serial_canonical = v_canon
      AND coalesce(m.brand, '') = coalesce(p_brand, '');
    -- Includes retired by design (no lifecycle filter)

    SELECT EXISTS (
      SELECT 1 FROM public.machines m
      WHERE m.as002b3_center_id IS NULL AND public.machine_serial_separator_insensitive_v1(m.serial_number_raw) = v_sep
        AND m.serial_canonical IS DISTINCT FROM v_canon
        AND coalesce(m.brand, '') = coalesce(p_brand, '')
    ) INTO v_flag_staff;

    SELECT EXISTS (
      SELECT 1 FROM public.machines m
      WHERE m.as002b3_center_id IS NULL AND m.serial_canonical = v_canon
        AND coalesce(m.brand, '') = coalesce(p_brand, '')
        AND m.owner_id IS DISTINCT FROM v_uid
    ) INTO v_foreign_exact;
  END IF;

  RETURN jsonb_build_object(
    'own_matches', v_own,
    'staff_matches', CASE WHEN v_staff THEN v_staff_hits ELSE '[]'::jsonb END,
    -- Customers: own-only sep flag. Staff: fleet advisory flag.
    'review_flag_separator_insensitive', CASE
      WHEN v_staff THEN v_flag_staff
      ELSE v_flag_own
    END,
    -- Cross-customer existence never returned to non-staff (NULL, not false):
    'foreign_match_exists', CASE WHEN v_staff THEN v_foreign_exact ELSE NULL END
  );
END;
$$;

COMMIT;
