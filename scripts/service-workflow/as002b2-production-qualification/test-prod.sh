#!/usr/bin/env bash
# AS-002B2 production qualification — local runner validation (no connected DB).
# - bash -n on every production shell script and every workflow run block
# - exact migration hash verification
# - workflow gate sanity (label/branch/environment/staging SHA/run/artifact)
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
WORKFLOW="$ROOT/.github/workflows/as002b2-production-qualification.yml"
BASH_WIN="${BASH_WIN:-bash}"
BASH_WIN="$(cygpath -w "$(command -v bash)" 2>/dev/null || echo "$BASH_WIN")"

PASS=0; FAIL=0
ok() { echo "PASS $1"; PASS=$((PASS+1)); }
bad() { echo "FAIL $1"; FAIL=$((FAIL+1)); }

# 1) bash -n on the production runner scripts.
for f in apply-prod-migrations.sh produce-prod-packet.sh capture-prod-preflight.sh test-prod-packet.sh; do
  if "$BASH_WIN" -n "$HERE/$f" 2>/dev/null; then ok "bash-n $f"; else bad "bash-n $f"; fi
done

# 1b) node --check on the production .mjs entry points.
for m in run-managed-tests-prod.mjs target-validate-prod.mjs test-prod-runner.mjs; do
  if node --check "$HERE/$m" 2>/dev/null; then ok "node-check $m"; else bad "node-check $m"; fi
done

# 1c) Offline production entry-point regression (mocked connections).
if node "$HERE/test-prod-runner.mjs" > /tmp/as002b2_prod_runner.log 2>&1; then
  ok "production entry-point offline"; cat /tmp/as002b2_prod_runner.log
else
  bad "production entry-point offline"; cat /tmp/as002b2_prod_runner.log
fi

# 1d) CI evidence freshness + Vercel identity regression (offline fixtures).
PY1=python3; command -v python3 >/dev/null 2>&1 || PY1=python
if "$PY1" "$HERE/test-ci-evidence.py" > /tmp/as002b2_ci.log 2>&1; then
  ok "ci-evidence freshness+vercel"; cat /tmp/as002b2_ci.log
else
  bad "ci-evidence freshness+vercel"; cat /tmp/as002b2_ci.log
fi

# 1e) SEC-PILLOW-01 + SEC-PILLOW-02 controlled exception regression.
if "$PY1" "$ROOT/scripts/security/test_pillow_exception.py" > /tmp/as002b2_pillow.log 2>&1; then
  ok "pillow exception (SEC-PILLOW-01 + SEC-PILLOW-02, incl. CLI release fixtures)"; tail -n 1 /tmp/as002b2_pillow.log
else
  bad "pillow exception (SEC-PILLOW-01 + SEC-PILLOW-02, incl. CLI release fixtures)"; cat /tmp/as002b2_pillow.log
fi

# 2) Exact migration hash verification.
for spec in \
  "supabase/migrations/20261222000000_as002b2_service_customer_party.sql|899f835329fa8dd7ba5a4753fb7cedbaf604653f632123f58e7d7eabf7902e0c" \
  "supabase/migrations/20261222010000_as002b2_stale_revision_pt409.sql|00c6dd4ff1eb6107e3d137ca6e83a4d1f477ea5a696ad7b95ee53d61cc1f6a24"; do
  file="${spec%%|*}"; want="${spec#*|}"
  got="$(sed 's/\r$//' "$ROOT/$file" | sha256sum | awk '{print $1}')"
  if [ "$got" = "$want" ]; then ok "sha $(basename "$file")"; else bad "sha $(basename "$file")"; fi
done

# 2b) Production + security exact-delta regression (14 files vs staging baseline).
DELTA_FILES="$(git -C "$ROOT" diff --name-only 22ba77efc9342220058f02dad10fcccdae2a2d56 2>/dev/null | sort | tr '\n' ' ' | sed 's/ $//')"
EXPECTED_DELTA=".github/workflows/as002b2-production-qualification.yml .github/workflows/full-pipeline.yml scripts/security/pillow_exception.py scripts/security/test_pillow_exception.py scripts/service-workflow/as002b2-production-qualification/apply-prod-migrations.sh scripts/service-workflow/as002b2-production-qualification/capture-prod-preflight.sh scripts/service-workflow/as002b2-production-qualification/ci_evidence.py scripts/service-workflow/as002b2-production-qualification/produce-prod-packet.sh scripts/service-workflow/as002b2-production-qualification/run-managed-tests-prod.mjs scripts/service-workflow/as002b2-production-qualification/target-validate-prod.mjs scripts/service-workflow/as002b2-production-qualification/test-ci-evidence.py scripts/service-workflow/as002b2-production-qualification/test-prod-packet.sh scripts/service-workflow/as002b2-production-qualification/test-prod-runner.mjs scripts/service-workflow/as002b2-production-qualification/test-prod.sh"
if [ "$DELTA_FILES" = "$EXPECTED_DELTA" ]; then
  ok "production+security exact-delta (14 files)"
else
  bad "production+security exact-delta (got: ${DELTA_FILES})"
fi

# 3) Workflow gate + run-block bash -n (parse with python/yaml).
PY=python3; command -v python3 >/dev/null 2>&1 || PY=python
"$PY" - "$WORKFLOW" "$ROOT" "$HERE" "$BASH_WIN" <<'PY'
import pathlib, subprocess, sys, yaml
wf_path, root, here, bash_exe = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
data = yaml.safe_load(pathlib.Path(wf_path).read_text())
jobs = data['jobs']
assert 'qualification' in jobs and 'cutover' in jobs, 'missing jobs'
wf_text = pathlib.Path(wf_path).read_text()
for needle in [
    "github.event.pull_request.number == 196",
    "as002b2-production-qualification",
    "feat/as002b2-service-customer-party",
    "22ba77efc9342220058f02dad10fcccdae2a2d56",
    "51101346395",
    "17564223295",
    "almona main project / production",
    "shfsebdncjnncqqnewfj",
    "899f835329fa8dd7ba5a4753fb7cedbaf604653f632123f58e7d7eabf7902e0c",
    "00c6dd4ff1eb6107e3d137ca6e83a4d1f477ea5a696ad7b95ee53d61cc1f6a24",
]:
    assert needle in wf_text, f'missing gate: {needle}'
run_blocks = []
for job in jobs.values():
    for step in job.get('steps', []):
        if 'run' in step:
            run_blocks.append(step['run'])
tmp = pathlib.Path(root) / '.artifacts' / '_prod_run_blocks'
tmp.mkdir(parents=True, exist_ok=True)
for i, block in enumerate(run_blocks):
    f = tmp / f'run_{i}.sh'
    f.write_text(block, encoding='utf-8')
    r = subprocess.run([bash_exe, '-n', str(f)], capture_output=True, text=True)
    assert r.returncode == 0, f'run block {i} bash -n failed:\n{r.stderr}'
print(f'workflow gates + {len(run_blocks)} run blocks bash -n ok')
PY
rc=$?
if [ $rc -eq 0 ]; then ok "workflow-gates-and-run-blocks"; else bad "workflow-gates-and-run-blocks"; fi

echo "REG prod: pass=$PASS fail=$FAIL"
[ "$FAIL" = "0" ]
