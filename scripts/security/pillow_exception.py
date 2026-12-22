#!/usr/bin/env python3
"""Controlled, fail-closed security exception for the unreleased Pillow fix.

Authorizes EXACTLY one finding — pillow==13.0.0 with CVE-2026-137940 /
GHSA-rr9w-vmjp-9cg9 — and only within the approved same-repository PR #196 CI
context, and only before the immutable expiry timestamp. Every other
vulnerability, package, version, context, an empty/skipped/incomplete inventory,
an inconsistent audit exit code, or an audit error produces a non-zero exit.

The decision is a pure function ``evaluate(report, audit_rc, context, now)`` so
it is offline-testable through explicit inputs. The CLI derives the context from
GitHub Actions env only (no environment overrides exist for expiry, time, or
context — those cannot be extended or spoofed at runtime).

SEC-PILLOW-01 / human authorization: AUTHORIZE SEC-PILLOW-01.
"""
import json
import os
import sys
from datetime import datetime, timezone

AUTHORIZED_PACKAGE = "pillow"
AUTHORIZED_VERSION = "13.0.0"
AUTHORIZED_IDS = {"CVE-2026-137940", "GHSA-rr9w-vmjp-9cg9"}
# Immutable expiry: 2027-01-21T00:00:00Z.
EXPIRY = datetime.fromisoformat("2027-01-21T00:00:00+00:00")
PR_NUMBER = "196"
AUTHORIZED_REPOSITORY = "almona02/almona-portfolio-forge"
AUTHORIZED_HEAD_REF = "feat/as002b2-service-customer-party"
AUTHORIZED_BASE_REF = "main"


def context_authorized(context):
    """Exact authorized CI context: PR #196, same-repository head, feature branch."""
    if not isinstance(context, dict):
        return False
    return (
        context.get("event_name") == "pull_request"
        and context.get("repository") == AUTHORIZED_REPOSITORY
        and str(context.get("pr_number")) == PR_NUMBER
        and context.get("head_ref") == AUTHORIZED_HEAD_REF
        and context.get("head_repo") == AUTHORIZED_REPOSITORY
        and context.get("base_ref") == AUTHORIZED_BASE_REF
        and context.get("base_repo") == AUTHORIZED_REPOSITORY
    )


def evaluate(report, audit_rc, context, now):
    """Return (ok: bool, message: str) for a parsed pip-audit report.

    ``audit_rc`` is the pip-audit exit code (required integer). ``context`` is a
    dict of GitHub context fields. ``now`` is a timezone-aware datetime.
    """
    # 1. The audit exit code must be exactly integer 0 or 1 (reject boolean,
    #    negative, missing, and any other invalid value).
    if isinstance(audit_rc, bool) or not isinstance(audit_rc, int) or audit_rc not in (0, 1):
        return False, f"FAIL: audit exit code must be integer 0 or 1 (got {audit_rc!r})"

    # 2. Valid, nonempty dependency inventory.
    if not isinstance(report, dict):
        return False, "FAIL: malformed audit report"
    deps = report.get("dependencies")
    if not isinstance(deps, list) or not deps:
        return False, "FAIL: empty or missing dependency inventory"

    # 3. Reject skipped packages, missing version/vulnerability fields, and
    #    malformed dependency records.
    vulns = []
    pillow_seen = False
    for dep in deps:
        if not isinstance(dep, dict):
            return False, "FAIL: malformed dependency record"
        name = dep.get("name")
        if not isinstance(name, str) or not name:
            return False, "FAIL: dependency missing name"
        if dep.get("skip_reason") is not None:
            return False, f"FAIL: package was skipped and not audited: {name}"
        version = dep.get("version")
        if not isinstance(version, str) or not version:
            return False, f"FAIL: dependency missing version: {name}"
        if name == AUTHORIZED_PACKAGE:
            pillow_seen = True
        dep_vulns = dep.get("vulns")
        if not isinstance(dep_vulns, list):
            return False, f"FAIL: malformed vulnerability list for {name}"
        for vuln in dep_vulns:
            if not isinstance(vuln, dict) or not isinstance(vuln.get("id"), str) or not vuln.get("id"):
                return False, f"FAIL: malformed vulnerability record for {name}"
            ids = {vuln["id"]} | set(vuln.get("aliases", []) or [])
            vulns.append((name, version, ids))

    # 4. The audit must actually have covered the expected Pillow dependency.
    if not pillow_seen:
        return False, "FAIL: expected Pillow dependency not present in inventory"

    # 5. Exit-code/findings consistency.
    has_findings = bool(vulns)
    if audit_rc == 0 and has_findings:
        return False, "FAIL: audit reported clean (rc=0) but findings are present"
    if audit_rc == 1 and not has_findings:
        return False, "FAIL: audit reported findings (rc=1) but none are present"

    if not has_findings:
        return True, "PASS: no vulnerabilities found"

    # 6. Classify findings.
    exceptions = []
    unexcepted = []
    for name, version, ids in vulns:
        if (
            name == AUTHORIZED_PACKAGE
            and version == AUTHORIZED_VERSION
            and bool(ids & AUTHORIZED_IDS)
        ):
            exceptions.append((name, version, sorted(ids & AUTHORIZED_IDS)))
        else:
            unexcepted.append((name, version, sorted(ids)))

    if unexcepted:
        detail = "; ".join(f"{n}=={v} {i}" for n, v, i in unexcepted)
        return False, f"FAIL: unexcepted vulnerability {detail}"

    # 7. Authorized finding only: enforce exact context + immutable expiry.
    if not context_authorized(context):
        return False, "FAIL: authorized finding outside the approved PR #196 CI context"
    if now >= EXPIRY:
        return False, "FAIL: temporary exception has expired"

    detail = "; ".join(f"{n}=={v} {i}" for n, v, i in exceptions)
    return (
        True,
        f"PASS WITH TEMPORARY EXCEPTION: {detail} "
        f"(accepted temporary risk, not fixed; expires {EXPIRY.isoformat()})",
    )


def derive_context():
    """Derive the CI context from GitHub Actions env only (no overrides)."""
    ctx = {
        "event_name": os.environ.get("GITHUB_EVENT_NAME", ""),
        "repository": os.environ.get("GITHUB_REPOSITORY", ""),
    }
    event_path = os.environ.get("GITHUB_EVENT_PATH", "")
    if not event_path:
        return ctx
    try:
        with open(event_path, encoding="utf-8") as f:
            event = json.load(f)
    except Exception:
        return ctx
    pr = event.get("pull_request", {}) or {}
    head = pr.get("head", {}) or {}
    base = pr.get("base", {}) or {}
    ctx["pr_number"] = str(pr.get("number") or "")
    ctx["head_ref"] = head.get("ref", "")
    ctx["head_repo"] = (head.get("repo", {}) or {}).get("full_name", "")
    ctx["base_ref"] = base.get("ref", "")
    ctx["base_repo"] = (base.get("repo", {}) or {}).get("full_name", "")
    return ctx


def main(argv):
    if len(argv) < 3:
        print("usage: pillow_exception.py <pip-audit.json> <pip-audit-exit-code>", file=sys.stderr)
        return 1

    path = argv[1]
    try:
        audit_rc = int(argv[2])
    except ValueError:
        print("FAIL: invalid audit exit code", file=sys.stderr)
        return 1

    if not os.path.exists(path):
        print("FAIL: missing audit evidence", file=sys.stderr)
        return 1
    try:
        with open(path, encoding="utf-8") as f:
            report = json.load(f)
    except Exception as exc:
        print(f"FAIL: malformed audit report: {exc}", file=sys.stderr)
        return 1

    ok, message = evaluate(report, audit_rc, derive_context(), datetime.now(timezone.utc))
    print(message)
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
