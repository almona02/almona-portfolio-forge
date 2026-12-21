#!/usr/bin/env bash
# AS-002B1 closure staging — pre-flight capture + closure prerequisite verification.
# Reads STAGING_DB_URL from the environment. Never logs credentials.
# Captures SANITIZED, SCOPED closure catalog + ledger evidence only (no full dump).
# Stops on any missing prerequisite (canonical RPC, service_tickets, the seven
# private helpers, the scheduler entry point, governance audit).
set -euo pipefail

STAGING_PROJECT_REF="${STAGING_PROJECT_REF:-apnmoevmvihfzcnttctx}"
PROD_PROJECT_REF="${PROD_PROJECT_REF:-shfsebdncjnncqqnewfj}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
"$SCRIPT_DIR/../as002b1-staging-qualification/validate-db-target.sh"

OUT="${GITHUB_WORKSPACE:-.}/.artifacts/as002b1-closure-staging"
mkdir -p "$OUT"
: > "$OUT/00_preflight.log"

log() { echo "$@" | tee -a "$OUT/00_preflight.log"; }

# shellcheck source=./catalog-verify-closure.sh
source "$SCRIPT_DIR/catalog-verify-closure.sh"

log "== closure prerequisite verification =="
check() {
  local label="$1" query="$2"
  local val
  if ! val="$(psql "$STAGING_DB_URL" -Atc "$query" 2>>"$OUT/00_preflight.log")"; then
    log "  QUERY-ERROR: $label"
    echo "::error::prerequisite query failed: $label"
    exit 1
  fi
  if [ "$val" = "t" ]; then
    log "  ok: $label"
  else
    log "  MISSING: $label (got '$val')"
    echo "::error::missing prerequisite: $label"
    exit 1
  fi
}

check "service_tickets table" \
  "SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='service_tickets')"
check "canonical create_service_ticket RPC present (20 args)" \
  "SELECT to_regprocedure('public.create_service_ticket(text,text,text,text,text,text,text,text,text,uuid,text,text,text,jsonb,uuid,uuid,uuid,text,uuid,text)') IS NOT NULL"
check "ticket_governance_audit table" \
  "SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='ticket_governance_audit')"

# Seven private helper signatures must already exist (they are the R1/R2 subject).
for sig in "${HELPER_SIGS[@]}"; do
  check "helper present: ${sig#admin_private.}" "SELECT to_regprocedure('$sig') IS NOT NULL"
done
check "authorized scheduler entry present" \
  "SELECT to_regprocedure('admin_private.coverage_scheduler_clock_wake(date)') IS NOT NULL"

log "== previously-qualified AS-002B1 migration ledger verification =="
check_ledger() {
  local version="$1"
  local got
  if ! got="$(psql "$STAGING_DB_URL" -Atc "SELECT version FROM supabase_migrations.schema_migrations WHERE version='$version'" 2>>"$OUT/00_preflight.log")"; then
    log "  QUERY-ERROR: ledger $version"
    echo "::error::ledger query failed for $version"
    exit 1
  fi
  if [ "$got" = "$version" ]; then
    log "  ok: ledger $version"
  else
    log "  MISSING: ledger $version (got '$got')"
    echo "::error::missing previously-qualified migration ledger entry: $version"
    exit 1
  fi
}
check_ledger "20261220003333"
check_ledger "20261220010000"
check_ledger "20261221000000"

log "== scoped ledger capture (migration versions only) =="
psql "$STAGING_DB_URL" -Atc \
  "SELECT version || ' ' || COALESCE(name, '') FROM supabase_migrations.schema_migrations ORDER BY version" \
  > "$OUT/pre_ledger.txt" 2>>"$OUT/00_preflight.log"

log "== scoped closure catalog capture (pre) =="
{
  echo "== service_tickets table privileges (pre) =="
  psql "$STAGING_DB_URL" -Atc \
    "SELECT grantee || ':' || privilege_type FROM information_schema.role_table_grants WHERE table_schema='public' AND table_name='service_tickets' AND privilege_type IN ('INSERT','UPDATE','SELECT') ORDER BY grantee, privilege_type"
  echo "== helper EXECUTE privileges (pre, direct only) =="
  for sig in "${HELPER_SIGS[@]}"; do
    psql "$STAGING_DB_URL" -Atc \
      "SELECT '${sig}' || ' -> ' || coalesce(string_agg(grantee::regrole::text, ','), 'none') FROM (SELECT acl.grantee FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) acl WHERE p.oid='${sig}'::regprocedure AND acl.privilege_type='EXECUTE' AND acl.grantee <> p.proowner) g"
  done
  echo "== scheduler entry EXECUTE privileges (pre) =="
  psql "$STAGING_DB_URL" -Atc \
    "SELECT coalesce(string_agg(grantee::regrole::text, ','), 'none') FROM (SELECT acl.grantee FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) acl WHERE p.oid='admin_private.coverage_scheduler_clock_wake(date)'::regprocedure AND acl.privilege_type='EXECUTE' AND acl.grantee <> p.proowner) g"
  echo "== service_tickets RLS enabled (pre) =="
  psql "$STAGING_DB_URL" -Atc \
    "SELECT relrowsecurity FROM pg_class WHERE oid='public.service_tickets'::regclass"
} > "$OUT/pre_catalog.txt" 2>>"$OUT/00_preflight.log"

log "preflight complete"
