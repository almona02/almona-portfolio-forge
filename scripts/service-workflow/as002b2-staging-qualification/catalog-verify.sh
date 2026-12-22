#!/usr/bin/env bash
# Shared catalog verification for the AS-002B2 service customer party migration.
# Sourced by apply-migration.sh and the disposable regression test.
#
# Verifies the eight public RPCs (exact signatures, SECURITY DEFINER, fixed
# search_path, authenticated-only EXECUTE), the five private tables (RLS enabled,
# no direct anon/authenticated/service_role privileges), the actor-scoped
# idempotency index, and the private helper presence. Each query must print
# exactly 't'. Reads STAGING_DB_URL from the environment.
set -euo pipefail

# Exact signatures for the eight public RPCs.
VERIFY_RPCS=(
  "list_employee_service_centers regprocedure|SELECT to_regprocedure('public.list_employee_service_centers()') IS NOT NULL"
  "search_service_customer_parties regprocedure|SELECT to_regprocedure('public.search_service_customer_parties(uuid,text,text,text,integer)') IS NOT NULL"
  "register_service_customer_party regprocedure|SELECT to_regprocedure('public.register_service_customer_party(uuid,text,text,text,text,text,text,text,uuid[],text)') IS NOT NULL"
  "get_service_customer_party regprocedure|SELECT to_regprocedure('public.get_service_customer_party(uuid)') IS NOT NULL"
  "correct_service_customer_party regprocedure|SELECT to_regprocedure('public.correct_service_customer_party(uuid,integer,text,text,text,text,text,text,text,uuid[],text)') IS NOT NULL"
  "admin_create_service_center regprocedure|SELECT to_regprocedure('public.admin_create_service_center(text,text,text)') IS NOT NULL"
  "admin_provision_service_center_membership regprocedure|SELECT to_regprocedure('public.admin_provision_service_center_membership(uuid,uuid)') IS NOT NULL"
  "admin_revoke_service_center_membership regprocedure|SELECT to_regprocedure('public.admin_revoke_service_center_membership(uuid,uuid)') IS NOT NULL"
)

# Every public RPC is SECURITY DEFINER, fixed search_path, authenticated EXECUTE,
# and has no anon / service_role / PUBLIC EXECUTE (default-ACL aware).
RPC_NAMES=(
  "list_employee_service_centers"
  "search_service_customer_parties"
  "register_service_customer_party"
  "get_service_customer_party"
  "correct_service_customer_party"
  "admin_create_service_center"
  "admin_provision_service_center_membership"
  "admin_revoke_service_center_membership"
)
VERIFY_RPC_AUTH=(
  "all public RPCs SECURITY DEFINER|SELECT bool_and(p.prosecdef) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname = ANY (ARRAY['list_employee_service_centers','search_service_customer_parties','register_service_customer_party','get_service_customer_party','correct_service_customer_party','admin_create_service_center','admin_provision_service_center_membership','admin_revoke_service_center_membership'])"
  "all public RPCs fixed search_path|SELECT bool_and(p.proconfig @> ARRAY['search_path=pg_catalog, public']) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname = ANY (ARRAY['list_employee_service_centers','search_service_customer_parties','register_service_customer_party','get_service_customer_party','correct_service_customer_party','admin_create_service_center','admin_provision_service_center_membership','admin_revoke_service_center_membership'])"
  "all public RPCs authenticated EXECUTE|SELECT bool_and(has_function_privilege('authenticated', p.oid, 'EXECUTE')) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname = ANY (ARRAY['list_employee_service_centers','search_service_customer_parties','register_service_customer_party','get_service_customer_party','correct_service_customer_party','admin_create_service_center','admin_provision_service_center_membership','admin_revoke_service_center_membership'])"
  "all public RPCs no anon EXECUTE|SELECT NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) acl WHERE n.nspname='public' AND p.proname = ANY (ARRAY['list_employee_service_centers','search_service_customer_parties','register_service_customer_party','get_service_customer_party','correct_service_customer_party','admin_create_service_center','admin_provision_service_center_membership','admin_revoke_service_center_membership']) AND acl.privilege_type='EXECUTE' AND acl.grantee = 'anon'::regrole)"
  "all public RPCs no service_role EXECUTE|SELECT NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) acl WHERE n.nspname='public' AND p.proname = ANY (ARRAY['list_employee_service_centers','search_service_customer_parties','register_service_customer_party','get_service_customer_party','correct_service_customer_party','admin_create_service_center','admin_provision_service_center_membership','admin_revoke_service_center_membership']) AND acl.privilege_type='EXECUTE' AND acl.grantee = 'service_role'::regrole)"
  "all public RPCs no PUBLIC EXECUTE|SELECT NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) acl WHERE n.nspname='public' AND p.proname = ANY (ARRAY['list_employee_service_centers','search_service_customer_parties','register_service_customer_party','get_service_customer_party','correct_service_customer_party','admin_create_service_center','admin_provision_service_center_membership','admin_revoke_service_center_membership']) AND acl.privilege_type='EXECUTE' AND acl.grantee = 0)"
)

TABLES=(
  "service_centers" "service_center_memberships" "service_center_membership_events"
  "service_customer_parties" "service_customer_party_audit"
)
# Built below (name-joined).
VERIFY_TABLES=(
  "five private tables present|SELECT bool_and(t) FROM (SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name=t) AS t FROM unnest(ARRAY['service_centers','service_center_memberships','service_center_membership_events','service_customer_parties','service_customer_party_audit']) AS x(t)) q"
  "five private tables RLS enabled|SELECT bool_and(relrowsecurity) FROM pg_class WHERE oid = ANY (ARRAY['public.service_centers'::regclass,'public.service_center_memberships'::regclass,'public.service_center_membership_events'::regclass,'public.service_customer_parties'::regclass,'public.service_customer_party_audit'::regclass])"
  "no anon table privileges|SELECT NOT EXISTS (SELECT 1 FROM information_schema.role_table_grants WHERE grantee='anon' AND table_schema='public' AND table_name IN ('service_centers','service_center_memberships','service_center_membership_events','service_customer_parties','service_customer_party_audit') AND privilege_type IN ('SELECT','INSERT','UPDATE','DELETE'))"
  "no authenticated table privileges|SELECT NOT EXISTS (SELECT 1 FROM information_schema.role_table_grants WHERE grantee='authenticated' AND table_schema='public' AND table_name IN ('service_centers','service_center_memberships','service_center_membership_events','service_customer_parties','service_customer_party_audit') AND privilege_type IN ('SELECT','INSERT','UPDATE','DELETE'))"
  "no service_role table privileges|SELECT NOT EXISTS (SELECT 1 FROM information_schema.role_table_grants WHERE grantee='service_role' AND table_schema='public' AND table_name IN ('service_centers','service_center_memberships','service_center_membership_events','service_customer_parties','service_customer_party_audit') AND privilege_type IN ('SELECT','INSERT','UPDATE','DELETE'))"
)

VERIFY_IDEMPOTENCY=(
  "actor-scoped idempotency partial unique index|SELECT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class idx ON idx.oid=i.indexrelid JOIN pg_class tbl ON tbl.oid=i.indrelid JOIN pg_namespace n ON n.oid=tbl.relnamespace WHERE n.nspname='public' AND tbl.relname='service_customer_parties' AND idx.relname='idx_service_customer_parties_creation_idempotency' AND i.indisunique AND i.indpred IS NOT NULL AND pg_get_indexdef(i.indexrelid) LIKE '%(created_by_employee_id, creation_idempotency_key)%')"
  "private helpers present|SELECT bool_and(to_regprocedure(p) IS NOT NULL) FROM unnest(ARRAY['admin_private.as002b2_actor_role()','admin_private.as002b2_has_center_access(uuid)','admin_private.as002b2_assert_center_access(uuid)','admin_private.as002b2_canonical_ids(uuid[])','admin_private.as002b2_acquire_duplicate_locks(uuid,text,text)','admin_private.as002b2_normalize_phone(text)','admin_private.as002b2_translate_arabic_digits(text)','admin_private.as002b2_sha256(text)']) AS x(p)"
)

# Obsolete boolean-confirmation overloads must be dropped; no column-level
# privileges may leak to anon/authenticated/service_role.
VERIFY_PRIVILEGES=(
  "obsolete register bool overload absent|SELECT to_regprocedure('public.register_service_customer_party(uuid,text,text,text,text,text,text,text,boolean,text)') IS NULL"
  "obsolete correct bool overload absent|SELECT to_regprocedure('public.correct_service_customer_party(uuid,integer,text,text,text,text,text,text,text,boolean,text)') IS NULL"
  "no column privileges on five tables|SELECT NOT EXISTS (SELECT 1 FROM information_schema.column_privileges WHERE table_schema='public' AND table_name IN ('service_centers','service_center_memberships','service_center_membership_events','service_customer_parties','service_customer_party_audit') AND grantee IN ('anon','authenticated','service_role'))"
)

# Effective privileges (inherited + PUBLIC aware): no role may hold table- or
# column-level privileges on any private table.
VERIFY_EFFECTIVE=(
  "no effective table privilege (inherited+PUBLIC)|SELECT NOT EXISTS (SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) r(role) CROSS JOIN unnest(ARRAY['service_centers','service_center_memberships','service_center_membership_events','service_customer_parties','service_customer_party_audit']) t(tbl) CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE']) p(priv) WHERE has_table_privilege(r.role, 'public.' || t.tbl, p.priv))"
  "no effective column privilege (inherited+PUBLIC)|SELECT NOT EXISTS (SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) r(role) CROSS JOIN information_schema.columns c CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','REFERENCES']) p(priv) WHERE c.table_schema = 'public' AND c.table_name IN ('service_centers','service_center_memberships','service_center_membership_events','service_customer_parties','service_customer_party_audit') AND has_column_privilege(r.role, 'public.' || c.table_name, c.column_name, p.priv))"
)

# Forward remediation 20261222010000: the stale-revision conflict must raise
# PT409 (not 40001) while preserving DETAIL = 'stale_revision'.
VERIFY_REMEDIATION=(
  "stale revision raises PT409 (no 40001)|SELECT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='correct_service_customer_party' AND position('PT409' in p.prosrc) > 0 AND position('40001' in p.prosrc) = 0 AND position('stale_revision' in p.prosrc) > 0)"
)

run_group() {  # run_group <label> <array-name> <logfile>
  local label="$1" arr="$2" logfile="${3:-/dev/null}"
  local -n entries="$arr"
  local all_ok=1 name query val
  for entry in "${entries[@]}"; do
    IFS='|' read -r name query <<< "$entry"
    if ! val="$(psql "$STAGING_DB_URL" -Atc "$query" 2>>"$logfile")"; then
      echo "  QUERY-ERROR: $name" | tee -a "$logfile" >/dev/null
      all_ok=0; continue
    fi
    if [ "$val" = "t" ]; then
      echo "  ok: $name" | tee -a "$logfile" >/dev/null
    else
      echo "  MISSING: $name (got '$val')" | tee -a "$logfile" >/dev/null
      all_ok=0
    fi
  done
  [ "$all_ok" = "1" ]
}

verify_rpcs() { run_group rpcs VERIFY_RPCS "$1"; }
verify_rpc_auth() { run_group rpc-auth VERIFY_RPC_AUTH "$1"; }
verify_tables() { run_group tables VERIFY_TABLES "$1"; }
verify_idempotency() { run_group idempotency VERIFY_IDEMPOTENCY "$1"; }
verify_privileges() { run_group privileges VERIFY_PRIVILEGES "$1"; }
verify_effective() { run_group effective VERIFY_EFFECTIVE "$1"; }
verify_remediation() { run_group remediation VERIFY_REMEDIATION "$1"; }
verify_catalog() {
  local logfile="${1:-/dev/null}"
  verify_rpcs "$logfile" && verify_rpc_auth "$logfile" && verify_tables "$logfile" && verify_idempotency "$logfile" && verify_privileges "$logfile" && verify_effective "$logfile"
}
