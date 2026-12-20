#!/usr/bin/env bash
# Shared catalog verification for the AS-002B1 create_service_ticket migration.
# Sourced by apply-migration.sh and test-catalog-verification.sh.
#
# Each query must print exactly 't' on success. verify_catalog() returns 0 when
# every query passes and 1 otherwise. Reads STAGING_DB_URL from the environment.
set -euo pipefail

# Exact catalog effect verification (B2). Ordered by object.
CATALOG_VERIFY=(
  "create_service_ticket exact regprocedure (20 args)|SELECT to_regprocedure('public.create_service_ticket(text,text,text,text,text,text,text,text,text,uuid,text,text,text,jsonb,uuid,uuid,uuid,text,uuid,text)') IS NOT NULL"
  "create_service_ticket SECURITY DEFINER|SELECT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='create_service_ticket' AND p.prosecdef)"
  "create_service_ticket fixed search_path|SELECT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='create_service_ticket' AND p.proconfig @> ARRAY['search_path=pg_catalog, public'])"
  "create_service_ticket returns service_tickets|SELECT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='create_service_ticket' AND pg_get_function_result(p.oid)='service_tickets')"
  "create_service_ticket authenticated EXECUTE|SELECT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='create_service_ticket' AND has_function_privilege('authenticated', p.oid, 'EXECUTE'))"
  "create_service_ticket no anon EXECUTE|SELECT NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='create_service_ticket' AND has_function_privilege('anon', p.oid, 'EXECUTE'))"
  "create_service_ticket no PUBLIC EXECUTE (aclexplode)|SELECT NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) acl WHERE n.nspname='public' AND p.proname='create_service_ticket' AND acl.grantee = 0 AND acl.privilege_type = 'EXECUTE')"
  "creation_idempotency_key text column|SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='service_tickets' AND column_name='creation_idempotency_key' AND data_type='text')"
  "creation_actor_id uuid column|SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='service_tickets' AND column_name='creation_actor_id' AND data_type='uuid')"
  "creation_payload_hash text column|SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='service_tickets' AND column_name='creation_payload_hash' AND data_type='text')"
  "idempotency index unique (actor,key) on service_tickets partial|SELECT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class idx ON idx.oid=i.indexrelid JOIN pg_class tbl ON tbl.oid=i.indrelid JOIN pg_namespace n ON n.oid=tbl.relnamespace WHERE n.nspname='public' AND tbl.relname='service_tickets' AND idx.relname='idx_service_tickets_creation_idempotency' AND i.indisunique AND i.indpred IS NOT NULL AND pg_get_indexdef(i.indexrelid) LIKE '%(creation_actor_id, creation_idempotency_key)%' AND pg_get_expr(i.indpred, i.indrelid) ILIKE '%creation_idempotency_key%' AND pg_get_expr(i.indpred, i.indrelid) ILIKE '%NOT NULL%')"
  "full-width allocator body (md5)|SELECT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='service_tickets_assign_ticket_number' AND md5(replace(p.prosrc, chr(13), ''))='3d219146b63b7fbbf585f49e957e236f')"
  "full-width allocator BEFORE INSERT trigger enabled|SELECT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.service_tickets'::regclass AND tgname='service_tickets_assign_ticket_number_bi' AND (tgtype & 2) > 0 AND (tgtype & 4) > 0 AND tgenabled <> 'D')"
)

verify_catalog() {  # verify_catalog [logfile]; returns 0 on success, 1 on failure
  local logfile="${1:-/dev/null}"
  local all_ok=1
  for entry in "${CATALOG_VERIFY[@]}"; do
    IFS='|' read -r label query <<< "$entry"
    local val
    if ! val="$(psql "$STAGING_DB_URL" -Atc "$query" 2>>"$logfile")"; then
      echo "  QUERY-ERROR: $label" | tee -a "$logfile" >/dev/null
      all_ok=0
      continue
    fi
    if [ "$val" = "t" ]; then
      echo "  ok: $label" | tee -a "$logfile" >/dev/null
    else
      echo "  MISSING: $label (got '$val')" | tee -a "$logfile" >/dev/null
      all_ok=0
    fi
  done
  [ "$all_ok" = "1" ]
}
