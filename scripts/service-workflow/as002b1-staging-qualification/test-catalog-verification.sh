#!/usr/bin/env bash
# AS-002B1-STG-FIX1 disposable reconciliation test.
#
# Reproduces the actual staging failure conditions on a disposable PG17:
#   - Supabase public-schema default function ACL grants (anon EXECUTE)
#   - the old six-digit ticket-number allocator
#   - the applied-but-unrecorded intake migration state (objects exist, ledger absent)
# Then runs the reviewed migration pipeline (fresh apply + recovery), verifies all
# 13 catalog assertions, and reruns to prove idempotence.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
PGBIN="/c/Program Files/PostgreSQL/17/bin"
export PATH="$PGBIN:$PATH"
PORT="55448"
DATADIR="$ROOT/.artifacts/as002b1/_recon_cluster"
DB="as002b1_recon"
APPLY="$HERE/apply-migration.sh"

source "$HERE/catalog-verify.sh"

cleanup() {
  "$PGBIN/pg_ctl" -D "$DATADIR" stop -m fast >/dev/null 2>&1 || true
  rm -rf "$DATADIR"
}
trap cleanup EXIT

mkdir -p "$(dirname "$DATADIR")"
rm -rf "$DATADIR"
"$PGBIN/initdb" -D "$DATADIR" -E UTF8 -U postgres -A trust >/dev/null 2>&1
"$PGBIN/pg_ctl" -D "$DATADIR" -o "-p $PORT -c listen_addresses=127.0.0.1" -l "$(dirname "$DATADIR")/recon.log" start >/dev/null 2>&1

psql -h 127.0.0.1 -p "$PORT" -U postgres -d postgres -c "CREATE DATABASE $DB;" >/dev/null 2>&1
export STAGING_DB_URL="postgresql://postgres@127.0.0.1:$PORT/$DB"
PSQL=(psql -h 127.0.0.1 -p "$PORT" -U postgres -d "$DB")

# Supabase-managed migration ledger table.
"${PSQL[@]}" -v ON_ERROR_STOP=1 -c \
  "CREATE SCHEMA IF NOT EXISTS supabase_migrations; CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations (version text PRIMARY KEY, statements text[] DEFAULT '{}'::text[], name text);" >/dev/null 2>&1

echo "== applying rehearsal base =="
"${PSQL[@]}" -v ON_ERROR_STOP=1 -f "$ROOT/scripts/service-workflow/as002b1_rehearsal_base.sql" >/dev/null 2>&1

# Reproduce finding 1: Supabase default function ACL grants anon/PUBLIC EXECUTE.
echo "== reproducing Supabase default function ACL grants =="
"${PSQL[@]}" -v ON_ERROR_STOP=1 -c \
  "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO PUBLIC, anon, authenticated, service_role;" >/dev/null 2>&1

# Reproduce finding 2: old six-digit allocator.
echo "== reproducing old six-digit allocator =="
"${PSQL[@]}" -v ON_ERROR_STOP=1 <<'SQL' >/dev/null 2>&1
CREATE OR REPLACE FUNCTION public.service_tickets_assign_ticket_number()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_year text := to_char((timezone('utc', now())), 'YYYY');
  v_n bigint;
  v_candidate text;
BEGIN
  IF NEW.ticket_number IS NOT NULL AND btrim(NEW.ticket_number) <> '' THEN
    RETURN NEW;
  END IF;
  LOOP
    v_n := nextval('public.service_ticket_number_seq');
    v_candidate := 'TKT-' || v_year || '-' || lpad(v_n::text, 6, '0');
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.service_tickets st WHERE st.ticket_number = v_candidate);
  END LOOP;
  NEW.ticket_number := v_candidate;
  RETURN NEW;
END;
$$;
SQL

# Reproduce applied-but-unrecorded intake state: apply the intake SQL directly
# WITHOUT recording the ledger version.
echo "== reproducing applied-but-unrecorded intake state =="
"${PSQL[@]}" -v ON_ERROR_STOP=1 -f "$ROOT/supabase/migrations/20261220010000_as002b1_create_service_ticket_rpc.sql" >/dev/null 2>&1

run_runner() {
  STAGING_DB_URL="$STAGING_DB_URL" STAGING_PROJECT_REF="apnmoevmvihfzcnttctx" \
    PROD_PROJECT_REF="shfsebdncjnncqqnewfj" GITHUB_WORKSPACE="$ROOT" \
    SKIP_DB_TARGET_VALIDATION=1 bash "$APPLY" 2>&1
}

echo "== runner run 1 (fresh apply + recovery) =="
run_runner | tail -n 30

LOGFILE="$ROOT/.artifacts/as002b1/recon_verify.log"; : > "$LOGFILE"
echo "== catalog gate (13 assertions) =="
if verify_catalog "$LOGFILE"; then
  echo "CATALOG-VERIFY: PASS"
else
  echo "CATALOG-VERIFY: FAIL"; cat "$LOGFILE"; exit 1
fi

echo "== runner run 2 (idempotent rerun) =="
run_runner | tail -n 12

echo "== post-rerun catalog gate =="
if verify_catalog "$LOGFILE"; then
  echo "RERUN CATALOG-VERIFY: PASS"
else
  echo "RERUN CATALOG-VERIFY: FAIL"; cat "$LOGFILE"; exit 1
fi

echo "RECONCILIATION TEST: PASS"
