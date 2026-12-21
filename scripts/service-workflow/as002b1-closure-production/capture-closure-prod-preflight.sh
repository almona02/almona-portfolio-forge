#!/usr/bin/env bash
# AS-002B1 closure production — preflight capture + prerequisite verification.
# Reads PROD_DB_URL from the environment. Never logs credentials.
# Verifies the three previously-qualified intake ledger version/name pairs, the
# canonical RPC, service_tickets, governance audit, the seven private helper
# signatures and the authorized scheduler entry BEFORE any closure mutation.
# Aborts before mutation if any prerequisite is absent.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PARENT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
CLOSURE_STAGING="$PARENT_DIR/as002b1-closure-staging"
PROD_CUTOVER="$PARENT_DIR/as002b1-production-cutover"

# Fail-closed PRODUCTION target validation before any connection.
PROD_PROJECT_REF="${PROD_PROJECT_REF:-shfsebdncjnncqqnewfj}"
STAGING_PROJECT_REF="${STAGING_PROJECT_REF:-apnmoevmvihfzcnttctx}"
"$PROD_CUTOVER/validate-prod-target.sh"

# catalog-verify-closure.sh reads STAGING_DB_URL; alias the production URL to it.
export STAGING_DB_URL="${PROD_DB_URL}"

# shellcheck source=../as002b1-closure-staging/catalog-verify-closure.sh
source "$CLOSURE_STAGING/catalog-verify-closure.sh"

OUT="${GITHUB_WORKSPACE:-.}/.artifacts/as002b1-closure-production"
mkdir -p "$OUT"
: > "$OUT/00_preflight.log"

log() { echo "$@" | tee -a "$OUT/00_preflight.log"; }

log "== closure prerequisite verification =="
check() {
  local label="$1" query="$2"
  local val
  if ! val="$(psql "$PROD_DB_URL" -Atc "$query" 2>>"$OUT/00_preflight.log")"; then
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
for sig in "${HELPER_SIGS[@]}"; do
  check "helper present: ${sig#admin_private.}" "SELECT to_regprocedure('$sig') IS NOT NULL"
done
check "authorized scheduler entry present" \
  "SELECT to_regprocedure('admin_private.coverage_scheduler_clock_wake(date)') IS NOT NULL"

log "== previously-qualified AS-002B1 intake ledger version/name verification =="
check_ledger_pair() {
  local version="$1" name="$2" got
  if ! got="$(psql "$PROD_DB_URL" -Atc "SELECT version || ' ' || COALESCE(name, '') FROM supabase_migrations.schema_migrations WHERE version='$version'" 2>>"$OUT/00_preflight.log")"; then
    log "  QUERY-ERROR: ledger $version"
    echo "::error::ledger query failed for $version"
    exit 1
  fi
  if [ "$got" = "$version $name" ]; then
    log "  ok: ledger $version $name"
  else
    log "  MISSING: ledger $version $name (got '$got')"
    echo "::error::missing previously-qualified intake ledger entry: $version $name"
    exit 1
  fi
}
check_ledger_pair "20261220003333" "as001r_ticket_number_full_width"
check_ledger_pair "20261220010000" "as002b1_create_service_ticket_rpc"
check_ledger_pair "20261221000000" "as002b1_create_service_ticket_rpc_privilege_remediation"

log "== scoped ledger capture (migration versions only) =="
psql "$PROD_DB_URL" -Atc \
  "SELECT version || ' ' || COALESCE(name, '') FROM supabase_migrations.schema_migrations ORDER BY version" \
  > "$OUT/pre_ledger.txt" 2>>"$OUT/00_preflight.log"

log "preflight complete"
