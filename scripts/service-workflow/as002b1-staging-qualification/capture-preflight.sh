#!/usr/bin/env bash
# AS-002B1 staging qualification — pre-flight capture + prerequisite verification.
# Reads STAGING_DB_URL from the environment. Never logs credentials.
# Captures SANITIZED, SCOPED catalog + ledger evidence only (no full schema dump).
# Stops on any missing dependency (pgcrypto, full-width ticket-number trigger,
# link_ticket_machine, governance audit, required tables).
set -euo pipefail

# Fail-closed DB target validation (B4) before any connection.
STAGING_PROJECT_REF="${STAGING_PROJECT_REF:-apnmoevmvihfzcnttctx}"
PROD_PROJECT_REF="${PROD_PROJECT_REF:-shfsebdncjnncqqnewfj}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
"$SCRIPT_DIR/validate-db-target.sh"

OUT="${GITHUB_WORKSPACE:-.}/.artifacts/as002b1-staging-qualification"
mkdir -p "$OUT"
: > "$OUT/00_preflight.log"

log() { echo "$@" | tee -a "$OUT/00_preflight.log"; }

log "== prerequisite verification =="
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

check "pgcrypto extension" \
  "SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname='pgcrypto')"
check "service_tickets table" \
  "SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='service_tickets')"
check "profiles table" \
  "SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='profiles')"
check "machines table" \
  "SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='machines')"
check "ticket_governance_audit table" \
  "SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='ticket_governance_audit')"
check "full-width ticket-number trigger (enabled)" \
  "SELECT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.service_tickets'::regclass AND tgname='service_tickets_assign_ticket_number_bi' AND tgenabled <> 'D')"
check "ticket-number allocator function" \
  "SELECT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='service_tickets_assign_ticket_number')"
check "link_ticket_machine function" \
  "SELECT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='link_ticket_machine')"

log "== scoped ledger capture (migration versions only) =="
psql "$STAGING_DB_URL" -Atc \
  "SELECT version || ' ' || COALESCE(name, '') FROM supabase_migrations.schema_migrations ORDER BY version" \
  > "$OUT/pre_ledger.txt" 2>>"$OUT/00_preflight.log"

log "== scoped catalog capture (migration-relevant objects only) =="
{
  echo "== create_service_ticket (pre) =="
  psql "$STAGING_DB_URL" -Atc \
    "SELECT 'present' FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='create_service_ticket' LIMIT 1"
  echo "== idempotency columns (pre) =="
  psql "$STAGING_DB_URL" -Atc \
    "SELECT column_name || ':' || data_type FROM information_schema.columns WHERE table_schema='public' AND table_name='service_tickets' AND column_name LIKE 'creation_%' ORDER BY column_name"
  echo "== idempotency index (pre) =="
  psql "$STAGING_DB_URL" -Atc \
    "SELECT indexname FROM pg_indexes WHERE schemaname='public' AND tablename='service_tickets' AND indexname='idx_service_tickets_creation_idempotency'"
  echo "== service_tickets RLS (pre) =="
  psql "$STAGING_DB_URL" -Atc \
    "SELECT relrowsecurity FROM pg_class WHERE oid='public.service_tickets'::regclass"
} > "$OUT/pre_catalog.txt" 2>>"$OUT/00_preflight.log"

log "preflight complete"
