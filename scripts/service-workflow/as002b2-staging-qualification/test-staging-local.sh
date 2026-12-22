#!/usr/bin/env bash
# AS-002B2 staging qualification runner — local verification (no connected DB).
# Exercises every locally-runnable gate:
#   1. bash syntax on every script + YAML run-block extraction
#   2. JavaScript syntax on the managed test runner
#   3. target validation matrix (positive/negative fixtures)
#   4. produce-packet GO/NO-GO fixtures (incl. marker + summary-count + malformed)
#   5. shell-runner disposable PG: fresh apply, rerun, inconsistent-state, recovery
#   6. disposable migration apply + rerun + catalog + hosted-default ACL (198 battery)
#   7. cleanup FK dependency-order regression
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
PGBIN="${PGBIN:-/c/Program Files/PostgreSQL/17/bin}"
WORKFLOW="$ROOT/.github/workflows/as002b2-staging-qualification.yml"
PASS=0; FAIL=0

note() { echo "  $1"; }
ok() { echo "PASS $1"; PASS=$((PASS+1)); }
bad() { echo "FAIL $1"; FAIL=$((FAIL+1)); }

# --- 1. bash syntax + YAML run-block extraction ---
echo "== bash syntax =="
for f in "$HERE"/apply-migration.sh "$HERE"/capture-preflight.sh "$HERE"/catalog-verify.sh "$HERE"/produce-packet.sh; do
  if bash -n "$f" 2>/tmp/as002b2_bashn.err; then ok "bash -n $(basename "$f")"; else bad "bash -n $(basename "$f")"; cat /tmp/as002b2_bashn.err; fi
done

echo "== YAML run-block extraction =="
python - "$WORKFLOW" <<'PY' > /tmp/as002b2_run_blocks.txt
import sys, re
src = open(sys.argv[1], encoding='utf-8').read()
blocks = []
lines = src.splitlines()
i = 0
while i < len(lines):
    m = re.match(r'^(\s*)run:\s*(.*)$', lines[i])
    if m:
        indent = m.group(1); rest = m.group(2)
        if rest == '|' or rest == '>':
            j = i + 1; body = []
            while j < len(lines) and (lines[j].startswith(indent + '  ') or lines[j].strip() == ''):
                if lines[j].strip() != '': body.append(lines[j][len(indent) + 2:])
                j += 1
            blocks.append('\n'.join(body)); i = j; continue
        elif rest.strip(): blocks.append(rest.strip())
    i += 1
print('\n---BLOCK---\n'.join(blocks))
PY
if [ -s /tmp/as002b2_run_blocks.txt ]; then
  awk 'BEGIN{RS="---BLOCK---"} NF{print > "/tmp/as002b2_block_" NR ".sh"}' /tmp/as002b2_run_blocks.txt
  allok=1
  for b in /tmp/as002b2_block_*.sh; do
    [ -e "$b" ] || continue
    if ! bash -n "$b" 2>/tmp/as002b2_block.err; then allok=0; echo "  invalid run block: $(basename "$b")"; cat /tmp/as002b2_block.err; fi
  done
  [ "$allok" = "1" ] && ok "workflow run blocks bash-parse clean" || bad "workflow run blocks bash-parse"
else
  bad "no run blocks extracted from workflow"
fi

# --- 2. JavaScript syntax ---
echo "== JavaScript syntax =="
for m in "$HERE/run-managed-tests.mjs" "$HERE/anon-auth.mjs" "$HERE/test-anon-auth.mjs" "$HERE/target-validate.mjs" "$HERE/direct-read.mjs" "$HERE/test-direct-read.mjs"; do
  if node --check "$m" 2>/tmp/as002b2_node.err; then ok "node --check $(basename "$m")"; else bad "node --check $(basename "$m")"; cat /tmp/as002b2_node.err; fi
done

# --- 2b. anonymous-auth branch tests (offline) ---
echo "== anonymous-auth branch tests (offline) =="
if node "$HERE/test-anon-auth.mjs" > /tmp/as002b2_anon.log 2>&1; then ok "anon-auth offline branches"; else bad "anon-auth offline branches"; cat /tmp/as002b2_anon.log; fi

# --- 2c. direct-read / stale-revision classification (offline) ---
echo "== direct-read / stale-revision classification (offline) =="
if node "$HERE/test-direct-read.mjs" > /tmp/as002b2_direct.log 2>&1; then ok "direct-read classification branches"; else bad "direct-read classification branches"; cat /tmp/as002b2_direct.log; fi

# --- 3. target validation matrix ---
echo "== target validation matrix =="
VAL="$HERE/../as002b1-staging-qualification/validate-db-target.sh"
target_case() {
  local name="$1" want="$2" dbu="$3" skip="${4:-}"
  local out rc
  set +e
  if [ -n "$skip" ]; then
    out="$(STAGING_DB_URL="$dbu" STAGING_PROJECT_REF="apnmoevmvihfzcnttctx" PROD_PROJECT_REF="shfsebdncjnncqqnewfj" SKIP_DB_TARGET_VALIDATION=1 bash "$VAL" 2>&1)"
  else
    out="$(STAGING_DB_URL="$dbu" STAGING_PROJECT_REF="apnmoevmvihfzcnttctx" PROD_PROJECT_REF="shfsebdncjnncqqnewfj" bash "$VAL" 2>&1)"
  fi
  rc=$?
  set -e
  [ "$rc" = "$want" ] && ok "$name" || bad "$name (rc=$rc: $out)"
}
target_case "target staging direct host accepted" 0 "postgresql://postgres.apnmoevmvihfzcnttctx:pass@db.apnmoevmvihfzcnttctx.supabase.co:5432/postgres"
target_case "target staging pooler accepted" 0 "postgresql://postgres.apnmoevmvihfzcnttctx:pass@aws-0-us-east-1.pooler.supabase.com:6543/postgres"
target_case "target production host rejected" 1 "postgresql://postgres.shfsebdncjnncqqnewfj:pass@db.shfsebdncjnncqqnewfj.supabase.co:5432/postgres"
target_case "target suffix-spoof rejected" 1 "postgresql://postgres.apnmoevmvihfzcnttctx:pass@db.apnmoevmvihfzcnttctx.evil.supabase.co:5432/postgres"
target_case "target multi-host rejected" 1 "postgresql://postgres.apnmoevmvihfzcnttctx:pass@db.apnmoevmvihfzcnttctx.supabase.co,db2.supabase.co:5432/postgres"
target_case "target loopback normal-mode rejected" 1 "postgresql://postgres@127.0.0.1:5432/db"
target_case "target loopback skip-mode accepted" 0 "postgresql://postgres@127.0.0.1:5432/db" skip
target_case "target loopback skip-mode rejects query" 1 "postgresql://postgres@127.0.0.1:5432/db?sslmode=require" skip

# --- 3b. runner-entry target validation (offline; rejects before any connection) ---
echo "== runner-entry target validation (offline) =="
runner_target_case() {
  local name="$1" want="$2" api="$3" db="$4"
  local out rc
  set +e
  out="$(AS002B2_VALIDATE_TARGETS=1 SUPABASE_URL="$api" STAGING_DB_URL="$db" STAGING_PROJECT_REF="apnmoevmvihfzcnttctx" PROD_PROJECT_REF="shfsebdncjnncqqnewfj" node "$HERE/target-validate.mjs" 2>&1)"
  rc=$?
  set -e
  [ "$rc" = "$want" ] && ok "$name" || bad "$name (rc=$rc: $out)"
}
runner_target_case "runner staging direct accepted" 0 "https://apnmoevmvihfzcnttctx.supabase.co" "postgresql://postgres.apnmoevmvihfzcnttctx:pass@db.apnmoevmvihfzcnttctx.supabase.co:5432/postgres"
runner_target_case "runner staging pooler accepted" 0 "https://apnmoevmvihfzcnttctx.supabase.co" "postgresql://postgres.apnmoevmvihfzcnttctx:pass@aws-0-us-east-1.pooler.supabase.com:6543/postgres"
runner_target_case "runner production API rejected" 1 "https://shfsebdncjnncqqnewfj.supabase.co" "postgresql://postgres.apnmoevmvihfzcnttctx:pass@db.apnmoevmvihfzcnttctx.supabase.co:5432/postgres"
runner_target_case "runner production DB rejected" 1 "https://apnmoevmvihfzcnttctx.supabase.co" "postgresql://postgres.shfsebdncjnncqqnewfj:pass@db.shfsebdncjnncqqnewfj.supabase.co:5432/postgres"
runner_target_case "runner http API rejected" 1 "http://apnmoevmvihfzcnttctx.supabase.co" "postgresql://postgres.apnmoevmvihfzcnttctx:pass@db.apnmoevmvihfzcnttctx.supabase.co:5432/postgres"
runner_target_case "runner spoof DB rejected" 1 "https://apnmoevmvihfzcnttctx.supabase.co" "postgresql://postgres.apnmoevmvihfzcnttctx:pass@db.apnmoevmvihfzcnttctx.evil.supabase.co:5432/postgres"

# --- 4. produce-packet GO/NO-GO fixtures ---
echo "== produce-packet fixtures =="
PRODUCE="$HERE/produce-packet.sh"
INV=$'rpc.anon denied (42501)\nrpc.customer self-service create\n@rpc.anon-auth denied (42501)\n'
RESULTS_GO='[{"name":"rpc.anon denied (42501)","status":"pass"},{"name":"rpc.customer self-service create","status":"pass"},{"name":"rpc.anon-auth denied (42501)","status":"pass"}]'
SUMMARY='MANAGED_TESTS pass=3 fail=0 unverified=0 total=3'
setup_ws() {
  local ws="$1"
  local OUT="$ws/.artifacts/as002b2-staging-qualification"
  mkdir -p "$OUT" "$ws/supabase/migrations" "$ws/scripts/service-workflow/as002b2-staging-qualification"
  printf '%s' "$INV" > "$ws/scripts/service-workflow/as002b2-staging-qualification/assertion-inventory.txt"
  sed 's/\r$//' "$ROOT/supabase/migrations/20261222000000_as002b2_service_customer_party.sql" > "$ws/supabase/migrations/20261222000000_as002b2_service_customer_party.sql"
  sed 's/\r$//' "$ROOT/supabase/migrations/20261222010000_as002b2_stale_revision_pt409.sql" > "$ws/supabase/migrations/20261222010000_as002b2_stale_revision_pt409.sql"
  echo "target positively confirmed: apnmoevmvihfzcnttctx" > "$OUT/00_target.txt"
  echo "preflight complete" > "$OUT/00_preflight.log"
  { echo "  sha-256 verified: 899f835329fa8dd7ba5a4753fb7cedbaf604653f632123f58e7d7eabf7902e0c"; echo "  sha-256 verified: 00c6dd4ff1eb6107e3d137ca6e83a4d1f477ea5a696ad7b95ee53d61cc1f6a24"; echo "apply complete"; echo "  final catalog gate passed"; echo "  ledger names verified"; } > "$OUT/01_apply.log"
  printf '%s\n' "20261222000000 as002b2_service_customer_party" "20261222010000 as002b2_stale_revision_pt409" > "$OUT/post_ledger.txt"
  printf '%s' "$RESULTS_GO" > "$OUT/02_results.json"
  printf 'ok\n' > "$OUT/02_success.marker"
  printf '%s\n' "$SUMMARY" > "$OUT/02_tests.log"
  echo '{"external":{"anonymous_users":false}}' > "$OUT/00_anon_settings.json"
}
packet_case() {
  local name="$1" want="$2" ws="$3" out rc verdict want_rc=0
  set +e
  out="$(GITHUB_WORKSPACE="$ws" bash "$PRODUCE" 2>/dev/null)"
  rc=$?
  set -e
  verdict="$(echo "$out" | sed -nE 's/^recommendation: (GO|NO-GO|CONDITIONAL GO).*/\1/p' | head -n1 || true)"
  [ "$want" = "NO-GO" ] && want_rc=1
  if [ "$verdict" = "$want" ] && [ "$rc" = "$want_rc" ]; then
    ok "$name ($verdict rc=$rc)"
  else
    bad "$name (got '$verdict' rc=$rc, want '$want' rc=$want_rc)"
  fi
}
WSG="$ROOT/.artifacts/as002b2-staging/_pg"; rm -rf "$WSG"; setup_ws "$WSG"; packet_case "packet complete success" "GO" "$WSG"
WSN="$ROOT/.artifacts/as002b2-staging/_pn"; rm -rf "$WSN"; setup_ws "$WSN"; rm -rf "$WSN/.artifacts/as002b2-staging-qualification"; mkdir -p "$WSN/.artifacts/as002b2-staging-qualification"; packet_case "packet missing evidence" "NO-GO" "$WSN"
WSH="$ROOT/.artifacts/as002b2-staging/_ph"; rm -rf "$WSH"; setup_ws "$WSH"; echo "corrupt" > "$WSH/supabase/migrations/20261222000000_as002b2_service_customer_party.sql"; packet_case "packet incorrect migration hash" "NO-GO" "$WSH"
WSM="$ROOT/.artifacts/as002b2-staging/_pm"; rm -rf "$WSM"; setup_ws "$WSM"; rm "$WSM/.artifacts/as002b2-staging-qualification/02_success.marker"; packet_case "packet missing success marker" "NO-GO" "$WSM"
WSS="$ROOT/.artifacts/as002b2-staging/_ps"; rm -rf "$WSS"; setup_ws "$WSS"; echo 'MANAGED_TESTS pass=2 fail=0 unverified=0 total=3' > "$WSS/.artifacts/as002b2-staging-qualification/02_tests.log"; packet_case "packet summary-count disagreement" "NO-GO" "$WSS"
WSMAL="$ROOT/.artifacts/as002b2-staging/_pma"; rm -rf "$WSMAL"; setup_ws "$WSMAL"; echo 'this is not json' > "$WSMAL/.artifacts/as002b2-staging-qualification/02_results.json"; packet_case "packet malformed results" "NO-GO" "$WSMAL"
WSUNV="$ROOT/.artifacts/as002b2-staging/_pu"; rm -rf "$WSUNV"; setup_ws "$WSUNV"; echo '[{"name":"rpc.anon denied (42501)","status":"pass"},{"name":"rpc.customer self-service create","status":"unverified"},{"name":"rpc.anon-auth denied (42501)","status":"pass"}]' > "$WSUNV/.artifacts/as002b2-staging-qualification/02_results.json"; packet_case "packet unverified mandatory" "NO-GO" "$WSUNV"
# Anonymous-auth evidence fixtures (finding B).
RESULT_COND='[{"name":"rpc.anon denied (42501)","status":"pass"},{"name":"rpc.customer self-service create","status":"pass"},{"name":"rpc.anon-auth denied (42501)","status":"unverified"}]'
SUMMARY_COND='MANAGED_TESTS pass=2 fail=0 unverified=1 total=3'
WSCOND="$ROOT/.artifacts/as002b2-staging/_pc"; rm -rf "$WSCOND"; setup_ws "$WSCOND"; printf '%s' "$RESULT_COND" > "$WSCOND/.artifacts/as002b2-staging-qualification/02_results.json"; printf '%s\n' "$SUMMARY_COND" > "$WSCOND/.artifacts/as002b2-staging-qualification/02_tests.log"; packet_case "packet conditional-go settings-disabled" "CONDITIONAL GO" "$WSCOND"
WSCE="$ROOT/.artifacts/as002b2-staging/_pce"; rm -rf "$WSCE"; setup_ws "$WSCE"; printf '%s' "$RESULT_COND" > "$WSCE/.artifacts/as002b2-staging-qualification/02_results.json"; printf '%s\n' "$SUMMARY_COND" > "$WSCE/.artifacts/as002b2-staging-qualification/02_tests.log"; echo '{"external":{"anonymous_users":true}}' > "$WSCE/.artifacts/as002b2-staging-qualification/00_anon_settings.json"; packet_case "packet conditional-go settings-enabled" "NO-GO" "$WSCE"
WSCM="$ROOT/.artifacts/as002b2-staging/_pcm"; rm -rf "$WSCM"; setup_ws "$WSCM"; printf '%s' "$RESULT_COND" > "$WSCM/.artifacts/as002b2-staging-qualification/02_results.json"; printf '%s\n' "$SUMMARY_COND" > "$WSCM/.artifacts/as002b2-staging-qualification/02_tests.log"; echo 'not json' > "$WSCM/.artifacts/as002b2-staging-qualification/00_anon_settings.json"; packet_case "packet conditional-go settings-malformed" "NO-GO" "$WSCM"
WSAM="$ROOT/.artifacts/as002b2-staging/_pam"; rm -rf "$WSAM"; setup_ws "$WSAM"; rm "$WSAM/.artifacts/as002b2-staging-qualification/00_anon_settings.json"; packet_case "packet missing anon settings" "NO-GO" "$WSAM"
WSFIX="$ROOT/.artifacts/as002b2-staging/_pfix"; rm -rf "$WSFIX"; setup_ws "$WSFIX"; rm "$WSFIX/supabase/migrations/20261222010000_as002b2_stale_revision_pt409.sql"; packet_case "packet missing remediation migration" "NO-GO" "$WSFIX"
WSFIXH="$ROOT/.artifacts/as002b2-staging/_pfixh"; rm -rf "$WSFIXH"; setup_ws "$WSFIXH"; echo "corrupt" > "$WSFIXH/supabase/migrations/20261222010000_as002b2_stale_revision_pt409.sql"; packet_case "packet tampered remediation hash" "NO-GO" "$WSFIXH"
WSFIXL="$ROOT/.artifacts/as002b2-staging/_pfixl"; rm -rf "$WSFIXL"; setup_ws "$WSFIXL"; echo "20261222000000 as002b2_service_customer_party" > "$WSFIXL/.artifacts/as002b2-staging-qualification/post_ledger.txt"; packet_case "packet missing remediation ledger" "NO-GO" "$WSFIXL"
WSFIXS="$ROOT/.artifacts/as002b2-staging/_pfixs"; rm -rf "$WSFIXS"; setup_ws "$WSFIXS"; printf '%s\n' "20261222000000 as002b2_service_customer_party" "12026122200010000 as002b2_stale_revision_pt409" > "$WSFIXS/.artifacts/as002b2-staging-qualification/post_ledger.txt"; packet_case "packet ledger version substring" "NO-GO" "$WSFIXS"
WSFIXHD="$ROOT/.artifacts/as002b2-staging/_pfixhd"; rm -rf "$WSFIXHD"; setup_ws "$WSFIXHD"; sed -i 's/^  sha-256 verified: 00c6dd4f.*/remediation migration hash check/' "$WSFIXHD/.artifacts/as002b2-staging-qualification/01_apply.log"; packet_case "packet hash heading without success" "NO-GO" "$WSFIXHD"
WSFIXFG="$ROOT/.artifacts/as002b2-staging/_pfixfg"; rm -rf "$WSFIXFG"; setup_ws "$WSFIXFG"; grep -vx "  final catalog gate passed" "$WSFIXFG/.artifacts/as002b2-staging-qualification/01_apply.log" > /tmp/as002b2_fg.log && mv /tmp/as002b2_fg.log "$WSFIXFG/.artifacts/as002b2-staging-qualification/01_apply.log"; packet_case "packet missing final catalog gate" "NO-GO" "$WSFIXFG"
WSFIXLN="$ROOT/.artifacts/as002b2-staging/_pfixln"; rm -rf "$WSFIXLN"; setup_ws "$WSFIXLN"; grep -vx "  ledger names verified" "$WSFIXLN/.artifacts/as002b2-staging-qualification/01_apply.log" > /tmp/as002b2_ln.log && mv /tmp/as002b2_ln.log "$WSFIXLN/.artifacts/as002b2-staging-qualification/01_apply.log"; packet_case "packet missing ledger names verified" "NO-GO" "$WSFIXLN"
WSFIXCF="$ROOT/.artifacts/as002b2-staging/_pfixcf"; rm -rf "$WSFIXCF"; setup_ws "$WSFIXCF"; sed -i 's/^  final catalog gate passed$/  final catalog gate passed=false/' "$WSFIXCF/.artifacts/as002b2-staging-qualification/01_apply.log"; packet_case "packet final catalog passed=false" "NO-GO" "$WSFIXCF"
WSFIXPF="$ROOT/.artifacts/as002b2-staging/_pfixpf"; rm -rf "$WSFIXPF"; setup_ws "$WSFIXPF"; sed -i 's/^  final catalog gate passed$/  prefix final catalog gate passed/' "$WSFIXPF/.artifacts/as002b2-staging-qualification/01_apply.log"; packet_case "packet final catalog prefixed" "NO-GO" "$WSFIXPF"
WSFIXSF="$ROOT/.artifacts/as002b2-staging/_pfixsf"; rm -rf "$WSFIXSF"; setup_ws "$WSFIXSF"; sed -i 's/^  final catalog gate passed$/  final catalog gate passed suffix/' "$WSFIXSF/.artifacts/as002b2-staging-qualification/01_apply.log"; packet_case "packet final catalog suffixed" "NO-GO" "$WSFIXSF"
WSFIXSH="$ROOT/.artifacts/as002b2-staging/_pfixsh"; rm -rf "$WSFIXSH"; setup_ws "$WSFIXSH"; sed -i 's/^  sha-256 verified: 00c6dd4f.*$/& suffix/' "$WSFIXSH/.artifacts/as002b2-staging-qualification/01_apply.log"; packet_case "packet hash suffixed" "NO-GO" "$WSFIXSH"
rm -rf "$ROOT/.artifacts/as002b2-staging/_pg" "$ROOT/.artifacts/as002b2-staging/_pn" "$ROOT/.artifacts/as002b2-staging/_ph" "$ROOT/.artifacts/as002b2-staging/_pm" "$ROOT/.artifacts/as002b2-staging/_ps" "$ROOT/.artifacts/as002b2-staging/_pma" "$ROOT/.artifacts/as002b2-staging/_pu" "$ROOT/.artifacts/as002b2-staging/_pc" "$ROOT/.artifacts/as002b2-staging/_pce" "$ROOT/.artifacts/as002b2-staging/_pcm" "$ROOT/.artifacts/as002b2-staging/_pam" "$ROOT/.artifacts/as002b2-staging/_pfix" "$ROOT/.artifacts/as002b2-staging/_pfixh" "$ROOT/.artifacts/as002b2-staging/_pfixl" "$ROOT/.artifacts/as002b2-staging/_pfixs" "$ROOT/.artifacts/as002b2-staging/_pfixhd" "$ROOT/.artifacts/as002b2-staging/_pfixfg" "$ROOT/.artifacts/as002b2-staging/_pfixln" "$ROOT/.artifacts/as002b2-staging/_pfixcf" "$ROOT/.artifacts/as002b2-staging/_pfixpf" "$ROOT/.artifacts/as002b2-staging/_pfixsf" "$ROOT/.artifacts/as002b2-staging/_pfixsh"

# --- 5. shell-runner disposable PG: fresh/rerun/inconsistent/recovery ---
echo "== shell-runner disposable PG (apply-migration.sh) =="
APPLY="$HERE/apply-migration.sh"
source "$HERE/catalog-verify.sh"
PORT2="55453"; DATADIR2="$ROOT/.artifacts/as002b2-staging/_shell_cluster"; DB2="as002b2_shell"
cleanup_shell() { "$PGBIN/pg_ctl" -D "$DATADIR2" stop -m fast >/dev/null 2>&1 || true; rm -rf "$DATADIR2"; }
trap cleanup_shell EXIT
rm -rf "$DATADIR2"; mkdir -p "$(dirname "$DATADIR2")"
"$PGBIN/initdb" -D "$DATADIR2" -E UTF8 -U postgres -A trust >/dev/null 2>&1
"$PGBIN/pg_ctl" -D "$DATADIR2" -o "-p $PORT2 -c listen_addresses=127.0.0.1" -l "$DATADIR2/pg.log" start >/dev/null 2>&1
psql -h 127.0.0.1 -p "$PORT2" -U postgres -d postgres -c "CREATE DATABASE $DB2;" >/dev/null 2>&1
export STAGING_DB_URL="postgresql://postgres@127.0.0.1:$PORT2/$DB2"
SHPSQL=(psql -h 127.0.0.1 -p "$PORT2" -U postgres -d "$DB2" -v ON_ERROR_STOP=1)
"${SHPSQL[@]}" -c "CREATE SCHEMA IF NOT EXISTS supabase_migrations; CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations (version text PRIMARY KEY, statements text[] DEFAULT '{}'::text[], name text);" >/dev/null 2>&1
"${SHPSQL[@]}" -f "$ROOT/scripts/service-workflow/disposable_as002b2_base.sql" >/dev/null 2>&1
"${SHPSQL[@]}" -c "CREATE EXTENSION IF NOT EXISTS pgcrypto;" >/dev/null 2>&1
# AS-002B1 intake + authority-closure prerequisites (preflight gate).
"${SHPSQL[@]}" -c "INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261220010000','as002b1_create_service_ticket_rpc'),('20261221000000','as002b1_create_service_ticket_rpc_privilege_remediation'),('20261221010000','as002b1_closure_r1'),('20261221020000','as002b1_closure_r2') ON CONFLICT DO NOTHING; CREATE FUNCTION public.create_service_ticket(text,text,text,text,text,text,text,text,text,uuid,text,text,text,jsonb,uuid,uuid,uuid,text,uuid,text) RETURNS jsonb LANGUAGE sql AS \$\$ SELECT '{}'::jsonb \$\$;" >/dev/null 2>&1
SHWS="$ROOT/.artifacts/as002b2-staging/_shell_ws"
rm -rf "$SHWS"; mkdir -p "$SHWS/supabase/migrations"
sed 's/\r$//' "$ROOT/supabase/migrations/20261222000000_as002b2_service_customer_party.sql" > "$SHWS/supabase/migrations/20261222000000_as002b2_service_customer_party.sql"
sed 's/\r$//' "$ROOT/supabase/migrations/20261222010000_as002b2_stale_revision_pt409.sql" > "$SHWS/supabase/migrations/20261222010000_as002b2_stale_revision_pt409.sql"
run_env() {
  export GITHUB_WORKSPACE="$SHWS" STAGING_DB_URL="postgresql://postgres@127.0.0.1:$PORT2/$DB2" \
    STAGING_PROJECT_REF="apnmoevmvihfzcnttctx" PROD_PROJECT_REF="shfsebdncjnncqqnewfj" \
    SKIP_DB_TARGET_VALIDATION=1
}
run_preflight() { run_env; bash "$HERE/capture-preflight.sh"; }
run_apply() { run_env; bash "$APPLY"; }
SHLOG="$ROOT/.artifacts/as002b2-staging/_shell_verify.log"; : > "$SHLOG"
if run_preflight > /tmp/as002b2_pre1.log 2>&1 && run_apply > /tmp/as002b2_shell1.log 2>&1 && verify_catalog "$SHLOG" && verify_remediation "$SHLOG"; then ok "shell runner fresh preflight+apply"; else bad "shell runner fresh preflight+apply"; tail -n 20 /tmp/as002b2_pre1.log /tmp/as002b2_shell1.log; fi
if run_preflight > /tmp/as002b2_pre2.log 2>&1 && run_apply > /tmp/as002b2_shell2.log 2>&1 && grep -q "RECONCILE skip" /tmp/as002b2_shell2.log; then ok "shell runner rerun preflight+skip"; else bad "shell runner rerun preflight+skip"; tail -n 20 /tmp/as002b2_pre2.log /tmp/as002b2_shell2.log; fi
"${SHPSQL[@]}" -c "DROP FUNCTION public.register_service_customer_party(uuid,text,text,text,text,text,text,text,uuid[],text);" >/dev/null 2>&1
set +e; run_preflight > /tmp/as002b2_pre3.log 2>&1; run_apply > /tmp/as002b2_shell3.log 2>&1; rc3=$?; set -e
if [ "$rc3" != "0" ] && grep -q "disagreement" /tmp/as002b2_shell3.log; then ok "shell runner inconsistent-state stops"; else bad "shell runner inconsistent-state stops (rc=$rc3)"; tail -n 20 /tmp/as002b2_shell3.log; fi
"${SHPSQL[@]}" -f "$ROOT/supabase/migrations/20261222000000_as002b2_service_customer_party.sql" >/dev/null 2>&1
"${SHPSQL[@]}" -f "$ROOT/supabase/migrations/20261222010000_as002b2_stale_revision_pt409.sql" >/dev/null 2>&1
"${SHPSQL[@]}" -c "DELETE FROM supabase_migrations.schema_migrations WHERE version='20261222010000';" >/dev/null 2>&1
if run_preflight > /tmp/as002b2_pre4.log 2>&1 && run_apply > /tmp/as002b2_shell4.log 2>&1 && verify_remediation "$SHLOG"; then ok "shell runner interrupted recovery (remediation re-applied)"; else bad "shell runner interrupted recovery (remediation re-applied)"; tail -n 20 /tmp/as002b2_shell4.log; fi

# --- F3 stale-revision PT409 regression (psql) ---
echo "== stale-revision PT409 regression =="
"${SHPSQL[@]}" -f "$ROOT/scripts/service-workflow/disposable_as002b2_seed.sql" >/dev/null 2>&1
STALE_OK=1
"${SHPSQL[@]}" <<'SQL' > /tmp/as002b2_stale.log 2>&1 || STALE_OK=0
DO $$
DECLARE
  v_party_id uuid;
  v_rev integer;
  v_audit integer;
BEGIN
  PERFORM set_config('app.as002b2_uid', '5a1e0000-0000-0000-0000-000000000004', true);
  SELECT (public.register_service_customer_party(
    'c0000000-0000-0000-0000-000000000001', 'individual', 'Fix1 Party', '01900000001',
    NULL, NULL, 'unknown', 'fix1-key', NULL, NULL
  )->>'id')::uuid INTO v_party_id;

  BEGIN
    PERFORM public.correct_service_customer_party(v_party_id, 0, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL);
    RAISE EXCEPTION 'expected PT409 but correction succeeded';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE <> 'PT409' THEN
      RAISE EXCEPTION 'unexpected SQLSTATE % (want PT409)', SQLSTATE;
    END IF;
  END;

  SELECT revision INTO v_rev FROM public.service_customer_parties WHERE id = v_party_id;
  IF v_rev <> 1 THEN
    RAISE EXCEPTION 'party revision mutated (got %)', v_rev;
  END IF;

  SELECT count(*) INTO v_audit FROM public.service_customer_party_audit
    WHERE party_id = v_party_id AND action = 'party_corrected';
  IF v_audit <> 0 THEN
    RAISE EXCEPTION 'audit row created for stale conflict (got %)', v_audit;
  END IF;

  RAISE NOTICE 'stale-revision PT409 regression: OK (revision=%, audit=%)', v_rev, v_audit;
END $$;
SQL
if [ "$STALE_OK" = "1" ]; then ok "stale-revision PT409 conflict + persisted state"; else bad "stale-revision PT409 conflict + persisted state"; cat /tmp/as002b2_stale.log; fi

# --- B2 negative: unexpected PUBLIC column grant outside the checked subset ---
echo "== effective-privilege negative fixture =="
"${SHPSQL[@]}" -c "GRANT SELECT (created_at) ON public.service_customer_parties TO PUBLIC;" >/dev/null 2>&1
if verify_effective "$SHLOG"; then bad "effective-privilege detects PUBLIC column grant"; else ok "effective-privilege detects PUBLIC column grant"; fi
"${SHPSQL[@]}" -c "REVOKE SELECT (created_at) ON public.service_customer_parties FROM PUBLIC;" >/dev/null 2>&1
cleanup_shell; trap - EXIT

# --- 6. disposable migration battery (delegated) ---
echo "== disposable migration apply + rerun + catalog (run_disposable_as002b2.py) =="
python "$ROOT/scripts/service-workflow/run_disposable_as002b2.py" > /tmp/as002b2_disposable.log 2>&1 && ok "disposable migration apply + rerun + 66-assertion battery" || { bad "disposable migration apply + rerun"; tail -n 30 /tmp/as002b2_disposable.log; }

# --- 7. cleanup FK dependency-order regression ---
echo "== cleanup FK dependency-order regression =="
PORT3="55451"; DATADIR3="$ROOT/.artifacts/as002b2-staging/_fk_cluster"; DB3="as002b2_fk"
cleanup_fk() { "$PGBIN/pg_ctl" -D "$DATADIR3" stop -m fast >/dev/null 2>&1 || true; rm -rf "$DATADIR3"; }
trap cleanup_fk EXIT
rm -rf "$DATADIR3"; mkdir -p "$(dirname "$DATADIR3")"
"$PGBIN/initdb" -D "$DATADIR3" -E UTF8 -U postgres -A trust >/dev/null 2>&1
"$PGBIN/pg_ctl" -D "$DATADIR3" -o "-p $PORT3 -c listen_addresses=127.0.0.1" -l "$DATADIR3/pg.log" start >/dev/null 2>&1
psql -h 127.0.0.1 -p "$PORT3" -U postgres -d postgres -c "CREATE DATABASE $DB3;" >/dev/null 2>&1
PSQL3=(psql -h 127.0.0.1 -p "$PORT3" -U postgres -d "$DB3" -v ON_ERROR_STOP=1)
"${PSQL3[@]}" -c "CREATE SCHEMA IF NOT EXISTS supabase_migrations; CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations (version text PRIMARY KEY, statements text[] DEFAULT '{}'::text[], name text);" >/dev/null 2>&1
"${PSQL3[@]}" -f "$ROOT/scripts/service-workflow/disposable_as002b2_base.sql" >/dev/null 2>&1
"${PSQL3[@]}" -c "CREATE EXTENSION IF NOT EXISTS pgcrypto;" >/dev/null 2>&1
"${PSQL3[@]}" -f "$ROOT/supabase/migrations/20261222000000_as002b2_service_customer_party.sql" >/dev/null 2>&1
"${PSQL3[@]}" -c "INSERT INTO public.service_centers (id, name, slug) VALUES ('00000000-0000-0000-0000-0000000000a1','A','a1'); INSERT INTO public.service_customer_parties (id, service_center_id, customer_type, display_name, created_by_employee_id) VALUES ('00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000000a1','individual','P','5a1e0000-0000-0000-0000-000000000001');" >/dev/null 2>&1
set +e
"${PSQL3[@]}" -c "DELETE FROM public.profiles WHERE id='5a1e0000-0000-0000-0000-000000000001';" >/dev/null 2>&1
fk_profile_first=$?
set -e
[ "$fk_profile_first" != "0" ] && ok "FK: profile delete blocked before party" || bad "FK: profile delete blocked before party"
"${PSQL3[@]}" -c "DELETE FROM public.service_customer_party_audit WHERE party_id='00000000-0000-0000-0000-0000000000b1'; DELETE FROM public.service_customer_parties WHERE id='00000000-0000-0000-0000-0000000000b1'; DELETE FROM public.service_center_membership_events WHERE service_center_id='00000000-0000-0000-0000-0000000000a1'; DELETE FROM public.service_center_memberships WHERE service_center_id='00000000-0000-0000-0000-0000000000a1'; DELETE FROM public.service_centers WHERE id='00000000-0000-0000-0000-0000000000a1';" >/dev/null 2>&1
"${PSQL3[@]}" -c "DELETE FROM public.profiles WHERE id='5a1e0000-0000-0000-0000-000000000001';" >/dev/null 2>&1
ok "FK: dependency-order cleanup succeeds"
cleanup_fk; trap - EXIT

echo "REG test-staging-local: pass=$PASS fail=$FAIL"
[ "$FAIL" = "0" ]
