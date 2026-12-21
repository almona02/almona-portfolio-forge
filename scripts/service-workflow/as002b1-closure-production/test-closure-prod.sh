#!/usr/bin/env bash
# AS-002B1 closure production — local runner validation (no connected execution).
# - bash -n on every shell script and every workflow run block
# - exact migration hash verification
# - workflow gate sanity (label/branch/environment/staging SHA/run/delta)
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
WORKFLOW="$ROOT/.github/workflows/as002b1-closure-production.yml"
BASH_WIN="${BASH_WIN:-bash}"
# Convert to a Windows path so Windows Python can invoke it via subprocess.
BASH_WIN="$(cygpath -w "$(command -v bash)" 2>/dev/null || echo "$BASH_WIN")"

PASS=0; FAIL=0
ok() { echo "PASS $1"; PASS=$((PASS+1)); }
bad() { echo "FAIL $1"; FAIL=$((FAIL+1)); }

# 1) bash -n on the runner shell scripts.
for f in apply-closure-prod-migrations.sh produce-closure-prod-packet.sh capture-closure-prod-preflight.sh test-closure-prod-packet.sh; do
  if "$BASH_WIN" -n "$HERE/$f" 2>/dev/null; then ok "bash-n $f"; else bad "bash-n $f"; fi
done

# 2) Exact migration hash verification.
for spec in \
  "supabase/migrations/20261221010000_as002b1_enforce_canonical_intake.sql|46719a2c0cbc11956a7b115306346de33832409eaf2f998280b56b1bef5c2870" \
  "supabase/migrations/20261221020000_as002b1_closure_privilege_remediation.sql|1dee37e6977ba5dcc08044bfa86a9293f3ae2be2b514a2e7d79c1855304f3e4b"; do
  file="${spec%%|*}"; want="${spec#*|}"
  got="$(sha256sum "$ROOT/$file" | awk '{print $1}')"
  if [ "$got" = "$want" ]; then ok "sha $(basename "$file")"; else bad "sha $(basename "$file")"; fi
done

# 3) Workflow gate + run-block bash -n (parse with python/yaml).
PY=python3; command -v python3 >/dev/null 2>&1 || PY=python
"$PY" - "$WORKFLOW" "$ROOT" "$HERE" "$BASH_WIN" <<'PY'
import pathlib, subprocess, sys, yaml
wf_path, root, here, bash_exe = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
data = yaml.safe_load(pathlib.Path(wf_path).read_text())

jobs = data['jobs']
assert 'qualification' in jobs and 'cutover' in jobs, 'missing jobs'

# Gate strings.
wf_text = pathlib.Path(wf_path).read_text()
for needle in [
    "github.event.pull_request.number == 195",
    "as002b1-closure-production",
    "feat/as002b1-closure-r2",
    "e7f0965bdb639ba042b0c5948ce4d39b670dfc33",
    "50748997911",
    "almona main project / production",
    "shfsebdncjnncqqnewfj",
    "46719a2c0cbc11956a7b115306346de33832409eaf2f998280b56b1bef5c2870",
    "1dee37e6977ba5dcc08044bfa86a9293f3ae2be2b514a2e7d79c1855304f3e4b",
]:
    assert needle in wf_text, f'missing gate: {needle}'

# Collect every run block and bash -n each.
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

echo "REG closure-prod: pass=$PASS fail=$FAIL"
[ "$FAIL" = "0" ]
