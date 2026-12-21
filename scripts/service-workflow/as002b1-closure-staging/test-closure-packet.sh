#!/usr/bin/env bash
# AS-002B1 closure staging — packet positive + negative fixtures (no connected run).
# Exercises produce-closure-packet.sh GO/NO-GO fail-closed logic against mock
# evidence: a complete valid packet must GO, and missing / malformed / incomplete /
# failed results must each produce NO-GO with a nonzero exit.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
PACKET="$HERE/produce-closure-packet.sh"
QUAL_INV="$ROOT/scripts/service-workflow/as002b1-staging-qualification/assertion-inventory.txt"
CLOSURE_INV="$HERE/assertion-inventory-closure.txt"
CLO="$ROOT/.artifacts/as002b1-closure-staging"
QOUT="$ROOT/.artifacts/as002b1-staging-qualification"

PASS=0; FAIL=0

mk_evidence() {  # mk_evidence <managed-json-mode> <closure-json-mode>
  rm -rf "$CLO" "$QOUT"; mkdir -p "$CLO" "$QOUT"
  echo "target positively confirmed: apnmoevmvihfzcnttctx" > "$CLO/00_target.txt"
  echo "preflight complete" > "$CLO/00_preflight.log"
  { echo "sha-256 verified"; echo "apply complete"; echo "recorded"; } > "$CLO/01_apply.log"
  printf "20261221010000 as002b1_enforce_canonical_intake\n20261221020000 as002b1_closure_privilege_remediation\n" > "$CLO/post_ledger.txt"
  echo "MANAGED_TESTS pass=53 fail=0 unverified=0 total=53" > "$QOUT/02_tests.log"
  echo "CLOSURE_TESTS pass=19 fail=0 unverified=0 total=19" > "$CLO/02_tests.log"
  printf 'ok\n' > "$QOUT/02_success.marker"
  printf 'ok\n' > "$CLO/02_success.marker"

  node -e '
    const fs = require("fs");
    const inv = (p) => fs.readFileSync(p, "utf8").split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#")).map((l) => l.replace(/^@/, ""));
    const passResults = (p) => inv(p).map((n) => ({ name: n, ok: true, status: "pass" }));
    fs.writeFileSync(process.env.QOUT + "/02_results.json", JSON.stringify(passResults(process.env.QUAL_INV), null, 2));
    fs.writeFileSync(process.env.CLO + "/02_results.json", JSON.stringify(passResults(process.env.CLOSURE_INV), null, 2));
  ' || true
}

run_packet() {  # run_packet -> exit code
  set +e
  GITHUB_WORKSPACE="$ROOT" bash "$PACKET" >/dev/null 2>&1
  echo $?
  set -e
}

expect() {  # expect <name> <expected-exit> <actual-exit>
  local name="$1" want="$2" got="$3"
  if [ "$want" = "$got" ]; then
    echo "PASS $name"; PASS=$((PASS+1))
  else
    echo "FAIL $name (want exit=$want got exit=$got)"; FAIL=$((FAIL+1))
  fi
}

export QUAL_INV CLOSURE_INV QOUT CLO

# 1) Positive: complete valid evidence -> GO (exit 0).
mk_evidence ok ok
expect "packet positive GO" 0 "$(run_packet)"

# 2) Negative: missing closure results JSON -> NO-GO (exit 1).
mk_evidence ok ok; rm -f "$CLO/02_results.json"
expect "packet missing results NO-GO" 1 "$(run_packet)"

# 3) Negative: malformed closure results JSON -> NO-GO (exit 1).
mk_evidence ok ok; printf '{not valid json' > "$CLO/02_results.json"
expect "packet malformed results NO-GO" 1 "$(run_packet)"

# 4) Negative: failed closure result -> NO-GO (exit 1).
mk_evidence ok ok
node -e '
  const fs = require("fs");
  const p = process.env.CLO + "/02_results.json";
  const r = JSON.parse(fs.readFileSync(p, "utf8"));
  r[0].status = "fail"; r[0].ok = false;
  fs.writeFileSync(p, JSON.stringify(r, null, 2));
'
expect "packet failed result NO-GO" 1 "$(run_packet)"

# 5) Negative: incomplete (missing assertion) -> NO-GO (exit 1).
mk_evidence ok ok
node -e '
  const fs = require("fs");
  const p = process.env.CLO + "/02_results.json";
  const r = JSON.parse(fs.readFileSync(p, "utf8"));
  fs.writeFileSync(p, JSON.stringify(r.slice(0, r.length - 1), null, 2));
'
expect "packet incomplete result NO-GO" 1 "$(run_packet)"

# 6) Negative: missing closure success marker -> NO-GO (exit 1).
mk_evidence ok ok; rm -f "$CLO/02_success.marker"
expect "packet missing success marker NO-GO" 1 "$(run_packet)"

# 7) Negative: inconsistent summary vs JSON counts -> NO-GO (exit 1).
mk_evidence ok ok
echo "CLOSURE_TESTS pass=999 fail=0 unverified=0 total=999" > "$CLO/02_tests.log"
expect "packet inconsistent counts NO-GO" 1 "$(run_packet)"

echo "PACKET FIXTURES pass=$PASS fail=$FAIL"
[ "$FAIL" = "0" ]
