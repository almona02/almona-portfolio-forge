# AS-002B2 production qualification — CI evidence freshness + Vercel identity.
# Reads the GitHub actions runs JSON and commit statuses JSON (already fetched by
# the workflow) and validates that, for the exact candidate SHA:
#   - each of the 17 applicable workflows has a completed, successful LATEST run
#     (an older success plus a newer failure/incomplete run => NO-GO);
#   - exactly the two established Vercel status contexts are present and success.
# Emits `CI_EVIDENCE GO` or `CI_EVIDENCE <reason>`. Testable offline.
import json
import sys

REQUIRED_WORKFLOWS = [
    'Security Pipeline',
    'Signup Default Role',
    'Constitutional Validation',
    'Wave 5 Determinism Budgets',
    'Constitutional Compliance Check',
    'Supabase Migrations',
    'Lighthouse CI',
    'Marketplace reliability',
    'Desloppify',
    'CI/CD Pipeline',
    'AS-001R Browser Sentinel Scan',
    'Hardening Validation Pipeline',
    'Typecheck base/head delta',
    'Gate 1 Shipability',
    'Technical Visibility',
    'Full Pipeline',
    'Release Gate',
]

# Established Vercel commit-status contexts (verified on PR #196 qualified SHA).
VERCEL_CONTEXTS = ['Vercel \u2013 almona-portfolio-forge', 'Vercel \u2013 almona-slice0']


def _latest_runs(runs, sha):
    latest = {}
    for r in runs:
        if r.get('head_sha') != sha:
            continue
        name = r.get('name')
        if name not in REQUIRED_WORKFLOWS:
            continue
        if name not in latest or r.get('run_number', 0) > latest[name].get('run_number', 0):
            latest[name] = r
    return latest


def check(runs_path, statuses_path, sha):
    with open(runs_path, encoding='utf-8') as f:
        runs = json.load(f).get('workflow_runs', [])
    with open(statuses_path, encoding='utf-8') as f:
        statuses = json.load(f).get('statuses', [])

    latest = _latest_runs(runs, sha)
    missing = [w for w in REQUIRED_WORKFLOWS if w not in latest]
    if missing:
        return 'missing-workflows:' + ','.join(sorted(missing))

    not_green = [
        w for w, r in latest.items()
        if r.get('status') != 'completed' or r.get('conclusion') != 'success'
    ]
    if not_green:
        return 'not-green:' + ','.join(sorted(not_green))

    vercel = {s.get('context'): s.get('state') for s in statuses if s.get('context') in VERCEL_CONTEXTS}
    if set(vercel.keys()) != set(VERCEL_CONTEXTS):
        return 'vercel-contexts:' + ','.join(sorted(vercel.keys()))
    if any(state != 'success' for state in vercel.values()):
        return 'vercel-not-success:' + repr(vercel)

    return 'GO'


if __name__ == '__main__':
    result = check(sys.argv[1], sys.argv[2], sys.argv[3])
    print('CI_EVIDENCE ' + result)
    sys.exit(0 if result == 'GO' else 1)
