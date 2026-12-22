#!/usr/bin/env bash
# AS-002B2 production qualification — produce-prod-packet.sh GO/NO-GO fixtures
# using the genuine 63-assertion inventory and the real apply-runner log format.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
PRODUCE="$HERE/produce-prod-packet.sh"
INV_SRC="$ROOT/scripts/service-workflow/as002b2-staging-qualification/assertion-inventory.txt"
export INV_SRC
PASS=0; FAIL=0

ORIG_SHA="899f835329fa8dd7ba5a4753fb7cedbaf604653f632123f58e7d7eabf7902e0c"
FIX_SHA="00c6dd4ff1eb6107e3d137ca6e83a4d1f477ea5a696ad7b95ee53d61cc1f6a24"

# Generate a genuine results JSON from the inventory (GO => all pass;
# CONDITIONAL_GO => the optional @ assertion unverified).
gen_results() {  # gen_results <out-json> <mode>
  MODE="$2" node - "$1" <<'JS'
const fs = require('fs');
const out = process.argv[2];
const inv = fs.readFileSync(process.env.INV_SRC, 'utf8').trim().split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
const results = inv.map((n) => {
  const optional = n.startsWith('@');
  const name = optional ? n.slice(1) : n;
  const status = (optional && process.env.MODE === 'CONDITIONAL_GO') ? 'unverified' : 'pass';
  return status === 'unverified'
    ? { name, status, detail: 'anonymous sign-ins are disabled (explicit)' }
    : { name, status };
});
fs.writeFileSync(out, JSON.stringify(results));
JS
}

setup_ws() {
  local ws="$1" mode="${2:-GO}"
  local PROD_OUT="$ws/.artifacts/as002b2-production-qualification"
  local QUAL_OUT="$ws/.artifacts/as002b2-staging-qualification"
  mkdir -p "$PROD_OUT" "$QUAL_OUT" "$ws/supabase/migrations" "$ws/scripts/service-workflow/as002b2-staging-qualification" "$ws/scripts/service-workflow/as002b1-staging-qualification"
  sed 's/\r$//' "$INV_SRC" > "$ws/scripts/service-workflow/as002b2-staging-qualification/assertion-inventory.txt"
  sed 's/\r$//' "$ROOT/supabase/migrations/20261222000000_as002b2_service_customer_party.sql" > "$ws/supabase/migrations/20261222000000_as002b2_service_customer_party.sql"
  sed 's/\r$//' "$ROOT/supabase/migrations/20261222010000_as002b2_stale_revision_pt409.sql" > "$ws/supabase/migrations/20261222010000_as002b2_stale_revision_pt409.sql"
  echo "target positively confirmed: shfsebdncjnncqqnewfj" > "$PROD_OUT/00_target.txt"
  echo "preflight complete" > "$PROD_OUT/00_preflight.log"
  echo "recovery archive verified" > "$PROD_OUT/00_recovery.txt"
  { echo "  sha-256 verified: $ORIG_SHA"; echo "  sha-256 verified: $FIX_SHA"; echo "apply complete"; echo "  final catalog gate passed"; echo "  ledger names verified"; } > "$PROD_OUT/01_apply.log"
  printf '%s\n' "20261222000000 as002b2_service_customer_party" "20261222010000 as002b2_stale_revision_pt409" > "$PROD_OUT/post_ledger.txt"
  INV_SRC="$INV_SRC" gen_results "$QUAL_OUT/02_results.json" "$mode"
  if [ "$mode" = "CONDITIONAL_GO" ]; then
    printf '%s\n' 'MANAGED_TESTS pass=62 fail=0 unverified=1 total=63' > "$QUAL_OUT/02_tests.log"
    echo 'CONDITIONAL_GO' > "$QUAL_OUT/02_managed_qualified.marker"
  else
    printf '%s\n' 'MANAGED_TESTS pass=63 fail=0 unverified=0 total=63' > "$QUAL_OUT/02_tests.log"
    echo 'GO' > "$QUAL_OUT/02_managed_qualified.marker"
  fi
  printf 'ok\n' > "$QUAL_OUT/02_success.marker"
  if [ "$mode" = "CONDITIONAL_GO" ]; then
    echo '{"external":{"anonymous_users":false}}' > "$QUAL_OUT/00_anon_settings.json"
  else
    echo '{"external":{"anonymous_users":true}}' > "$QUAL_OUT/00_anon_settings.json"
  fi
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
    echo "PASS $name ($verdict rc=$rc)"; PASS=$((PASS+1))
  else
    echo "FAIL $name (got '$verdict' rc=$rc, want '$want' rc=$want_rc)"; FAIL=$((FAIL+1))
  fi
}

W="$ROOT/.artifacts/as002b2-prod"
WSG="$W/_g"; rm -rf "$WSG"; setup_ws "$WSG" GO; packet_case "genuine 63-assertion GO" "GO" "$WSG"
WSC="$W/_c"; rm -rf "$WSC"; setup_ws "$WSC" CONDITIONAL_GO; packet_case "valid CONDITIONAL_GO" "CONDITIONAL GO" "$WSC"
WSN="$W/_n"; rm -rf "$WSN"; setup_ws "$WSN" GO; rm -rf "$WSN/.artifacts/as002b2-production-qualification"; mkdir -p "$WSN/.artifacts/as002b2-production-qualification"; packet_case "missing evidence" "NO-GO" "$WSN"
WST="$W/_t"; rm -rf "$WST"; setup_ws "$WST" GO; echo "target positively confirmed: apnmoevmvihfzcnttctx" > "$WST/.artifacts/as002b2-production-qualification/00_target.txt"; packet_case "staging ref in target marker" "NO-GO" "$WST"
WSK="$W/_k"; rm -rf "$WSK"; setup_ws "$WSK" GO; echo 'ok=false' > "$WSK/.artifacts/as002b2-staging-qualification/02_success.marker"; packet_case "managed marker ok=false" "NO-GO" "$WSK"
WSH="$W/_h"; rm -rf "$WSH"; setup_ws "$WSH" GO; echo "corrupt" > "$WSH/supabase/migrations/20261222010000_as002b2_stale_revision_pt409.sql"; packet_case "tampered remediation hash" "NO-GO" "$WSH"
WSA="$W/_a"; rm -rf "$WSA"; setup_ws "$WSA" CONDITIONAL_GO; echo '{"external":{"anonymous_users":true}}' > "$WSA/.artifacts/as002b2-staging-qualification/00_anon_settings.json"; packet_case "contradictory anon-auth detail" "NO-GO" "$WSA"
WSA2="$W/_a2"; rm -rf "$WSA2"; setup_ws "$WSA2" CONDITIONAL_GO; rm "$WSA2/.artifacts/as002b2-staging-qualification/00_anon_settings.json"; packet_case "missing anon-auth evidence" "NO-GO" "$WSA2"
WSA3="$W/_a3"; rm -rf "$WSA3"; setup_ws "$WSA3" CONDITIONAL_GO; echo 'not json' > "$WSA3/.artifacts/as002b2-staging-qualification/00_anon_settings.json"; packet_case "malformed anon-auth settings" "NO-GO" "$WSA3"
WSA4="$W/_a4"; rm -rf "$WSA4"; setup_ws "$WSA4" GO; printf '{\n  "external": {\n    "anonymous_users": true\n  }\n}\n' > "$WSA4/.artifacts/as002b2-staging-qualification/00_anon_settings.json"; packet_case "full GO with anon enabled (whitespace JSON)" "GO" "$WSA4"
WSA5="$W/_a5"; rm -rf "$WSA5"; setup_ws "$WSA5" GO; echo '{}' > "$WSA5/.artifacts/as002b2-staging-qualification/00_anon_settings.json"; packet_case "anon settings empty object" "NO-GO" "$WSA5"
WSA6="$W/_a6"; rm -rf "$WSA6"; setup_ws "$WSA6" GO; echo '{"external":{"anonymous_users":"false"}}' > "$WSA6/.artifacts/as002b2-staging-qualification/00_anon_settings.json"; packet_case "anon settings nonboolean string" "NO-GO" "$WSA6"
WSPF="$W/_pf"; rm -rf "$WSPF"; setup_ws "$WSPF" GO; echo "preflight complete=false" > "$WSPF/.artifacts/as002b2-production-qualification/00_preflight.log"; packet_case "preflight complete=false" "NO-GO" "$WSPF"
WSRC="$W/_rc"; rm -rf "$WSRC"; setup_ws "$WSRC" GO; echo "recovery archive verified=false" > "$WSRC/.artifacts/as002b2-production-qualification/00_recovery.txt"; packet_case "recovery archive verified=false" "NO-GO" "$WSRC"
WSMP="$W/_mp"; rm -rf "$WSMP"; setup_ws "$WSMP" GO; rm "$WSMP/.artifacts/as002b2-production-qualification/00_preflight.log"; packet_case "missing preflight evidence" "NO-GO" "$WSMP"
WSMR="$W/_mr"; rm -rf "$WSMR"; setup_ws "$WSMR" GO; rm "$WSMR/.artifacts/as002b2-production-qualification/00_recovery.txt"; packet_case "missing recovery evidence" "NO-GO" "$WSMR"
rm -rf "$W/_g" "$W/_c" "$W/_n" "$W/_t" "$W/_k" "$W/_h" "$W/_a" "$W/_a2" "$W/_a3" "$W/_a4" "$W/_a5" "$W/_a6" "$W/_pf" "$W/_rc" "$W/_mp" "$W/_mr"

echo "REG prod-packet: pass=$PASS fail=$FAIL"
[ "$FAIL" = "0" ]
