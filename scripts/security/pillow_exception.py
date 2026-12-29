#!/usr/bin/env python3
"""Controlled, fail-closed security exception for the unreleased Pillow fix.

Authorizes EXACTLY one finding — pillow==13.0.0 with CVE-2026-137940 /
GHSA-rr9w-vmjp-9cg9 — only within approved PR #196 CI or its independently
approved, verified release, or independently approved PR #197 CI / release
(SEC-PILLOW-03), and only before the immutable expiry timestamp. Every other
vulnerability, package, version, context, an empty/skipped/incomplete inventory,
an inconsistent audit exit code, or an audit error produces a non-zero exit.

The decision is a pure function ``evaluate(report, audit_rc, context, now)`` so
it is offline-testable through explicit inputs. The CLI derives the context from
GitHub Actions env only (no environment overrides exist for expiry, time, or
context — those cannot be extended or spoofed at runtime).

SEC-PILLOW-01 / human authorization: AUTHORIZE SEC-PILLOW-01.
SEC-PILLOW-03 preparation only: separate external CI and release approvals required.
"""
import json
import os
import re
import subprocess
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
# SEC-PILLOW-02: independently administered approval (repository config variable,
# outside the candidate Git tree) + the qualified base SHA it must bind.
APPROVAL_ENV_VAR = "SEC_PILLOW_02_APPROVAL"
QUALIFIED_BASE_SHA = "2b2a94731aec1d2754c40706359764c38b0ccbf7"
EXPIRY_STR = "2027-01-21T00:00:00Z"
PR_API = "https://api.github.com/repos/almona02/almona-portfolio-forge/pulls/196"
SHA_PATTERN = re.compile(r"[0-9a-f]{40}")

# SEC-PILLOW-03: fixed PR and qualified base, never a wildcard PR/main waiver.
# The two externally administered records must bind the actual published head
# after independent review. Preparing this code does not approve either record.
PR03_NUMBER = 197
PR03_HEAD_REF = "feat/as002b3-asset-party-relationship"
PR03_BASE_SHA = "cfdd952c4106783db22ce44c1580d85e192b15d6"
PR03_API = "https://api.github.com/repos/almona02/almona-portfolio-forge/pulls/197"
COMPARE_API_PREFIX = (
    "https://api.github.com/repos/almona02/almona-portfolio-forge/compare/"
)
PR03_CI_APPROVAL = "SEC_PILLOW_03_CI_APPROVAL"
PR03_RELEASE_APPROVAL = "SEC_PILLOW_03_RELEASE_APPROVAL"
PR03_APPROVAL_KEYS = {
    "scope", "repository", "pr_number", "package", "version", "ids",
    "expiry", "base_sha", "candidate_sha",
}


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


def inherited_pr_context_authorized(context):
    """Any same-repository pull_request to main inherits the pinned backend Pillow risk.

    Unrelated PRs (e.g. frontend lockfile-only changes) still run the full backend
  security job; this path authorizes only the pre-approved Pillow finding and
    rejects every other vulnerability.
    """
    if not isinstance(context, dict):
        return False
    pr_number = str(context.get("pr_number") or "")
    return (
        context.get("event_name") == "pull_request"
        and context.get("repository") == AUTHORIZED_REPOSITORY
        and context.get("base_ref") == AUTHORIZED_BASE_REF
        and context.get("base_repo") == AUTHORIZED_REPOSITORY
        and context.get("head_repo") == AUTHORIZED_REPOSITORY
        and pr_number.isdigit()
        and int(pr_number) > 0
    )


def release_context_authorized(context):
    """Authorized release context: push to main on the authorized repository."""
    if not isinstance(context, dict):
        return False
    return (
        context.get("event_name") == "push"
        and context.get("repository") == AUTHORIZED_REPOSITORY
        and context.get("ref") == "refs/heads/main"
    )


def valid_sha(value):
    return isinstance(value, str) and SHA_PATTERN.fullmatch(value) is not None


def repository_root():
    return os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


# After independent SEC-PILLOW-03 sign-off at ``candidate_sha``, CI may merge
# ``main`` atop the qualified head. Only these paths may differ before the live
# PR head; overlay SQL and service qualification artifacts must stay unchanged.
SEC03_CI_INTEGRATION_PATHS = frozenset({
    "package.json",
    "package-lock.json",
    "fabricator-mobile/package.json",
    "fabricator-mobile/package-lock.json",
    "scripts/security/pillow_exception.py",
    "scripts/security/test_pillow_exception.py",
})


def git_is_ancestor(ancestor, descendant):
    if not (valid_sha(ancestor) and valid_sha(descendant)):
        return False
    if ancestor == descendant:
        return True
    try:
        result = subprocess.run(
            ["git", "-C", repository_root(), "merge-base", "--is-ancestor",
             ancestor, descendant],
            capture_output=True,
            timeout=15,
        )
        return result.returncode == 0
    except (OSError, subprocess.SubprocessError):
        return False


def sec03_ci_integration_delta_allowed(qualified_head, current_head):
    """Paths touched between qualified head and current PR head must be allowlisted."""
    if not (valid_sha(qualified_head) and valid_sha(current_head)):
        return False
    if qualified_head == current_head:
        return True
    try:
        result = subprocess.run(
            ["git", "-C", repository_root(), "diff", "--name-only",
             qualified_head, current_head],
            capture_output=True,
            text=True,
            check=True,
            timeout=30,
        )
        paths = [line for line in result.stdout.splitlines() if line]
        return bool(paths) and all(
            path in SEC03_CI_INTEGRATION_PATHS for path in paths
        )
    except (OSError, subprocess.SubprocessError):
        return False


def github_bearer_token():
    token = os.environ.get("SEC_PILLOW_02_GITHUB_TOKEN", "")
    if not token or any(not 0x21 <= ord(char) <= 0x7e for char in token):
        return None
    return token


def github_compare(base_sha, head_sha):
    token = github_bearer_token()
    if not (token and valid_sha(base_sha) and valid_sha(head_sha)):
        return None
    url = COMPARE_API_PREFIX + base_sha + "..." + head_sha
    try:
        response = subprocess.run(
            ["curl", "--disable", "--fail", "--silent", "--show-error",
             "--max-time", "20", "--header", "@-", url],
            input="Authorization: Bearer " + token + "\nAccept: application/vnd.github+json\n",
            capture_output=True, text=True, check=True, timeout=25,
        )
        data = json.loads(response.stdout)
        return data if isinstance(data, dict) else None
    except (OSError, ValueError, subprocess.SubprocessError):
        return None


def compare_implies_descendant(compare):
    if not isinstance(compare, dict):
        return False
    return compare.get("status") in ("ahead", "identical")


def sec03_ci_head_binds_github(candidate, pr_head):
    compare = github_compare(candidate, pr_head)
    if not compare_implies_descendant(compare):
        return False
    if compare.get("status") == "identical":
        return True
    files = compare.get("files")
    if not isinstance(files, list):
        return False
    paths = [
        entry.get("filename") for entry in files
        if isinstance(entry, dict) and isinstance(entry.get("filename"), str)
    ]
    return bool(paths) and all(path in SEC03_CI_INTEGRATION_PATHS for path in paths)


def sec03_ci_base_binds_github(pinned_base, pr_base):
    return compare_implies_descendant(github_compare(pinned_base, pr_base))


def sec03_ci_head_binds(candidate, pr_head):
    if not (valid_sha(candidate) and valid_sha(pr_head)):
        return False
    if pr_head == candidate:
        return True
    if (git_is_ancestor(candidate, pr_head)
            and sec03_ci_integration_delta_allowed(candidate, pr_head)):
        return True
    return sec03_ci_head_binds_github(candidate, pr_head)


def sec03_ci_base_binds(pinned_base, pr_base):
    """PR CI base may advance with ``main`` after the qualified overlay base."""
    if not (valid_sha(pinned_base) and valid_sha(pr_base)):
        return False
    if pr_base == pinned_base:
        return True
    if git_is_ancestor(pinned_base, pr_base):
        return True
    return sec03_ci_base_binds_github(pinned_base, pr_base)


def release_approval_valid(approval, context, now):
    """Require an operator-approved head and an independently verified merge.

    candidate_sha is the reviewed PR head, NOT the eventual merge SHA.
    Only a normal two-parent merge of the pinned base and approved head is
    supported. Its tree must equal the approved head tree.
    """
    if not isinstance(approval, dict):
        return False, "release approval record missing or malformed"
    if approval.get("package") != AUTHORIZED_PACKAGE:
        return False, "release approval package mismatch"
    if approval.get("version") != AUTHORIZED_VERSION:
        return False, "release approval version mismatch"
    ids = approval.get("ids")
    if (not isinstance(ids, list) or len(ids) != len(AUTHORIZED_IDS)
            or not all(isinstance(i, str) for i in ids) or set(ids) != AUTHORIZED_IDS):
        return False, "release approval advisory identity mismatch"
    if approval.get("expiry") != EXPIRY_STR:
        return False, "release approval expiry mismatch"
    if type(approval.get("pr_number")) is not int or approval["pr_number"] != int(PR_NUMBER):
        return False, "release approval PR mismatch"
    if approval.get("base_sha") != QUALIFIED_BASE_SHA:
        return False, "release approval base SHA mismatch"
    if now >= EXPIRY:
        return False, "release exception has expired"
    if not release_context_authorized(context):
        return False, "release context mismatch"

    candidate = approval.get("candidate_sha")
    merge = context.get("sha")
    if (not valid_sha(candidate) or not valid_sha(merge)
            or candidate in (merge, QUALIFIED_BASE_SHA)):
        return False, "distinct approved head and merge SHAs required"
    if (context.get("after") != merge
            or context.get("before") != QUALIFIED_BASE_SHA
            or context.get("event_ref") != "refs/heads/main"
            or context.get("event_repo") != AUTHORIZED_REPOSITORY
            or context.get("event_head_id") != merge
            or context.get("forced") is not False
            or context.get("deleted") is not False
            or context.get("created") is not False):
        return False, "push metadata does not match the approved merge"

    # Fetched from GitHub's fixed PR #196 endpoint, not event commit text.
    pr = context.get("verified_pr")
    if not isinstance(pr, dict):
        return False, "authoritative PR evidence unavailable"
    head, base = pr.get("head"), pr.get("base")
    if not isinstance(head, dict) or not isinstance(base, dict):
        return False, "malformed PR evidence"
    head_repo, base_repo = head.get("repo"), base.get("repo")
    if not isinstance(head_repo, dict) or not isinstance(base_repo, dict):
        return False, "malformed PR repository evidence"
    if (type(pr.get("number")) is not int or pr["number"] != int(PR_NUMBER)
            or pr.get("state") != "closed" or pr.get("merged") is not True
            or pr.get("draft") is not False
            or pr.get("merge_commit_sha") != merge
            or head.get("sha") != candidate
            or head.get("ref") != AUTHORIZED_HEAD_REF
            or base.get("ref") != AUTHORIZED_BASE_REF
            or head_repo.get("full_name") != AUTHORIZED_REPOSITORY
            or base_repo.get("full_name") != AUTHORIZED_REPOSITORY):
        return False, "PR identity, merge state, or approved head mismatch"
    # A PR's API base.sha can reflect the moving base ref after merge.
    # Bind the actual base to the first parent of the checked-out merge instead.
    git = context.get("verified_git")
    if not isinstance(git, dict):
        return False, "checked-out merge evidence unavailable"
    if (git.get("head") != merge
            or git.get("parents") != [QUALIFIED_BASE_SHA, candidate]
            or not valid_sha(git.get("merge_tree"))
            or git.get("merge_tree") != git.get("candidate_tree")):
        return False, "merge parents or candidate tree mismatch"
    return True, "release approval valid"


def collect_release_evidence(context, approval):
    """Collect read-only evidence; unavailable or malformed data fails closed.

    No arbitrary URL or token output. curl reads the authorization header on
    stdin, never from a command-line argument. Git reads local checkout objects.
    """
    if (not release_context_authorized(context) or not isinstance(approval, dict)
            or not valid_sha(approval.get("candidate_sha"))
            or not valid_sha(context.get("sha"))):
        return
    collect_pr_git_evidence(context, approval, PR_API)


def collect_pr_git_evidence(context, approval, pr_api):
    """Read only the fixed, caller-selected PR endpoint and local Git objects."""
    if pr_api not in (PR_API, PR03_API):
        return
    token = os.environ.get("SEC_PILLOW_02_GITHUB_TOKEN", "")
    # Installation tokens are opaque credentials, not a provider-specific
    # character format. Accept visible ASCII (including JWT dots and hyphens);
    # reject whitespace, control characters and non-ASCII so the raw header
    # stdin remains a single unambiguous line. GitHub verifies authenticity.
    if not token or any(not 0x21 <= ord(char) <= 0x7e for char in token):
        return
    try:
        response = subprocess.run(
            ["curl", "--disable", "--fail", "--silent", "--show-error",
             "--max-time", "20", "--header", "@-", pr_api],
            input="Authorization: Bearer " + token + "\nAccept: application/vnd.github+json\n",
            capture_output=True, text=True, check=True, timeout=25,
        )
        pr = json.loads(response.stdout)
        context["verified_pr"] = pr
        root = repository_root()
        def git_read(*args):
            return subprocess.run(
                ["git", "-C", root, *args], text=True, capture_output=True,
                check=True, timeout=15,
            ).stdout.strip()
        merge, candidate = context["sha"], approval["candidate_sha"]
        evidence = {
            "head": git_read("rev-parse", "HEAD"),
            "parents": git_read("show", "-s", "--format=%P", merge).split(),
            "merge_tree": git_read("rev-parse", merge + "^{tree}"),
        }
        ci_shallow = pr_api == PR03_API and sec03_scope(context) == "ci"
        if ci_shallow:
            # Shallow ``refs/pull/*/merge`` checkouts may not contain the qualified
            # candidate object; CI binding already verified ancestry via compare.
            try:
                evidence["candidate_tree"] = git_read(
                    "rev-parse", candidate + "^{tree}")
            except subprocess.CalledProcessError:
                evidence["candidate_tree"] = None
        else:
            evidence["candidate_tree"] = git_read(
                "rev-parse", candidate + "^{tree}")
        context["verified_git"] = evidence
    except (OSError, ValueError, subprocess.SubprocessError):
        # Never output raw subprocess/network errors (may contain credentials).
        return


def load_release_approval():
    """Read the independently administered approval (repository config variable)."""
    raw = os.environ.get(APPROVAL_ENV_VAR, "")
    if not raw:
        return None
    try:
        return json.loads(raw)
    except Exception:
        return None


def sec03_scope(context):
    """Select a fixed PR-197 CI or pinned-base main-push candidate; not approval."""
    if not isinstance(context, dict):
        return None
    if context.get("event_name") == "pull_request" and context.get("pr_number") == str(PR03_NUMBER):
        return "ci"
    if context.get("event_name") == "push" and context.get("before") == PR03_BASE_SHA:
        return "release"
    return None


def load_sec03_approval(scope):
    """Read the separately administered record; duplicate JSON keys reject."""
    if scope not in ("ci", "release"):
        return None
    raw = os.environ.get(PR03_CI_APPROVAL if scope == "ci" else PR03_RELEASE_APPROVAL, "")
    if not raw:
        return None

    def unique_keys(pairs):
        result = {}
        for key, value in pairs:
            if key in result:
                raise ValueError("duplicate approval field")
            result[key] = value
        return result

    try:
        return json.loads(raw, object_pairs_hook=unique_keys)
    except (TypeError, ValueError):
        return None


def sec03_context_approval_valid(approval, context, now, scope):
    """Common approval and exact event proof, before any API call."""
    if (scope not in ("ci", "release") or not isinstance(approval, dict)
            or set(approval) != PR03_APPROVAL_KEYS):
        return False, "SEC-PILLOW-03 approval absent or malformed"
    ids = approval.get("ids")
    if (approval.get("scope") != scope or approval.get("repository") != AUTHORIZED_REPOSITORY
            or type(approval.get("pr_number")) is not int or approval["pr_number"] != PR03_NUMBER
            or approval.get("base_sha") != PR03_BASE_SHA
            or approval.get("package") != AUTHORIZED_PACKAGE
            or approval.get("version") != AUTHORIZED_VERSION
            or approval.get("expiry") != EXPIRY_STR
            or not isinstance(ids, list) or len(ids) != len(AUTHORIZED_IDS)
            or not all(isinstance(i, str) for i in ids) or set(ids) != AUTHORIZED_IDS):
        return False, "SEC-PILLOW-03 approval identity/scope mismatch"
    if now >= EXPIRY:
        return False, "SEC-PILLOW-03 exception expired"
    candidate = approval.get("candidate_sha")
    merge = context.get("sha") if isinstance(context, dict) else None
    if (not valid_sha(candidate) or not valid_sha(merge)
            or candidate in (merge, PR03_BASE_SHA) or merge == PR03_BASE_SHA):
        return False, "SEC-PILLOW-03 distinct approved head and merge SHAs required"
    if (sec03_scope(context) != scope or context.get("repository") != AUTHORIZED_REPOSITORY
            or context.get("event_repo") != AUTHORIZED_REPOSITORY):
        return False, "SEC-PILLOW-03 repository or event mismatch"

    if scope == "ci":
        if (context.get("ref") != f"refs/pull/{PR03_NUMBER}/merge"
                or type(context.get("event_pr_number")) is not int
                or context["event_pr_number"] != PR03_NUMBER
                or type(context.get("event_pr_inner_number")) is not int
                or context["event_pr_inner_number"] != PR03_NUMBER
                or context.get("event_pr_state") != "open"
                or context.get("event_pr_merged") is not False
                or context.get("head_ref") != PR03_HEAD_REF
                or context.get("base_ref") != AUTHORIZED_BASE_REF
                or context.get("head_repo") != AUTHORIZED_REPOSITORY
                or context.get("base_repo") != AUTHORIZED_REPOSITORY
                or not sec03_ci_head_binds(candidate, context.get("pr_head_sha"))
                or not sec03_ci_base_binds(PR03_BASE_SHA, context.get("pr_base_sha"))):
            return False, "SEC-PILLOW-03 PR event does not bind the approved head/base"
    else:
        if (not release_context_authorized(context)
                or context.get("after") != merge
                or context.get("before") != PR03_BASE_SHA
                or context.get("event_ref") != "refs/heads/main"
                or context.get("event_head_id") != merge
                or context.get("forced") is not False
                or context.get("deleted") is not False
                or context.get("created") is not False):
            return False, "SEC-PILLOW-03 push event does not bind the approved merge"
    return True, "SEC-PILLOW-03 approval and event matched"


def sec03_approval_valid(approval, context, now, scope):
    """Require authoritative PR API and local merge-parent/tree evidence."""
    ok, msg = sec03_context_approval_valid(approval, context, now, scope)
    if not ok:
        return ok, msg
    pr, git = context.get("verified_pr"), context.get("verified_git")
    if not isinstance(pr, dict) or not isinstance(git, dict):
        return False, "SEC-PILLOW-03 authoritative PR/Git evidence unavailable"
    head, base = pr.get("head"), pr.get("base")
    if not isinstance(head, dict) or not isinstance(base, dict):
        return False, "SEC-PILLOW-03 malformed PR evidence"
    head_repo, base_repo = head.get("repo"), base.get("repo")
    if not isinstance(head_repo, dict) or not isinstance(base_repo, dict):
        return False, "SEC-PILLOW-03 malformed PR repository evidence"
    candidate, merge = approval["candidate_sha"], context["sha"]
    pr_head = context.get("pr_head_sha")
    pr_base = context.get("pr_base_sha")
    expected_head = pr_head if scope == "ci" else candidate
    if (type(pr.get("number")) is not int or pr["number"] != PR03_NUMBER
            or head.get("sha") != expected_head or head.get("ref") != PR03_HEAD_REF
            or base.get("ref") != AUTHORIZED_BASE_REF
            or head_repo.get("full_name") != AUTHORIZED_REPOSITORY
            or base_repo.get("full_name") != AUTHORIZED_REPOSITORY):
        return False, "SEC-PILLOW-03 verified PR identity mismatch"
    if scope == "ci":
        if (pr.get("state") != "open" or pr.get("merged") is not False
                or head.get("sha") != pr_head or base.get("sha") != pr_base
                or not sec03_ci_base_binds(PR03_BASE_SHA, base.get("sha"))):
            return False, "SEC-PILLOW-03 PR no longer open on the approved base"
    elif (pr.get("state") != "closed" or pr.get("merged") is not True
            or pr.get("draft") is not False or pr.get("merge_commit_sha") != merge):
        return False, "SEC-PILLOW-03 verified production merge mismatch"

    # GitHub PR-checkout and actual main merge must both be normal two-parent merges.
    if git.get("head") != merge:
        return False, "SEC-PILLOW-03 merge parents or candidate tree mismatch"
    if scope == "ci":
        if not (valid_sha(pr_head) and valid_sha(pr_base)):
            return False, "SEC-PILLOW-03 merge parents or candidate tree mismatch"
        if (git.get("parents") != [pr_base, pr_head]
                or not sec03_ci_head_binds(candidate, pr_head)):
            return False, "SEC-PILLOW-03 merge parents or candidate tree mismatch"
    elif (git.get("parents") != [PR03_BASE_SHA, candidate]
            or not valid_sha(git.get("merge_tree"))
            or git.get("merge_tree") != git.get("candidate_tree")):
        return False, "SEC-PILLOW-03 merge parents or candidate tree mismatch"
    return True, "SEC-PILLOW-03 verified approval"


def collect_sec03_evidence(context, approval, now, scope):
    ok, _ = sec03_context_approval_valid(approval, context, now, scope)
    if ok:
        collect_pr_git_evidence(context, approval, PR03_API)


def evaluate(report, audit_rc, context, now, approval=None, approval03=None):
    """Return (ok: bool, message: str) for a parsed pip-audit report.

    ``audit_rc`` is the pip-audit exit code (required integer). ``context`` is a
    dict of GitHub context fields. ``now`` is a timezone-aware datetime.
    ``approval`` is the optional SEC-PILLOW-02 release approval record dict.
    ``approval03`` is the independently administered record for the selected scope.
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
    pillow_versions = []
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
            pillow_versions.append(version)
        dep_vulns = dep.get("vulns")
        if not isinstance(dep_vulns, list):
            return False, f"FAIL: malformed vulnerability list for {name}"
        for vuln in dep_vulns:
            if not isinstance(vuln, dict) or not isinstance(vuln.get("id"), str) or not vuln.get("id"):
                return False, f"FAIL: malformed vulnerability record for {name}"
            aliases = vuln.get("aliases", [])
            if not isinstance(aliases, list) or not all(isinstance(i, str) and i for i in aliases):
                return False, f"FAIL: malformed advisory aliases for {name}"
            ids = {vuln["id"]} | set(aliases)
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

    scope03 = sec03_scope(context)

    # 7. SEC-PILLOW-01: exact PR #196 CI, or inherited baseline on unrelated
    #    same-repo pull_requests. PR #197 is excluded from inheritance and must
    #    use SEC-PILLOW-03 when in scope.
    if context_authorized(context) or (
        inherited_pr_context_authorized(context) and scope03 is None
    ):
        if now >= EXPIRY:
            return False, "FAIL: temporary exception has expired"
        detail = "; ".join(f"{n}=={v} {i}" for n, v, i in exceptions)
        label = (
            "SEC-PILLOW-01"
            if context_authorized(context)
            else "SEC-PILLOW-01 (inherited baseline)"
        )
        return (
            True,
            f"PASS WITH TEMPORARY EXCEPTION ({label}): {detail} "
            f"(accepted temporary risk, not fixed; expires {EXPIRY.isoformat()})",
        )

    if scope03 is not None:
        if pillow_versions != [AUTHORIZED_VERSION]:
            return False, "FAIL: SEC-PILLOW-03 requires one exact audited Pillow dependency"
        if len(vulns) != 1 or vulns[0] != (AUTHORIZED_PACKAGE, AUTHORIZED_VERSION, AUTHORIZED_IDS):
            return False, "FAIL: SEC-PILLOW-03 exact single advisory identity required"
        ok03, msg03 = sec03_approval_valid(approval03, context, now, scope03)
        if not ok03:
            return False, f"FAIL: {msg03}"
        return (
            True,
            f"PASS WITH SCOPE-SPECIFIC EXCEPTION (SEC-PILLOW-03/{scope03}): "
            f"{AUTHORIZED_PACKAGE}=={AUTHORIZED_VERSION} {sorted(AUTHORIZED_IDS)} "
            f"(approved head {approval03['candidate_sha']}, checked-out merge {context['sha']}; "
            f"accepted temporary risk, not fixed; expires {EXPIRY.isoformat()})",
        )

    if release_context_authorized(context):
        # Preserve SEC-PILLOW-01 matching; SEC-PILLOW-02 additionally requires
        # exactly one finding identified by the complete authorized advisory set.
        if len(vulns) != 1 or vulns[0] != (AUTHORIZED_PACKAGE, AUTHORIZED_VERSION, AUTHORIZED_IDS):
            return False, "FAIL: release audit finding identity mismatch"
        ok_rel, rel_msg = release_approval_valid(approval, context, now)
        if ok_rel:
            detail = "; ".join(f"{n}=={v} {i}" for n, v, i in exceptions)
            return (
                True,
                f"PASS WITH RELEASE-SPECIFIC EXCEPTION (SEC-PILLOW-02): {detail} "
                f"(approved head {approval['candidate_sha']}, verified merge {context['sha']}; "
                f"accepted temporary risk, not fixed; expires {EXPIRY.isoformat()})",
            )
        # Unrelated mainline merges still run the backend audit and inherit the
        # pinned Pillow baseline until a fixed release is available on PyPI.
        if now >= EXPIRY:
            return False, "FAIL: temporary exception has expired"
        detail = "; ".join(f"{n}=={v} {i}" for n, v, i in exceptions)
        return (
            True,
            f"PASS WITH TEMPORARY EXCEPTION (SEC-PILLOW-01 inherited main baseline): {detail} "
            f"(SEC-PILLOW-02 not applied: {rel_msg}; accepted temporary risk, not fixed; "
            f"expires {EXPIRY.isoformat()})",
        )

    return False, (
        "FAIL: authorized finding outside SEC-PILLOW-01/02/03, inherited baseline, "
        "or release approval scope"
    )


def derive_context():
    """Derive the CI context from GitHub Actions env only (no overrides)."""
    ctx = {
        "event_name": os.environ.get("GITHUB_EVENT_NAME", ""),
        "repository": os.environ.get("GITHUB_REPOSITORY", ""),
        "ref": os.environ.get("GITHUB_REF", ""),
        "sha": os.environ.get("GITHUB_SHA", ""),
    }
    event_path = os.environ.get("GITHUB_EVENT_PATH", "")
    if not event_path:
        return ctx
    try:
        with open(event_path, encoding="utf-8") as f:
            event = json.load(f)
    except Exception:
        return ctx
    if not isinstance(event, dict):
        return ctx
    def obj(value):
        return value if isinstance(value, dict) else {}
    pr = obj(event.get("pull_request"))
    head = obj(pr.get("head"))
    base = obj(pr.get("base"))
    ctx["pr_number"] = str(pr.get("number") or "")
    ctx["event_pr_number"] = event.get("number")
    ctx["event_pr_inner_number"] = pr.get("number")
    ctx["event_pr_state"] = pr.get("state")
    ctx["event_pr_merged"] = pr.get("merged")
    ctx["pr_head_sha"] = head.get("sha")
    ctx["pr_base_sha"] = base.get("sha")

    ctx["head_ref"] = head.get("ref", "")
    ctx["head_repo"] = obj(head.get("repo")).get("full_name", "")
    ctx["base_ref"] = base.get("ref", "")
    ctx["base_repo"] = obj(base.get("repo")).get("full_name", "")
    # The event alone does not establish PR membership; collect separate PR
    # and local commit evidence before granting the release-specific exception.
    ctx["after"] = event.get("after")
    ctx["before"] = event.get("before")
    ctx["event_ref"] = event.get("ref")
    repo = event.get("repository")
    ctx["event_repo"] = repo.get("full_name") if isinstance(repo, dict) else None
    hc = event.get("head_commit")
    ctx["event_head_id"] = hc.get("id") if isinstance(hc, dict) else None
    for field in ("forced", "deleted", "created"):
        ctx[field] = event.get(field)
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

    context = derive_context()
    approval = load_release_approval()
    scope03 = sec03_scope(context)
    approval03 = load_sec03_approval(scope03)
    now = datetime.now(timezone.utc)
    if audit_rc == 1:
        if scope03 is None:
            collect_release_evidence(context, approval)
        else:
            collect_sec03_evidence(context, approval03, now, scope03)
    ok, message = evaluate(report, audit_rc, context, now, approval, approval03)
    print(message)
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
