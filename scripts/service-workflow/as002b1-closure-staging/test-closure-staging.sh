#!/usr/bin/env bash
# AS-002B1 closure staging — local disposable test (no connected execution).
#
# Reproduces the staging pre-state on a disposable PG17 (canonical RPC + the seven
# private scheduler helpers + RLS/grants), then runs the closure staging runner
# (preflight capture -> apply 100+200 -> closure catalog verify) and reruns to
# prove idempotence. Also verifies the two migration SHA-256 hashes.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
PGBIN="/c/Program Files/PostgreSQL/17/bin"
export PATH="$PGBIN:$PATH"
PORT="55448"
DATADIR="$ROOT/.artifacts/as002b1/_closure_stg_cluster"
DB="as002b1_closure_stg"
export STAGING_DB_URL="postgresql://postgres@127.0.0.1:$PORT/$DB"

ENFORCE_FILE="$ROOT/supabase/migrations/20261221010000_as002b1_enforce_canonical_intake.sql"
ENFORCE_SHA="46719a2c0cbc11956a7b115306346de33832409eaf2f998280b56b1bef5c2870"
REMEDIATE_FILE="$ROOT/supabase/migrations/20261221020000_as002b1_closure_privilege_remediation.sql"
REMEDIATE_SHA="1dee37e6977ba5dcc08044bfa86a9293f3ae2be2b514a2e7d79c1855304f3e4b"

echo "== migration SHA-256 verification =="
for spec in "$ENFORCE_FILE|$ENFORCE_SHA" "$REMEDIATE_FILE|$REMEDIATE_SHA"; do
  file="${spec%%|*}"; want="${spec#*|}"
  got="$(sha256sum "$file" | awk '{print $1}')"
  if [ "$got" = "$want" ]; then
    echo "  ok: $(basename "$file")"
  else
    echo "  FAIL: $(basename "$file") (expected $want, got $got)"; exit 1
  fi
done

cleanup() {
  "$PGBIN/pg_ctl" -D "$DATADIR" stop -m fast >/dev/null 2>&1 || true
  rm -rf "$DATADIR"
}
trap cleanup EXIT

mkdir -p "$(dirname "$DATADIR")"; rm -rf "$DATADIR"
"$PGBIN/initdb" -D "$DATADIR" -E UTF8 -U postgres -A trust >/dev/null 2>&1
"$PGBIN/pg_ctl" -D "$DATADIR" -o "-p $PORT -c listen_addresses=127.0.0.1" -l "$(dirname "$DATADIR")/closure_stg.log" start >/dev/null 2>&1
psql -h 127.0.0.1 -p "$PORT" -U postgres -d postgres -c "CREATE DATABASE $DB;" >/dev/null 2>&1
PSQL=(psql -h 127.0.0.1 -p "$PORT" -U postgres -d "$DB")

"${PSQL[@]}" -v ON_ERROR_STOP=1 -c \
  "CREATE SCHEMA IF NOT EXISTS supabase_migrations; CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations (version text PRIMARY KEY, statements text[] DEFAULT '{}'::text[], name text);" >/dev/null 2>&1

# Record the three previously-qualified AS-002B1 migration ledger entries (applied by
# the intake PR #194) so the preflight ledger verification passes.
"${PSQL[@]}" -v ON_ERROR_STOP=1 -c \
  "INSERT INTO supabase_migrations.schema_migrations (version, statements, name) VALUES
     ('20261220003333', '{}'::text[], 'as001r_ticket_number_full_width'),
     ('20261220010000', '{}'::text[], 'as002b1_create_service_ticket_rpc'),
     ('20261221000000', '{}'::text[], 'as002b1_create_service_ticket_rpc_privilege_remediation')
   ON CONFLICT (version) DO NOTHING;" >/dev/null 2>&1

echo "== staging pre-state (base + intake + closure prereqs + scheduler helpers) =="
"${PSQL[@]}" -v ON_ERROR_STOP=1 -f "$ROOT/scripts/service-workflow/as002b1_rehearsal_base.sql" >/dev/null 2>&1
"${PSQL[@]}" -v ON_ERROR_STOP=1 -f "$ROOT/supabase/migrations/20261220010000_as002b1_create_service_ticket_rpc.sql" >/dev/null 2>&1
"${PSQL[@]}" -v ON_ERROR_STOP=1 -f "$ROOT/supabase/migrations/20261221000000_as002b1_create_service_ticket_rpc_privilege_remediation.sql" >/dev/null 2>&1
"${PSQL[@]}" -v ON_ERROR_STOP=1 -f "$ROOT/scripts/service-workflow/as002b1-closure/closure_prereqs.sql" >/dev/null 2>&1

# The five remaining coverage_scheduler_* helpers + the authorized scheduler entry
# point (minimal bodies; exact signatures so to_regprocedure resolves).
"${PSQL[@]}" -v ON_ERROR_STOP=1 <<'SQL' >/dev/null 2>&1
CREATE OR REPLACE FUNCTION admin_private.coverage_scheduler_lock_keys()
RETURNS TABLE(k1 bigint, k2 bigint) LANGUAGE sql STABLE SET search_path = pg_catalog, public
AS $$ SELECT 0::bigint, 0::bigint $$;
CREATE OR REPLACE FUNCTION admin_private.coverage_scheduler_assert_operator()
RETURNS void LANGUAGE sql STABLE SET search_path = pg_catalog, public, admin_private
AS $$ SELECT 1 WHERE false $$;
CREATE OR REPLACE FUNCTION admin_private.coverage_scheduler_resolve_continuation(p_trigger text, p_coverage_id uuid, p_next_sequence integer)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog, public
AS $$ SELECT '{}'::jsonb $$;
CREATE OR REPLACE FUNCTION admin_private.coverage_scheduler_last_continuation()
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog, public
AS $$ SELECT '{}'::jsonb $$;
CREATE OR REPLACE FUNCTION admin_private.coverage_scheduler_generate_slice(p_as_of date, p_exec_actor uuid, p_batch_limit integer, p_continue_coverage_id uuid, p_continue_sequence integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, admin_private
AS $$ BEGIN RETURN '{}'::jsonb; END $$;
CREATE OR REPLACE FUNCTION admin_private.coverage_scheduler_clock_wake(p_as_of date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, admin_private
AS $$ BEGIN RETURN '{}'::jsonb; END $$;
REVOKE ALL ON FUNCTION admin_private.coverage_scheduler_clock_wake(date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION admin_private.coverage_scheduler_clock_wake(date) TO service_role;
SQL

run_runner() {
  STAGING_DB_URL="$STAGING_DB_URL" STAGING_PROJECT_REF="apnmoevmvihfzcnttctx" \
    PROD_PROJECT_REF="shfsebdncjnncqqnewfj" GITHUB_WORKSPACE="$ROOT" \
    SKIP_DB_TARGET_VALIDATION=1 bash "$HERE/apply-closure-migrations.sh" 2>&1
}
run_preflight() {
  STAGING_DB_URL="$STAGING_DB_URL" STAGING_PROJECT_REF="apnmoevmvihfzcnttctx" \
    PROD_PROJECT_REF="shfsebdncjnncqqnewfj" GITHUB_WORKSPACE="$ROOT" \
    SKIP_DB_TARGET_VALIDATION=1 bash "$HERE/capture-closure-preflight.sh" 2>&1
}

echo "== preflight capture =="
run_preflight | tail -n 20

echo "== runner run 1 (fresh apply + verify-before-mark) =="
run_runner | tail -n 40

source "$HERE/catalog-verify-closure.sh"
LOGFILE="$ROOT/.artifacts/as002b1/closure_stg_verify.log"; : > "$LOGFILE"
echo "== closure catalog gate =="
if verify_closure "$LOGFILE"; then
  echo "CLOSURE-CATALOG-VERIFY: PASS"
else
  echo "CLOSURE-CATALOG-VERIFY: FAIL"; cat "$LOGFILE"; exit 1
fi

echo "== runner run 2 (idempotent rerun) =="
run_runner | tail -n 12
if verify_closure "$LOGFILE"; then
  echo "RERUN CLOSURE-CATALOG-VERIFY: PASS"
else
  echo "RERUN CLOSURE-CATALOG-VERIFY: FAIL"; cat "$LOGFILE"; exit 1
fi

echo "CLOSURE STAGING LOCAL TEST: PASS"
