#!/usr/bin/env bash
# Executes EVERY actual catalog verification query (catalog-verify.sh) against
# disposable PG17 with the migration applied. Reads STAGING_DB_URL via the
# disposable cluster. No connected execution.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
PGBIN="/c/Program Files/PostgreSQL/17/bin"
export PATH="$PGBIN:$PATH"
PORT="55445"
DATADIR="$ROOT/.artifacts/as002b1/_catalog_cluster"
DB="as002b1_catalog"

source "$HERE/catalog-verify.sh"

cleanup() {
  "$PGBIN/pg_ctl" -D "$DATADIR" stop -m fast >/dev/null 2>&1 || true
  rm -rf "$DATADIR"
}
trap cleanup EXIT

mkdir -p "$(dirname "$DATADIR")"
rm -rf "$DATADIR"
"$PGBIN/initdb" -D "$DATADIR" -E UTF8 -U postgres -A trust >/dev/null 2>&1
"$PGBIN/pg_ctl" -D "$DATADIR" -o "-p $PORT -c listen_addresses=127.0.0.1" -l "$(dirname "$DATADIR")/catalog_cluster.log" start >/dev/null 2>&1

psql -h 127.0.0.1 -p "$PORT" -U postgres -d postgres -c "DROP DATABASE IF EXISTS $DB;" >/dev/null 2>&1
psql -h 127.0.0.1 -p "$PORT" -U postgres -d postgres -c "CREATE DATABASE $DB;" >/dev/null 2>&1

echo "== applying rehearsal base =="
psql -h 127.0.0.1 -p "$PORT" -U postgres -d "$DB" -v ON_ERROR_STOP=1 -f "$ROOT/scripts/service-workflow/as002b1_rehearsal_base.sql" >/dev/null 2>&1
echo "== applying qualified full-width allocator (production-identical body) =="
psql -h 127.0.0.1 -p "$PORT" -U postgres -d "$DB" -v ON_ERROR_STOP=1 -f "$ROOT/supabase/migrations/20261220003333_as001r_ticket_number_full_width.sql" >/dev/null 2>&1
echo "== applying create_service_ticket migration =="
psql -h 127.0.0.1 -p "$PORT" -U postgres -d "$DB" -v ON_ERROR_STOP=1 -f "$ROOT/supabase/migrations/20261220010000_as002b1_create_service_ticket_rpc.sql" >/dev/null 2>&1

export STAGING_DB_URL="postgresql://postgres@127.0.0.1:$PORT/$DB"
LOGFILE="$(dirname "$DATADIR")/catalog_verify.log"
: > "$LOGFILE"
if verify_catalog "$LOGFILE"; then
  echo "CATALOG-VERIFY: PASS"
else
  echo "CATALOG-VERIFY: FAIL"
  cat "$LOGFILE"
  exit 1
fi
