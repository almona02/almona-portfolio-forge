-- AS-002B3-SEC-01: contain two legacy definer RPCs observed in production.
-- Forward-only; never create the legacy functions on environments without them.
-- Do not use these legacy functions for untrusted snapshots. This is an ACL
-- containment, not a redesign of the backup/restore contract.
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

DO $sec01$
DECLARE
    v_create oid := to_regprocedure('public.create_fabricator_backup(uuid,text,text,text,text[])');
    v_restore oid := to_regprocedure('public.restore_fabricator_backup(uuid,uuid,text)');
    v_count integer;
    v_owner oid := to_regrole('postgres');
    v_role text;
    v_fn oid;
    v_create_def text;
    v_restore_def text;
BEGIN
    IF current_user <> 'postgres' OR v_owner IS NULL THEN
        RAISE EXCEPTION 'SEC-01 requires the reviewed postgres owner' USING ERRCODE = '42501';
    END IF;

    SELECT count(*) INTO v_count
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN ('create_fabricator_backup', 'restore_fabricator_backup');

    IF v_count = 0 THEN
        RAISE NOTICE 'SEC-01: both legacy RPCs absent; no objects created';
        RETURN;
    END IF;
    IF v_count <> 2 OR v_create IS NULL OR v_restore IS NULL THEN
        RAISE EXCEPTION 'SEC-01: unexpected legacy RPC signature, overload or partial catalog';
    END IF;

    FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role', 'authenticator']
    LOOP
        IF to_regrole(v_role) IS NULL THEN
            RAISE EXCEPTION 'SEC-01: expected API role missing';
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_role AND rolsuper)
           OR pg_has_role(v_role, 'postgres', 'MEMBER') THEN
            RAISE EXCEPTION 'SEC-01: unexpected API role membership or authority';
        END IF;
    END LOOP;

    -- Confirm the specific observed definitions before changing any grants.
    -- The normalized hashes are from the exact reviewed migration and catalog.
    IF NOT EXISTS (
        SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
        WHERE p.oid = v_create AND p.proowner = v_owner AND p.prokind = 'f'
          AND l.lanname = 'plpgsql' AND p.prosecdef AND p.prorettype = 'uuid'::regtype
          AND NOT p.proretset AND p.pronargdefaults = 3
          AND NOT p.proisstrict AND NOT p.proleakproof
          AND p.provolatile = 'v' AND p.proparallel = 'u'
          AND pg_get_expr(p.proargdefaults, 0) =
              '''manual''::text, NULL::text, ARRAY[''fabricator_profiles''::text, ''fabricator_accessories''::text, ''profile_accessory_compatibility''::text, ''pricing_configurations''::text, ''material_pricing_rules''::text]'
          AND pg_get_function_identity_arguments(p.oid) =
              'p_user_id uuid, p_snapshot_name text, p_snapshot_type text, p_description text, p_tables text[]'
          AND p.proconfig = ARRAY['search_path=public, pg_temp']
          AND md5(replace(p.prosrc, E'\r\n', E'\n')) = '06945afa41b1e7a55b0dd4c0500a0011'
    ) OR NOT EXISTS (
        SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
        WHERE p.oid = v_restore AND p.proowner = v_owner AND p.prokind = 'f'
          AND l.lanname = 'plpgsql' AND p.prosecdef AND p.prorettype = 'integer'::regtype
          AND NOT p.proretset AND p.pronargdefaults = 1
          AND NOT p.proisstrict AND NOT p.proleakproof
          AND p.provolatile = 'v' AND p.proparallel = 'u'
          AND pg_get_expr(p.proargdefaults, 0) = '''merge''::text'
          AND pg_get_function_identity_arguments(p.oid) =
              'p_user_id uuid, p_snapshot_id uuid, p_restore_mode text'
          AND p.proconfig = ARRAY['search_path=public, pg_temp']
          AND md5(replace(p.prosrc, E'\r\n', E'\n')) = '6f0e21991690927052e89d49aee0cf01'
    ) THEN
        RAISE EXCEPTION 'SEC-01: legacy RPC definition or metadata drift';
    END IF;

    v_create_def := pg_get_functiondef(v_create);
    v_restore_def := pg_get_functiondef(v_restore);

    -- Accept only the observed grant principals (or a previously contained
    -- subset). Do not silently remove a new role, delegated grant or overload.
    IF EXISTS (
        SELECT 1
        FROM pg_proc p
        CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
        WHERE p.oid IN (v_create, v_restore)
          AND (a.grantor <> v_owner
               OR a.grantee NOT IN (0::oid, v_owner, to_regrole('anon')::oid,
                                    to_regrole('authenticated')::oid, to_regrole('service_role')::oid)
               OR (a.grantee <> v_owner AND a.is_grantable))
    ) THEN
        RAISE EXCEPTION 'SEC-01: unexpected legacy RPC ACL; independent review required';
    END IF;

    -- Superuser privilege checks alone cannot establish that the explicit
    -- owner ACL was preserved. Require the observed owner EXECUTE entry.
    IF EXISTS (
        SELECT 1 FROM pg_proc p
        WHERE p.oid IN (v_create, v_restore)
          AND NOT EXISTS (
              SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
              WHERE a.grantee = p.proowner AND a.privilege_type = 'EXECUTE'
          )
    ) THEN
        RAISE EXCEPTION 'SEC-01: owner ACL missing';
    END IF;

    REVOKE EXECUTE ON FUNCTION public.create_fabricator_backup(uuid,text,text,text,text[])
        FROM PUBLIC, anon, authenticated, service_role RESTRICT;
    REVOKE EXECUTE ON FUNCTION public.restore_fabricator_backup(uuid,uuid,text)
        FROM PUBLIC, anon, authenticated, service_role RESTRICT;

    -- Verify privileges within the same transaction; any failure rolls back
    -- both revocations. The owner and privileged database operators are not
    -- ordinary API callers. No GRANT is introduced.
    IF EXISTS (
        SELECT 1 FROM pg_proc p
        CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
        WHERE p.oid IN (v_create, v_restore) AND a.grantee <> v_owner
    ) THEN
        RAISE EXCEPTION 'SEC-01: non-owner function ACL remains';
    END IF;

    FOREACH v_fn IN ARRAY ARRAY[v_create, v_restore]
    LOOP
        FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role', 'authenticator']
        LOOP
            IF has_function_privilege(v_role, v_fn, 'EXECUTE') THEN
                RAISE EXCEPTION 'SEC-01: effective API EXECUTE remains';
            END IF;
        END LOOP;
        IF NOT has_function_privilege('postgres', v_fn, 'EXECUTE') THEN
            RAISE EXCEPTION 'SEC-01: owner authority changed';
        END IF;
    END LOOP;

    IF pg_get_functiondef(v_create) IS DISTINCT FROM v_create_def
       OR pg_get_functiondef(v_restore) IS DISTINCT FROM v_restore_def THEN
        RAISE EXCEPTION 'SEC-01: function definition changed';
    END IF;

    RAISE NOTICE 'SEC-01: exact legacy RPCs contained; owner ACL retained';
END
$sec01$;
COMMIT;
