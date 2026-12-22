# Offline CLI-level regression for ci_evidence.py — CI freshness + Vercel identity.
# Executes the actual CLI and asserts BOTH the printed verdict and the exit code
# (exit 0 exclusively for GO; every rejection exits nonzero).
import json
import os
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
CLI = os.path.join(HERE, 'ci_evidence.py')
SHA = 'c' * 40

# Same 17 workflows as ci_evidence.py.
WF = [
    'Security Pipeline', 'Signup Default Role', 'Constitutional Validation',
    'Wave 5 Determinism Budgets', 'Constitutional Compliance Check',
    'Supabase Migrations', 'Lighthouse CI', 'Marketplace reliability',
    'Desloppify', 'CI/CD Pipeline', 'AS-001R Browser Sentinel Scan',
    'Hardening Validation Pipeline', 'Typecheck base/head delta',
    'Gate 1 Shipability', 'Technical Visibility', 'Full Pipeline', 'Release Gate',
]
VERCEL = ['Vercel \u2013 almona-portfolio-forge', 'Vercel \u2013 almona-slice0']

PASS = 0
FAIL = 0


def run_cli(name, runs, statuses, want_go):
    global PASS, FAIL
    with tempfile.NamedTemporaryFile('w', suffix='.json', delete=False) as f:
        json.dump({'workflow_runs': runs}, f)
        runs_path = f.name
    with tempfile.NamedTemporaryFile('w', suffix='.json', delete=False) as f:
        json.dump({'statuses': statuses}, f)
        statuses_path = f.name
    try:
        r = subprocess.run([sys.executable, CLI, runs_path, statuses_path, SHA],
                           capture_output=True, text=True)
    finally:
        os.unlink(runs_path)
        os.unlink(statuses_path)
    verdict = r.stdout.strip()
    want_rc = 0 if want_go else 1
    ok = (r.returncode == want_rc) and ((' GO' in verdict) == want_go)
    if ok:
        PASS += 1
        print(f'PASS {name} (rc={r.returncode} {verdict})')
    else:
        FAIL += 1
        print(f'FAIL {name} (rc={r.returncode} {verdict}, want rc={want_rc} {"GO" if want_go else "reject"})')


def run_entry(name, run_number, conclusion, status='completed'):
    return {'name': name, 'head_sha': SHA, 'run_number': run_number,
            'conclusion': conclusion, 'status': status}


def statuses(vercel_map, extra=None):
    s = [{'context': c, 'state': st} for c, st in vercel_map.items()]
    if extra:
        s.extend(extra)
    s.append({'context': 'continuous-integration/github', 'state': 'success'})
    return s


good_runs = [run_entry(w, 1, 'success') for w in WF]
good_vercel = statuses({c: 'success' for c in VERCEL})

# GO.
run_cli('all completed/success + exact Vercel success', good_runs, good_vercel, True)

# Failed workflow (latest run failure).
runs = [run_entry(w, 1, 'success') for w in WF]
runs.append(run_entry('Security Pipeline', 2, 'failure'))
run_cli('failed workflow', runs, good_vercel, False)

# Incomplete workflow (latest run in_progress).
runs = [run_entry(w, 1, 'success') for w in WF]
runs.append(run_entry('Full Pipeline', 2, 'success', status='in_progress'))
run_cli('incomplete workflow', runs, good_vercel, False)

# Missing workflow.
runs = [run_entry(w, 1, 'success') for w in WF if w != 'Release Gate']
run_cli('missing workflow', runs, good_vercel, False)

# Failed Vercel context.
run_cli('failed Vercel context', good_runs,
        statuses({c: 'success' for c in VERCEL}, None) if False else
        statuses({'Vercel \u2013 almona-portfolio-forge': 'success', 'Vercel \u2013 almona-slice0': 'failure'}), False)

# Missing Vercel context.
run_cli('missing Vercel context', good_runs,
        statuses({'Vercel \u2013 almona-portfolio-forge': 'success'}), False)

# Incorrect Vercel context (generic + unrelated).
run_cli('incorrect Vercel context', good_runs,
        statuses({'Vercel': 'success', 'Vercel \u2013 almona-slice0': 'success'}), False)

print(f'CI_EVIDENCE pass={PASS} fail={FAIL}')
sys.exit(1 if FAIL else 0)
