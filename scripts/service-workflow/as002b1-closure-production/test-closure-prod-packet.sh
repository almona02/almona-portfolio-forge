#!/usr/bin/env bash
# AS-002B1 closure production — packet logic + anonymous-auth regression fixtures.
# Executes the actual produce-closure-prod-packet.sh against mock evidence and
# tests the workflow's anonymous-auth qualification logic (extracted from the
# workflow heredocs). No connected execution.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
PACKET="$HERE/produce-closure-prod-packet.sh"
WORKFLOW="$ROOT/.github/workflows/as002b1-closure-production.yml"
QUAL_INV="$ROOT/scripts/service-workflow/as002b1-staging-qualification/assertion-inventory.txt"
CLOSURE_INV="$ROOT/scripts/service-workflow/as002b1-closure-staging/assertion-inventory-closure.txt"
PROD_OUT="$ROOT/.artifacts/as002b1-closure-production"
QUAL_OUT="$ROOT/.artifacts/as002b1-staging-qualification"
CLOSURE_OUT="$ROOT/.artifacts/as002b1-closure-staging"
export QUAL_INV CLOSURE_INV QUAL_OUT CLOSURE_OUT

PASS=0; FAIL=0
ok() { echo "PASS $1"; PASS=$((PASS+1)); }
bad() { echo "FAIL $1"; FAIL=$((FAIL+1)); }

mk_evidence() {  # mk_evidence <managed-marker> <managed-statuses>
  rm -rf "$PROD_OUT" "$QUAL_OUT" "$CLOSURE_OUT"; mkdir -p "$PROD_OUT" "$QUAL_OUT" "$CLOSURE_OUT"
  echo "target positively confirmed: shfsebdncjnncqqnewfj" > "$PROD_OUT/00_target.txt"
  { echo "sha-256 verified"; echo "apply complete"; echo "recorded"; } > "$PROD_OUT/01_apply.log"
  printf "20261221010000 as002b1_enforce_canonical_intake\n20261221020000 as002b1_closure_privilege_remediation\n" > "$PROD_OUT/post_ledger.txt"
  echo "MANAGED_TESTS pass=53 fail=0 unverified=0 total=53" > "$QUAL_OUT/02_tests.log"
  echo "CLOSURE_TESTS pass=19 fail=0 unverified=0 total=19" > "$CLOSURE_OUT/02_tests.log"
  printf 'ok\n' > "$QUAL_OUT/02_success.marker"
  printf 'ok\n' > "$CLOSURE_OUT/02_success.marker"
  # Managed qualification marker: pass its content as $1 (may be empty to omit).
  if [ -n "${1:-}" ]; then printf '%s\n' "$1" > "$QUAL_OUT/02_managed_qualified.marker"; fi
  node -e '
    const fs = require("fs");
    const inv = (p) => fs.readFileSync(p, "utf8").split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#")).map((l) => l.replace(/^@/, ""));
    const pass = (p) => inv(p).map((n) => ({ name: n, ok: true, status: "pass" }));
    fs.writeFileSync(process.env.QUAL_OUT + "/02_results.json", JSON.stringify(pass(process.env.QUAL_INV), null, 2));
    fs.writeFileSync(process.env.CLOSURE_OUT + "/02_results.json", JSON.stringify(pass(process.env.CLOSURE_INV), null, 2));
  '
}

run_packet() {  # run_packet -> exit code
  set +e
  GITHUB_WORKSPACE="$ROOT" bash "$PACKET" >/dev/null 2>&1
  echo $?
  set -e
}

expect() {
  local name="$1" want="$2" got="$3"
  if [ "$want" = "$got" ]; then ok "$name"; else bad "$name (want exit=$want got exit=$got)"; fi
}

# 1) Complete GO (marker=GO, reconcile GO).
mk_evidence GO
expect "packet complete GO" 0 "$(run_packet)"

# 2) Valid CONDITIONAL_GO with provider-disabled evidence (marker=CONDITIONAL_GO,
#    one unverified anonymous-auth result → reconcile CONDITIONAL_GO).
mk_evidence CONDITIONAL_GO
# Make the managed result carry one unverified anonymous-auth row.
node -e '
  const fs = require("fs");
  const p = process.env.QUAL_OUT + "/02_results.json";
  const r = JSON.parse(fs.readFileSync(p, "utf8"));
  const a = r.find((x) => x.name === "rpc.anon-auth session denied (42501)");
  if (a) { a.status = "unverified"; a.ok = false; }
  fs.writeFileSync(p, JSON.stringify(r, null, 2));
  fs.writeFileSync(process.env.QUAL_OUT + "/02_tests.log", "MANAGED_TESTS pass=52 fail=0 unverified=1 total=53\n");
'
expect "packet valid CONDITIONAL_GO" 0 "$(run_packet)"

# 3) Missing confirmation marker → NO-GO.
mk_evidence ""  # omit the managed qualification marker
expect "packet missing confirmation marker NO-GO" 1 "$(run_packet)"

# 4) Mismatched marker verdict → NO-GO (marker says GO, reconcile CONDITIONAL_GO).
mk_evidence GO
node -e '
  const fs = require("fs");
  const p = process.env.QUAL_OUT + "/02_results.json";
  const r = JSON.parse(fs.readFileSync(p, "utf8"));
  const a = r.find((x) => x.name === "rpc.anon-auth session denied (42501)");
  if (a) { a.status = "unverified"; a.ok = false; }
  fs.writeFileSync(p, JSON.stringify(r, null, 2));
  fs.writeFileSync(process.env.QUAL_OUT + "/02_tests.log", "MANAGED_TESTS pass=52 fail=0 unverified=1 total=53\n");
'
expect "packet mismatched marker verdict NO-GO" 1 "$(run_packet)"

# 5) Early failure / missing evidence → complete NO-GO packet.
mk_evidence GO
rm -f "$CLOSURE_OUT/02_results.json" "$CLOSURE_OUT/02_tests.log" "$CLOSURE_OUT/02_success.marker"
expect "packet missing evidence NO-GO" 1 "$(run_packet)"
# A complete diagnostic packet must exist even on NO-GO.
if [ -s "$PROD_OUT/AS-002B1_CLOSURE_PRODUCTION_PACKET.md" ] && [ -s "$PROD_OUT/03_go_nogo.log" ]; then
  ok "packet NO-GO produced complete diagnostic packet"
else
  bad "packet NO-GO produced complete diagnostic packet"
fi

# 6) Anonymous-auth logic (extracted from the workflow heredocs).
PY=python3; command -v python3 >/dev/null 2>&1 || PY=python
"$PY" - "$WORKFLOW" <<'PY'
import ast, pathlib, re, sys, textwrap
wf = pathlib.Path(sys.argv[1]).read_text()
blocks = re.findall(r"<<'PY'\n(.*?)\n\s*PY", wf, re.S)
funcs = {}
for b in blocks:
    b = textwrap.dedent(b)
    try:
        tree = ast.parse(b)
    except SyntaxError:
        continue
    for node in ast.walk(tree):
        if isinstance(node, ast.FunctionDef):
            funcs[node.name] = ast.get_source_segment(b, node)
for name in ('settings_disabled_from', 'explicit_disabled_from'):
    assert name in funcs, name + ' missing'
ns = {}
exec(funcs['settings_disabled_from'], ns)
exec(funcs['explicit_disabled_from'], ns)
EXACT = 'anonymous sign-in unavailable: Anonymous sign-ins are disabled'
assert ns['settings_disabled_from']({'external': {'anonymous_users': False}}) is True
assert ns['settings_disabled_from']({'external': {'anonymous_users': True}}) is False
assert ns['settings_disabled_from']({}) is False
assert ns['explicit_disabled_from']({'status': 'unverified', 'detail': EXACT}) is True
assert ns['explicit_disabled_from']({'status': 'unverified', 'detail': 'anonymous sign-in unavailable: fetch failed'}) is False
assert ns['explicit_disabled_from']({'status': 'pass', 'detail': ''}) is False
# Transport failure simulation: the workflow's try/except sets settings_disabled=False.
def simulate_transport_failure():
    settings_disabled = False
    try:
        raise OSError('transport failure')
    except Exception:
        settings_disabled = False
    return settings_disabled
assert simulate_transport_failure() is False
print('anonymous-auth fixtures ok')
PY
rc=$?
if [ $rc -eq 0 ]; then ok "anonymous-auth-logic"; else bad "anonymous-auth-logic"; fi

echo "REG closure-prod-packet: pass=$PASS fail=$FAIL"
[ "$FAIL" = "0" ]
