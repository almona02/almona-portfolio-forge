#!/usr/bin/env bash
# Shared catalog verification for the AS-002B1 create_service_ticket pipeline.
# Sourced by apply-migration.sh and the disposable tests.
#
# Three migration-specific groups plus a combined gate. Each query must print
# exactly 't'. Reads STAGING_DB_URL from the environment.
set -euo pipefail

# Full-width allocator prerequisite (20261220003333).
VERIFY_FULLWIDTH=(
  "full-width allocator body (md5)|SELECT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='service_tickets_assign_ticket_number' AND md5(replace(p.prosrc, chr(13), ''))='3d219146b63b7fbbf585f49e957e236f')"
  "full-width allocator BEFORE INSERT trigger enabled|SELECT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.service_tickets'::regclass AND tgname='service_tickets_assign_ticket_number_bi' AND (tgtype & 2) > 0 AND (tgtype & 4) > 0 AND tgenabled <> 'D')"
)

# Canonical intake migration (20261220010000).
VERIFY_INTAKE=(
  "create_service_ticket exact regprocedure (20 args)|SELECT to_regprocedure('public.create_service_ticket(text,text,text,text,text,text,text,text,text,uuid,text,text,text,jsonb,uuid,uuid,uuid,text,uuid,text)') IS NOT NULL"
  "create_service_ticket SECURITY DEFINER|SELECT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='create_service_ticket' AND p.prosecdef)"
  "create_service_ticket fixed search_path|SELECT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='create_service_ticket' AND p.proconfig @> ARRAY['search_path=pg_catalog, public'])"
  "create_service_ticket returns service_tickets|SELECT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='create_service_ticket' AND pg_get_function_result(p.oid)='service_tickets')"
  "create_service_ticket authenticated EXECUTE|SELECT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='create_service_ticket' AND has_function_privilege('authenticated', p.oid, 'EXECUTE'))"
  "creation_idempotency_key text column|SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='service_tickets' AND column_name='creation_idempotency_key' AND data_type='text')"
  "creation_actor_id uuid column|SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='service_tickets' AND column_name='creation_actor_id' AND data_type='uuid')"
  "creation_payload_hash text column|SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='service_tickets' AND column_name='creation_payload_hash' AND data_type='text')"
  "idempotency index unique (actor,key) on service_tickets partial|SELECT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class idx ON idx.oid=i.indexrelid JOIN pg_class tbl ON tbl.oid=i.indrelid JOIN pg_namespace n ON n.oid=tbl.relnamespace WHERE n.nspname='public' AND tbl.relname='service_tickets' AND idx.relname='idx_service_tickets_creation_idempotency' AND i.indisunique AND i.indpred IS NOT NULL AND pg_get_indexdef(i.indexrelid) LIKE '%(creation_actor_id, creation_idempotency_key)%' AND pg_get_expr(i.indpred, i.indrelid) ILIKE '%creation_idempotency_key%' AND pg_get_expr(i.indpred, i.indrelid) ILIKE '%NOT NULL%')"
)

# Privilege remediation (20261221000000): explicit anon/PUBLIC EXECUTE absence,
# accounting for default ACLs via aclexplode(coalesce(proacl, acldefault(...))).
VERIFY_REMEDIATION=(
  "create_service_ticket no anon EXECUTE (aclexplode)|SELECT NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) acl WHERE n.nspname='public' AND p.proname='create_service_ticket' AND acl.privilege_type='EXECUTE' AND acl.grantee = 'anon'::regrole)"
  "create_service_ticket no PUBLIC EXECUTE (aclexplode)|SELECT NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) acl WHERE n.nspname='public' AND p.proname='create_service_ticket' AND acl.privilege_type='EXECUTE' AND acl.grantee = 0)"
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

verify_fullwidth() { run_group fullwidth VERIFY_FULLWIDTH "$1"; }
verify_intake() { run_group intake VERIFY_INTAKE "$1"; }
verify_remediation() { run_group remediation VERIFY_REMEDIATION "$1"; }
verify_catalog() {
  local logfile="${1:-/dev/null}"
  verify_fullwidth "$logfile" && verify_intake "$logfile" && verify_remediation "$logfile"
}
