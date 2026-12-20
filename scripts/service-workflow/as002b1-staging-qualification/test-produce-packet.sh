#!/usr/bin/env bash
# Regression tests for produce-packet.sh GO/NO-GO fail-closed logic.
# Nine scenarios: missing evidence, missing migration, incorrect hash,
# inconsistent counts, duplicate assertions, incomplete inventory, failed
# assertions, unverified mandatory assertion, and complete success.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
PRODUCE="$HERE/produce-packet.sh"
PASS=0; FAIL=0

# Small shared inventory for the test (2 mandatory + 1 optional).
INVENTORY=$'rpc.anon denied (42501)\nrpc.customer self-service create\n@rpc.anon-auth session denied (42501)\n'
RESULTS_GO='[{"name":"rpc.anon denied (42501)","status":"pass"},{"name":"rpc.customer self-service create","status":"pass"},{"name":"rpc.anon-auth session denied (42501)","status":"pass"}]'

setup_ws() {  # setup_ws <ws>
  local ws="$1"
  local OUT="$ws/.artifacts/as002b1-staging-qualification"
  mkdir -p "$OUT" "$ws/supabase/migrations" "$ws/scripts/service-workflow/as002b1-staging-qualification"
  printf '%s' "$INVENTORY" > "$ws/scripts/service-workflow/as002b1-staging-qualification/assertion-inventory.txt"
  cp "$ROOT/supabase/migrations/20261220010000_as002b1_create_service_ticket_rpc.sql" "$ws/supabase/migrations/"
  echo "target positively confirmed: apnmoevmvihfzcnttctx" > "$OUT/00_target.txt"
  echo "preflight complete" > "$OUT/00_preflight.log"
  { echo "sha-256 verified"; echo "applied rc=0"; echo "verified"; echo "recorded"; echo "apply complete"; } > "$OUT/01_apply.log"
  echo "20261220010000 as002b1_create_service_ticket_rpc" > "$OUT/post_ledger.txt"
  printf '%s' "$RESULTS_GO" > "$OUT/02_results.json"
}

check() {  # check <case-name> <expected-verdict> <ws>
  local name="$1" want="$2" ws="$3"
  local verdict
  verdict="$(GITHUB_WORKSPACE="$ws" bash "$PRODUCE" 2>/dev/null | sed -nE 's/^recommendation: (GO|NO-GO|CONDITIONAL GO).*/\1/p' | head -n1 || true)"
  if [ "$verdict" = "$want" ]; then
    echo "PASS $name ($verdict)"; PASS=$((PASS+1))
  else
    echo "FAIL $name (got '$verdict', want '$want')"; FAIL=$((FAIL+1))
  fi
}

# 1. missing evidence.
WS1="$ROOT/.artifacts/as002b1/_pt1"; rm -rf "$WS1"; mkdir -p "$WS1/.artifacts/as002b1-staging-qualification"
setup_ws "$WS1"; rm -rf "$WS1/.artifacts/as002b1-staging-qualification"; mkdir -p "$WS1/.artifacts/as002b1-staging-qualification"
check "missing-evidence" "NO-GO" "$WS1"

# 2. missing migration.
WS2="$ROOT/.artifacts/as002b1/_pt2"; rm -rf "$WS2"; setup_ws "$WS2"; rm "$WS2/supabase/migrations/20261220010000_as002b1_create_service_ticket_rpc.sql"
check "missing-migration" "NO-GO" "$WS2"

# 3. incorrect hash.
WS3="$ROOT/.artifacts/as002b1/_pt3"; rm -rf "$WS3"; setup_ws "$WS3"; echo "corrupt" > "$WS3/supabase/migrations/20261220010000_as002b1_create_service_ticket_rpc.sql"
check "incorrect-hash" "NO-GO" "$WS3"

# 4. inconsistent counts (bad status).
WS4="$ROOT/.artifacts/as002b1/_pt4"; rm -rf "$WS4"; setup_ws "$WS4"
echo '[{"name":"rpc.anon denied (42501)","status":"pass"},{"name":"rpc.customer self-service create","status":"bogus"},{"name":"rpc.anon-auth session denied (42501)","status":"pass"}]' > "$WS4/.artifacts/as002b1-staging-qualification/02_results.json"
check "inconsistent-counts" "NO-GO" "$WS4"

# 5. duplicate assertions.
WS5="$ROOT/.artifacts/as002b1/_pt5"; rm -rf "$WS5"; setup_ws "$WS5"
echo '[{"name":"rpc.anon denied (42501)","status":"pass"},{"name":"rpc.anon denied (42501)","status":"pass"},{"name":"rpc.customer self-service create","status":"pass"},{"name":"rpc.anon-auth session denied (42501)","status":"pass"}]' > "$WS5/.artifacts/as002b1-staging-qualification/02_results.json"
check "duplicate-assertions" "NO-GO" "$WS5"

# 6. incomplete inventory (missing an assertion).
WS6="$ROOT/.artifacts/as002b1/_pt6"; rm -rf "$WS6"; setup_ws "$WS6"
echo '[{"name":"rpc.anon denied (42501)","status":"pass"},{"name":"rpc.anon-auth session denied (42501)","status":"pass"}]' > "$WS6/.artifacts/as002b1-staging-qualification/02_results.json"
check "incomplete-inventory" "NO-GO" "$WS6"

# 7. failed assertions.
WS7="$ROOT/.artifacts/as002b1/_pt7"; rm -rf "$WS7"; setup_ws "$WS7"
echo '[{"name":"rpc.anon denied (42501)","status":"pass"},{"name":"rpc.customer self-service create","status":"fail"},{"name":"rpc.anon-auth session denied (42501)","status":"pass"}]' > "$WS7/.artifacts/as002b1-staging-qualification/02_results.json"
check "failed-assertions" "NO-GO" "$WS7"

# 8. unverified mandatory assertion.
WS8="$ROOT/.artifacts/as002b1/_pt8"; rm -rf "$WS8"; setup_ws "$WS8"
echo '[{"name":"rpc.anon denied (42501)","status":"pass"},{"name":"rpc.customer self-service create","status":"unverified"},{"name":"rpc.anon-auth session denied (42501)","status":"pass"}]' > "$WS8/.artifacts/as002b1-staging-qualification/02_results.json"
check "unverified-mandatory" "NO-GO" "$WS8"

# 9. complete success.
WS9="$ROOT/.artifacts/as002b1/_pt9"; rm -rf "$WS9"; setup_ws "$WS9"
check "complete-success" "GO" "$WS9"

rm -rf "$ROOT/.artifacts/as002b1/_pt1" "$ROOT/.artifacts/as002b1/_pt2" "$ROOT/.artifacts/as002b1/_pt3" "$ROOT/.artifacts/as002b1/_pt4" "$ROOT/.artifacts/as002b1/_pt5" "$ROOT/.artifacts/as002b1/_pt6" "$ROOT/.artifacts/as002b1/_pt7" "$ROOT/.artifacts/as002b1/_pt8" "$ROOT/.artifacts/as002b1/_pt9"
echo "REG test produce-packet: pass=$PASS fail=$FAIL"
[ "$FAIL" = "0" ]
