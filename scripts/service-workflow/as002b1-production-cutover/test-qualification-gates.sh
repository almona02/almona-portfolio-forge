#!/usr/bin/env bash
# Qualification-gate fixtures for the AS-002B1 production cutover.
# - Git/delta/ancestor/CI/anonymous logic (extracted from the workflow)
# - Evidence-step reconciliation (actual reconcile-results.mjs)
# - bash -n on every workflow run block
# - Complete managed-acceptance run block executed with offline mocks
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
WORKFLOW="$ROOT/.github/workflows/as002b1-production-cutover.yml"
INVENTORY="$ROOT/scripts/service-workflow/as002b1-staging-qualification/assertion-inventory.txt"
RECONCILE="$ROOT/scripts/service-workflow/as002b1-staging-qualification/reconcile-results.mjs"
PASS=0; FAIL=0
ok() { echo "PASS $1"; PASS=$((PASS+1)); }
bad() { echo "FAIL $1"; FAIL=$((FAIL+1)); }

tmp="$(mktemp -d)"
fdir="$(mktemp -d)"
mockdir="$(mktemp -d)"
trap 'rm -rf "$tmp" "$fdir" "$mockdir"' EXIT

EXPECTED_DELTA=$'.github/workflows/as002b1-production-cutover.yml\nscripts/service-workflow/as002b1-production-cutover/apply-prod-migrations.sh\nscripts/service-workflow/as002b1-production-cutover/test-validate-prod-target.sh\nscripts/service-workflow/as002b1-production-cutover/test-qualification-gates.sh\nscripts/service-workflow/as002b1-production-cutover/validate-prod-target.sh'

cd "$tmp"
git init -q
git config user.email t@example.com
git config user.name t
echo staging > staging.txt
git add staging.txt
git commit -qm staging
STAGING=$(git rev-parse HEAD)

mkdir -p .github/workflows scripts/service-workflow/as002b1-production-cutover
for f in \
  .github/workflows/as002b1-production-cutover.yml \
  scripts/service-workflow/as002b1-production-cutover/validate-prod-target.sh \
  scripts/service-workflow/as002b1-production-cutover/apply-prod-migrations.sh \
  scripts/service-workflow/as002b1-production-cutover/test-validate-prod-target.sh \
  scripts/service-workflow/as002b1-production-cutover/test-qualification-gates.sh; do
  echo x > "$f"
  git add "$f"
done
git commit -qm candidate
CANDIDATE=$(git rev-parse HEAD)

if git merge-base --is-ancestor "$STAGING" "$CANDIDATE"; then ok "ancestor-positive"; else bad "ancestor-positive"; fi
delta="$(git diff --name-only "$STAGING" "$CANDIDATE" | sort)"
if [ "$delta" = "$(printf '%s\n' "$EXPECTED_DELTA" | sort)" ]; then ok "five-file-delta-positive"; else bad "five-file-delta-positive (got: $delta)"; fi
echo extra > extra.txt
git add extra.txt
git commit -qm extra
CANDIDATE_EXTRA=$(git rev-parse HEAD)
delta2="$(git diff --name-only "$STAGING" "$CANDIDATE_EXTRA" | sort)"
if echo "$delta2" | grep -qx extra.txt; then ok "sixth-file-negative-detected"; else bad "sixth-file-negative-detected"; fi
git checkout -q --orphan orphan
git rm -rfq . 2>/dev/null || true
echo orphan > orphan.txt
git add orphan.txt
git commit -qm orphan
ORPHAN=$(git rev-parse HEAD)
if git merge-base --is-ancestor "$STAGING" "$ORPHAN"; then bad "ancestor-negative"; else ok "ancestor-negative"; fi

PY=python3; command -v python3 >/dev/null 2>&1 || PY=python
BASH_WIN="$(cygpath -w "$(command -v bash)" 2>/dev/null || command -v bash)"
export BASH_WIN

# CI + anonymous-auth logic (extracted from the actual workflow).
"$PY" - "$WORKFLOW" <<'PY'
import ast, re, pathlib, sys, textwrap
wf = pathlib.Path(sys.argv[1]).read_text()
m = re.search(r"required = \{(.*?)\}", wf, re.S)
required = set(re.findall(r"'([^']+)'", m.group(1)))
assert len(required) == 18
def ci_missing(runs, sha):
    successful = {r['name'] for r in runs if r.get('head_sha') == sha and r.get('conclusion') == 'success'}
    return required - successful
assert ci_missing([{'name': n, 'head_sha': 'c', 'conclusion': 'success'} for n in required], 'c') == set()
assert ci_missing([{'name': n, 'head_sha': 'c', 'conclusion': 'success'} for n in sorted(required - {'Release Gate'})], 'c') == {'Release Gate'}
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
    assert name in funcs
ns = {}
exec(funcs['settings_disabled_from'], ns)
exec(funcs['explicit_disabled_from'], ns)
EXACT = 'anonymous sign-in unavailable: Anonymous sign-ins are disabled'
assert ns['settings_disabled_from']({'external': {'anonymous_users': False}}) is True
assert ns['settings_disabled_from']({'external': {'anonymous_users': True}}) is False
assert ns['settings_disabled_from']({}) is False
assert ns['explicit_disabled_from']({'status': 'unverified', 'detail': EXACT}) is True
assert ns['explicit_disabled_from']({'status': 'unverified', 'detail': 'anonymous sign-in unavailable: sign-ins disabled'}) is False
assert ns['explicit_disabled_from']({'status': 'unverified', 'detail': 'anonymous sign-in unavailable: fetch failed'}) is False
assert ns['explicit_disabled_from']({'status': 'pass', 'detail': ''}) is False
print('ci + anonymous-auth fixtures ok')
PY
rc=$?
if [ $rc -eq 0 ]; then ok "ci-anon-workflow-logic"; else bad "ci-anon-workflow-logic"; fi

# Entire evidence-step reconciliation via the actual reconciler.
"$PY" - "$INVENTORY" "$fdir" <<'PY'
import json, sys
inv, fdir = sys.argv[1], sys.argv[2]
names = [l.strip() for l in open(inv) if l.strip() and not l.strip().startswith('#')]
names = [n[1:] if n.startswith('@') else n for n in names]
assert len(names) == 53
complete = [{'name': n, 'status': 'pass'} for n in names]
json.dump(complete, open(fdir + '/complete.json', 'w'))
json.dump(complete[:-1], open(fdir + '/incomplete.json', 'w'))
json.dump(complete + [complete[0]], open(fdir + '/duplicate.json', 'w'))
json.dump([], open(fdir + '/empty.json', 'w'))
open(fdir + '/malformed.json', 'w').write('{not json')
PY

check_reconcile() {
  local rf="$1" marker="$2" expect="$3" rec rc verdict results_ok
  set +e
  if [ "$rf" = "MISSING" ]; then
    rec="$(INVENTORY="$INVENTORY" RESULTS="$fdir/nonexistent.json" node "$RECONCILE" 2>/dev/null)"
  else
    rec="$(INVENTORY="$INVENTORY" RESULTS="$rf" node "$RECONCILE" 2>/dev/null)"
  fi
  rc=$?
  set -e
  verdict="$(echo "$rec" | sed -nE 's/^RECONCILE verdict=([A-Z_]+).*/\1/p')"
  results_ok=0
  if [ "$rc" -eq 0 ] && [ "$verdict" = "$marker" ] && [ -n "$marker" ]; then results_ok=1; fi
  if [ "$expect" = "ok" ] && [ "$results_ok" = "1" ]; then ok "reconcile-$rf-ok"
  elif [ "$expect" = "fail" ] && [ "$results_ok" = "0" ]; then ok "reconcile-$rf-fail"
  else bad "reconcile-$rf (rc=$rc verdict=$verdict)"; fi
}
check_reconcile "$fdir/complete.json" "GO" "ok"
check_reconcile "$fdir/incomplete.json" "GO" "fail"
check_reconcile "$fdir/duplicate.json" "GO" "fail"
check_reconcile "$fdir/empty.json" "GO" "fail"
check_reconcile "$fdir/malformed.json" "GO" "fail"
check_reconcile "MISSING" "GO" "fail"

# bash -n on every workflow run block + execute the complete managed block
# against offline mocks (GO / valid CONDITIONAL_GO / rejected Auth settings).
"$PY" - "$WORKFLOW" "$fdir" "$mockdir" <<'PY'
import os, pathlib, subprocess, sys, yaml

wf = pathlib.Path(sys.argv[1])
work = pathlib.Path(sys.argv[2])
mock = pathlib.Path(sys.argv[3])
bash_exe = os.environ.get('BASH_WIN', 'bash')

data = yaml.safe_load(wf.read_text())
run_blocks = []
for job in data['jobs'].values():
    for step in job.get('steps', []):
        if 'run' in step:
            run_blocks.append(step['run'])

# 1. bash -n on every run block.
for i, block in enumerate(run_blocks):
    f = work / f'run_{i}.sh'
    f.write_text(block)
    r = subprocess.run([bash_exe, '-n', str(f)], capture_output=True, text=True)
    assert r.returncode == 0, f'run block {i} bash -n failed:\n{r.stderr}'
print(f'bash -n ok: {len(run_blocks)} run blocks')

# 2. The complete managed-acceptance run block against offline mocks.
managed = next(b for b in run_blocks if 'run-managed-tests.mjs' in b)
assert 'python3 - ' in managed or 'python3 -' in managed.replace('\n', ' '), 'anonymous check missing'

(mock / 'node').write_text("""#!/usr/bin/env bash
case "$*" in
  *run-managed-tests.mjs*)
    mkdir -p .artifacts/as002b1-staging-qualification
    echo '[]' > .artifacts/as002b1-staging-qualification/02_results.json
    echo "MANAGED_TESTS pass=52 fail=0 unverified=1 total=53"
    ;;
  *reconcile-results.mjs*)
    echo "$MOCK_RECONCILE"
    ;;
esac
""")
(mock / 'python3').write_text("#!/usr/bin/env bash\nexit \"${MOCK_ANON_EXIT:-1}\"\n")
for name in ('node', 'python3'):
    (mock / name).chmod(0o755)

def run_scenario(name, reconcile, anon_exit, expect_marker):
    sdir = work / name
    sdir.mkdir(exist_ok=True)
    (sdir / 'cutover-evidence').mkdir(exist_ok=True)
    (sdir / '.artifacts' / 'as002b1-staging-qualification').mkdir(parents=True, exist_ok=True)
    script = sdir / 'managed.sh'
    script.write_text(managed)
    env = dict(os.environ)
    env['PATH'] = str(mock) + os.pathsep + env.get('PATH', '')
    env['MOCK_RECONCILE'] = reconcile
    env['MOCK_ANON_EXIT'] = str(anon_exit)
    r = subprocess.run([bash_exe, str(script)], cwd=str(sdir), env=env, capture_output=True, text=True)
    marker = sdir / 'cutover-evidence' / '02_tests_ok.txt'
    got = marker.read_text().strip() if marker.exists() else ''
    if expect_marker:
        assert got == expect_marker, f'{name}: marker={got!r} expected {expect_marker!r} rc={r.returncode} stderr={r.stderr}'
    else:
        assert got == '' and r.returncode != 0, f'{name}: expected no marker + failure, got marker={got!r} rc={r.returncode}'
    print(f'{name}: marker={got!r} rc={r.returncode}')

run_scenario('scenario-go', 'RECONCILE verdict=GO pass=53 fail=0 unverified=0 total=53 note=none', 0, 'GO')
run_scenario('scenario-conditional-valid', 'RECONCILE verdict=CONDITIONAL_GO pass=52 fail=0 unverified=1 total=53 note=none', 0, 'CONDITIONAL_GO')
run_scenario('scenario-conditional-rejected', 'RECONCILE verdict=CONDITIONAL_GO pass=52 fail=0 unverified=1 total=53 note=none', 1, None)
PY
rc=$?
if [ $rc -eq 0 ]; then ok "run-blocks-bash-n-and-mocks"; else bad "run-blocks-bash-n-and-mocks"; fi

echo "REG qualification-gates: pass=$PASS fail=$FAIL"
[ "$FAIL" = "0" ]
