#!/usr/bin/env python3
"""Regression tests for the controlled Pillow security exception (fail-closed).

Exercises the ACTUAL ``pillow_exception.evaluate`` decision function with explicit
inputs, plus the CLI entry for evidence/exit-code/env-override cases. No network.
"""
import datetime
import json
import os
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pillow_exception as pe  # noqa: E402

AUTH_CTX = {
    "event_name": "pull_request",
    "repository": "almona02/almona-portfolio-forge",
    "pr_number": "196",
    "head_ref": "feat/as002b2-service-customer-party",
    "head_repo": "almona02/almona-portfolio-forge",
    "base_ref": "main",
    "base_repo": "almona02/almona-portfolio-forge",
}
NOW_OK = datetime.datetime.fromisoformat("2027-01-01T00:00:00+00:00")
NOW_EXPIRED = datetime.datetime.fromisoformat("2027-02-01T00:00:00+00:00")

PILLOW = {"name": "pillow", "version": "13.0.0", "vulns": []}
PILLOW_VULN = {
    "name": "pillow",
    "version": "13.0.0",
    "vulns": [{"id": "CVE-2026-137940", "aliases": ["GHSA-rr9w-vmjp-9cg9"]}],
}

pass_count = 0
fail_count = 0


def check(name, expected_ok, report, audit_rc, context=AUTH_CTX, now=NOW_OK):
    global pass_count, fail_count
    ok, msg = pe.evaluate(report, audit_rc, context, now)
    if ok == expected_ok:
        pass_count += 1
        print(f"PASS {name} (ok={ok})")
    else:
        fail_count += 1
        print(f"FAIL {name} (got ok={ok}, want {expected_ok}; msg={msg!r})")


def report(*deps):
    return {"dependencies": list(deps), "fixes": []}


# --- Original mandatory cases ---
check("no vulnerability", True, report(PILLOW), 0)
check("authorized finding", True, report(PILLOW_VULN), 1)
check("authorized finding after expiry", False, report(PILLOW_VULN), 1, now=NOW_EXPIRED)
check(
    "same finding, different version",
    False,
    report({"name": "pillow", "version": "12.1.1", "vulns": [{"id": "CVE-2026-137940", "aliases": ["GHSA-rr9w-vmjp-9cg9"]}]}),
    1,
)
check(
    "same finding, different package",
    False,
    report({"name": "other", "version": "13.0.0", "vulns": [{"id": "CVE-2026-137940"}]}),
    1,
)
unauth_ctx = dict(AUTH_CTX, pr_number="999")
check("authorized finding outside PR context", False, report(PILLOW_VULN), 1, context=unauth_ctx)
check(
    "authorized + unexcepted vulnerability",
    False,
    report(PILLOW_VULN, {"name": "requests", "version": "1.0.0", "vulns": [{"id": "CVE-9999-99999"}]}),
    1,
)
check("audit execution error (rc=2)", False, report(PILLOW_VULN), 2)

# --- New fail-closed false-PASS regressions ---
check("empty inventory", False, report(), 0)
check(
    "skipped package",
    False,
    report({"name": "pillow", "skip_reason": "Dependency not found on PyPI"}),
    1,
)
check("missing exit code (None)", False, report(PILLOW_VULN), None)
check(
    "rc=0 with findings (inconsistent)",
    False,
    report(PILLOW_VULN),
    0,
)
check(
    "rc=1 with no findings (inconsistent)",
    False,
    report(PILLOW),
    1,
)
check(
    "dependency missing version",
    False,
    report({"name": "pillow", "vulns": [{"id": "CVE-2026-137940"}]}),
    1,
)
check(
    "vulnerability missing id",
    False,
    report({"name": "pillow", "version": "13.0.0", "vulns": [{"aliases": ["GHSA-rr9w-vmjp-9cg9"]}]}),
    1,
)
check(
    "expected Pillow absent from inventory",
    False,
    report({"name": "requests", "version": "2.0.0", "vulns": []}),
    0,
)
check(
    "malformed vulnerability list",
    False,
    report({"name": "pillow", "version": "13.0.0", "vulns": "not-a-list"}),
    1,
)
check(
    "Pillow dependency without vulns field",
    False,
    report({"name": "pillow", "version": "13.0.0"}),
    0,
)
check("negative audit exit code", False, report(PILLOW_VULN), -1)
check("boolean audit exit code", False, report(PILLOW_VULN), True)


# --- CLI evidence / exit-code / env-override cases ---
def run_cli(args, env_extra=None):
    env = dict(os.environ)
    if env_extra:
        env.update(env_extra)
    return subprocess.run(
        [sys.executable, os.path.join(HERE, "pillow_exception.py"), *args],
        env=env,
        capture_output=True,
        text=True,
    )


def cli_check(name, expect_rc, args, env_extra=None):
    global pass_count, fail_count
    r = run_cli(args, env_extra)
    if r.returncode == expect_rc:
        pass_count += 1
        print(f"PASS {name} (rc={r.returncode})")
    else:
        fail_count += 1
        print(f"FAIL {name} (got rc={r.returncode}, want {expect_rc}; out={r.stdout!r} {r.stderr!r})")


with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as f:
    json.dump(report(PILLOW_VULN), f)
    good_json = f.name
with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as f:
    f.write("this is not json")
    bad_json = f.name

cli_check("missing evidence", 1, ["/nonexistent/audit.json", "1"])
cli_check("malformed evidence", 1, [bad_json, "1"])
cli_check("missing audit exit code", 1, [good_json])
# Env overrides must have no effect: the script derives context from GITHUB_*
# (absent here) and ignores PILLOW_EXCEPTION_* overrides -> not authorized -> FAIL.
cli_check(
    "env overrides cannot authorize context/extend expiry",
    1,
    [good_json, "1"],
    env_extra={
        "PILLOW_EXCEPTION_CONTEXT": "authorized",
        "PILLOW_EXCEPTION_NOW": "2027-01-01T00:00:00Z",
        "PILLOW_EXCEPTION_EXPIRY": "2099-01-01T00:00:00Z",
    },
)

os.unlink(good_json)
os.unlink(bad_json)

print(f"PILLOW_EXCEPTION pass={pass_count} fail={fail_count}")
sys.exit(1 if fail_count else 0)
