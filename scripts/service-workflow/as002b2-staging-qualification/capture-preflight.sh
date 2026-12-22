#!/usr/bin/env bash
# AS-002B2 staging qualification — pre-flight capture + prerequisite verification.
# Reads STAGING_DB_URL from the environment. Never logs credentials.
# Captures SANITIZED, SCOPED catalog + ledger evidence only (no full schema dump).
# Stops on any missing dependency: pgcrypto, Supabase auth functions, profiles,
# and the AS-002B1 intake + authority-closure ledger versions. Also verifies the
# AS-002B2 tables are absent before apply (no historical replay).
set -euo pipefail

STAGING_PROJECT_REF="${STAGING_PROJECT_REF:-apnmoevmvihfzcnttctx}"
PROD_PROJECT_REF="${PROD_PROJECT_REF:-shfsebdncjnncqqnewfj}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
bash "$SCRIPT_DIR/../as002b1-staging-qualification/validate-db-target.sh"

OUT="${GITHUB_WORKSPACE:-.}/.artifacts/as002b2-staging-qualification"
mkdir -p "$OUT"
: > "$OUT/00_preflight.log"

log() { echo "$@" | tee -a "$OUT/00_preflight.log"; }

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

check_absent() {
  local label="$1" query="$2"
  local val
  if ! val="$(psql "$STAGING_DB_URL" -Atc "$query" 2>>"$OUT/00_preflight.log")"; then
    log "  QUERY-ERROR: $label"
    echo "::error::absence query failed: $label"
    exit 1
  fi
  if [ "$val" = "f" ]; then
    log "  ok (absent): $label"
  else
    log "  present (reconciliation evidence): $label (got '$val')"
  fi
}

log "== prerequisite verification =="
check "pgcrypto extension" \
  "SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname='pgcrypto')"
check "auth schema + auth.uid()" \
  "SELECT to_regprocedure('auth.uid()') IS NOT NULL"
check "auth.jwt()" \
  "SELECT to_regprocedure('auth.jwt()') IS NOT NULL"
check "profiles table" \
  "SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='profiles')"
check "profiles.role column" \
  "SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='profiles' AND column_name='role')"
check "AS-002B1 canonical intake RPC present" \
  "SELECT to_regprocedure('public.create_service_ticket(text,text,text,text,text,text,text,text,text,uuid,text,text,text,jsonb,uuid,uuid,uuid,text,uuid,text)') IS NOT NULL"

log "== AS-002B1 ledger prerequisites (intake + authority closure) =="
for v in 20261220010000 20261221000000 20261221010000 20261221020000; do
  check "ledger has $v" \
    "SELECT EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version='$v')"
done

log "== AS-002B2 pre-apply state capture (record-only; no historical replay is enforced by apply-migration.sh) =="
check_absent "service_centers table present" \
  "SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='service_centers')"
check_absent "service_customer_parties table present" \
  "SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='service_customer_parties')"
check_absent "register_service_customer_party RPC present" \
  "SELECT to_regprocedure('public.register_service_customer_party(uuid,text,text,text,text,text,text,text,uuid[],text)') IS NOT NULL"

log "== scoped ledger capture (migration versions only) =="
psql "$STAGING_DB_URL" -Atc \
  "SELECT version || ' ' || COALESCE(name, '') FROM supabase_migrations.schema_migrations ORDER BY version" \
  > "$OUT/pre_ledger.txt" 2>>"$OUT/00_preflight.log"

log "== scoped catalog capture (AS-002B2-relevant objects only) =="
{
  echo "== eight public RPCs (pre) =="
  psql "$STAGING_DB_URL" -Atc \
    "SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('list_employee_service_centers','search_service_customer_parties','register_service_customer_party','get_service_customer_party','correct_service_customer_party','admin_create_service_center','admin_provision_service_center_membership','admin_revoke_service_center_membership') ORDER BY p.proname"
  echo "== five tables (pre) =="
  psql "$STAGING_DB_URL" -Atc \
    "SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_name IN ('service_centers','service_center_memberships','service_center_membership_events','service_customer_parties','service_customer_party_audit') ORDER BY table_name"
} > "$OUT/pre_catalog.txt" 2>>"$OUT/00_preflight.log"

log "preflight complete"
