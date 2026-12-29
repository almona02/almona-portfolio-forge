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
check(
    "authorized finding from fork PR",
    False,
    report(PILLOW_VULN),
    1,
    context=dict(AUTH_CTX, head_repo="attacker/fork"),
)
INHERITED_CTX = {
    "event_name": "pull_request",
    "repository": "almona02/almona-portfolio-forge",
    "pr_number": "198",
    "head_ref": "chore/dependabot-security-bumps",
    "head_repo": "almona02/almona-portfolio-forge",
    "base_ref": "main",
    "base_repo": "almona02/almona-portfolio-forge",
}
check("authorized finding on unrelated same-repo PR", True, report(PILLOW_VULN), 1, context=INHERITED_CTX)
check(
    "inherited PR context rejects fork head",
    False,
    report(PILLOW_VULN),
    1,
    context=dict(INHERITED_CTX, head_repo="other/fork"),
)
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
    env = {k: v for k, v in os.environ.items() if not k.startswith(("GITHUB_", "SEC_PILLOW_02_"))}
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

# --- SEC-PILLOW-02: independent head / merge / tree evidence ---
import copy
import pathlib
import shlex
import shutil
import yaml

HEAD = "a" * 40
MERGE = "b" * 40
TREE = "c" * 40
REPO = pe.AUTHORIZED_REPOSITORY
BASE = pe.QUALIFIED_BASE_SHA
PR = {
    "number": 196, "state": "closed", "merged": True, "draft": False,
    "merge_commit_sha": MERGE,
    "head": {"sha": HEAD, "ref": pe.AUTHORIZED_HEAD_REF, "repo": {"full_name": REPO}},
    "base": {"ref": "main", "repo": {"full_name": REPO}},
}
GIT = {"head": MERGE, "parents": [BASE, HEAD], "merge_tree": TREE, "candidate_tree": TREE}
EVENT = {"after": MERGE, "before": BASE, "ref": "refs/heads/main",
         "repository": {"full_name": REPO}, "head_commit": {"id": MERGE, "message": "not trusted"},
         "forced": False, "deleted": False, "created": False}
CTX = {"event_name": "push", "repository": REPO, "ref": "refs/heads/main",
       "sha": MERGE, "after": MERGE, "before": BASE, "event_ref": "refs/heads/main",
       "event_repo": REPO, "event_head_id": MERGE, "forced": False, "deleted": False, "created": False,
       "verified_pr": PR, "verified_git": GIT}
APPROVAL = {"package": "pillow", "version": "13.0.0", "ids": sorted(pe.AUTHORIZED_IDS),
            "expiry": pe.EXPIRY_STR, "pr_number": 196, "base_sha": BASE, "candidate_sha": HEAD}

def release_check(name, expected, approval=APPROVAL, ctx=CTX, now=NOW_OK, rep=None):
    global pass_count, fail_count
    ok, msg = pe.evaluate(rep if rep is not None else report(PILLOW_VULN), 1, ctx, now, approval)
    if ok == expected:
        pass_count += 1
        print(f"PASS {name} (ok={ok})")
    else:
        fail_count += 1
        print(f"FAIL {name} (got {ok}, expected {expected}): {msg}")

release_check("distinct verified head + merge", True)
release_check("missing approval inherits main baseline", True, approval=None)
release_check("malformed approval inherits main baseline", True, approval="not a dict")
OTHER_MERGE = "5" * 40
OTHER_BEFORE = "6" * 40
CTX_UNRELATED = dict(
    CTX,
    sha=OTHER_MERGE,
    after=OTHER_MERGE,
    before=OTHER_BEFORE,
    event_head_id=OTHER_MERGE,
    verified_pr=None,
    verified_git=None,
)
release_check("unrelated main merge inherits baseline", True, approval=APPROVAL, ctx=CTX_UNRELATED)
for field in APPROVAL:
    release_check("stale SEC-PILLOW-02 inherits main baseline " + field, True,
                  approval={k:v for k,v in APPROVAL.items() if k != field})
for field, value in [
    ("package", "other"), ("version", "12.1.1"), ("ids", ["CVE-2026-137940"]),
    ("ids", sorted(pe.AUTHORIZED_IDS) + ["CVE-9999-99999"]), ("ids", ["CVE-2026-137940"]*2),
    ("ids", "CVE-2026-137940"), ("ids", [None, {}]), ("expiry", "2099-01-01T00:00:00Z"),
    ("pr_number", 999), ("pr_number", "196"), ("base_sha", "0"*40), ("candidate_sha", MERGE),
    ("candidate_sha", "invalid"), ("candidate_sha", "d"*40),
]:
    release_check("stale SEC-PILLOW-02 inherits main baseline " + field + " " + repr(value), True,
                  approval=dict(APPROVAL, **{field:value}))
release_check("expiry exact", False, now=pe.EXPIRY)
release_check("expired", False, now=NOW_EXPIRED)
for field, value in [
    ("event_name", "workflow_dispatch"), ("repository", "fork/other"),
    ("ref", "refs/heads/other"), ("after", HEAD), ("before", HEAD),
    ("event_ref", "refs/heads/other"), ("event_repo", "fork/other"),
    ("event_head_id", HEAD), ("forced", True), ("created", True), ("deleted", True),
    ("verified_pr", None), ("verified_git", None),
]:
    release_check("context mismatch " + field, False, ctx=dict(CTX, **{field:value}))
for key, value in [("number", 999), ("merged", False), ("state", "open"), ("draft", True),
                   ("merge_commit_sha", HEAD), ("head", dict(PR["head"], sha=MERGE)),
                   ("head", dict(PR["head"], repo={"full_name":"fork/other"})),
                   ("base", dict(PR["base"], ref="other"))]:
    release_check("stale SEC-PILLOW-02 PR evidence inherits baseline " + key, True,
                  ctx=dict(CTX, verified_pr=dict(PR, **{key:value})))
for key, value in [("parents", [BASE, MERGE]), ("parents", [HEAD, BASE]),
                   ("parents", [HEAD]), ("head", HEAD), ("candidate_tree", "d"*40)]:
    release_check("stale SEC-PILLOW-02 git evidence inherits baseline " + key, True,
                  ctx=dict(CTX, verified_git=dict(GIT, **{key:value})))
release_check("additional finding", False, rep=report(PILLOW_VULN, {"name":"requests","version":"1.0","vulns":[{"id":"CVE-9999-99999"}]}))
release_check("duplicate finding", False, rep=report(PILLOW_VULN, PILLOW_VULN))
release_check("incomplete finding identity", False, rep=report(dict(PILLOW_VULN,vulns=[{"id":"CVE-2026-137940"}])))

# --- Actual YAML run block, unchanged shell, isolated offline fixture commands ---
# No network, no real token, no production checkout. The actual Python CLI
# collects evidence via subprocesses; only pip-audit/curl/git are stubbed.
root = pathlib.Path(HERE).parents[1]
workflow = yaml.safe_load((root / ".github/workflows/full-pipeline.yml").read_text(encoding="utf-8"))
step = next(s for s in workflow["jobs"]["backend"]["steps"] if s.get("name","").startswith("Safety Vulnerability Check"))
assert step["env"]["SEC_PILLOW_02_APPROVAL"] == "${{ vars.SEC_PILLOW_02_APPROVAL }}"
assert step["env"]["SEC_PILLOW_02_GITHUB_TOKEN"] == "${{ github.token }}"
assert workflow["jobs"]["backend"]["permissions"] == {"contents":"read", "pull-requests":"read"}
assert workflow["jobs"]["backend"]["steps"][0]["with"]["fetch-depth"] == 2
bash = shutil.which("bash")
assert bash, "bash required to execute extracted workflow block"
assert subprocess.run([bash, "-n", "-c", step["run"]]).returncode == 0
MOCK = """import json, os, pathlib, runpy, subprocess, sys
kind, *args = sys.argv[1:]
fixture = json.loads(os.environ["FIXTURE"])
if kind == "pip-audit":
    assert "--ignore-vuln" in args and args[args.index("--ignore-vuln")+1] == "PYSEC-2026-1325"
    assert "-o" in args
    pathlib.Path(args[args.index("-o")+1]).write_text(json.dumps(fixture["report"]),encoding="utf-8")
    sys.exit(fixture.get("audit_rc",1))
elif kind == "python3":
    # Execute the packaged CLI in this interpreter. Intercept its subprocess
    # boundary here rather than relying on Windows CreateProcess PATH search:
    # no native curl.exe or git.exe can escape the offline fixture.
    def fake_run(argv, **kwargs):
        command, *params = argv
        trace = pathlib.Path(os.environ["FIXTURE_TRACE"])
        with trace.open("a", encoding="utf-8") as f:
            f.write(command + chr(10))
        rc, stdout = 0, ""
        if command == "curl":
            assert params == ["--disable", "--fail", "--silent", "--show-error",
                              "--max-time", "20", "--header", "@-",
                              "https://api.github.com/repos/almona02/almona-portfolio-forge/pulls/196"]
            token = fixture["token"]
            assert isinstance(token, str) and token
            assert kwargs["input"] == "Authorization: Bearer " + token + chr(10) + "Accept: application/vnd.github+json" + chr(10)
            assert token not in argv
            assert kwargs["timeout"] == 25 and kwargs["check"] is True
            if fixture.get("api_fail"):
                rc = 22
            elif fixture.get("api_malformed"):
                stdout = "not json"
            else:
                stdout = json.dumps(fixture["pr"])
        elif command == "git":
            assert params[0] == "-C"
            params = params[2:]
            g = fixture["git"]
            if fixture.get("git_fail"):
                rc = 128
            elif params == ["rev-parse","HEAD"]:
                stdout = g["head"]
            elif params == ["show","-s","--format=%P",fixture["merge"]]:
                stdout = " ".join(g["parents"])
            elif params == ["rev-parse",fixture["merge"]+"^{tree}"]:
                stdout = g["merge_tree"]
            elif params == ["rev-parse",fixture["candidate"]+"^{tree}"]:
                stdout = g["candidate_tree"]
            else:
                raise AssertionError("unexpected git query")
        else:
            raise AssertionError("unexpected subprocess")
        if rc and kwargs.get("check"):
            raise subprocess.CalledProcessError(rc, argv)
        return subprocess.CompletedProcess(argv, rc, stdout, "")
    subprocess.run = fake_run
    assert args and pathlib.Path(args[0]).name == "pillow_exception.py"
    sys.argv = args
    runpy.run_path(args[0], run_name="__main__")
else:
    raise AssertionError("unexpected fixture command")
"""

def workflow_check(name, expected, approval=APPROVAL, event=EVENT, pr=PR, git=GIT,
                   rep=None, event_name="push", token="offline_fixture_token",
                   expected_calls=None, **extras):
    global pass_count, fail_count
    with tempfile.TemporaryDirectory(prefix="pillow_workflow_") as td:
        work=pathlib.Path(td)
        (work/"scripts/security").mkdir(parents=True)
        shutil.copyfile(pathlib.Path(HERE)/"pillow_exception.py", work/"scripts/security/pillow_exception.py")
        (work/"python_backend").mkdir()
        mock_dir=work/"bin"; mock_dir.mkdir()
        mock=work/"mock.py"; mock.write_text(MOCK, encoding="utf-8")
        py=shlex.quote(sys.executable.replace("\\","/"))
        for cmd in ("pip-audit","python3"):
            stub=mock_dir/cmd
            body=f"exec {py} {shlex.quote(str(mock).replace(chr(92),'/'))} {cmd} \"$@\""
            stub.write_text("#!/usr/bin/env bash\n"+body+"\n",encoding="utf-8",newline="\n")
            stub.chmod(0o755)
        ep=work/"event.json"; ep.write_text(json.dumps(event),encoding="utf-8")
        env={k:v for k,v in os.environ.items() if not k.startswith(("GITHUB_","SEC_PILLOW_02_"))}
        env.update({"PATH":str(mock_dir)+os.pathsep+env.get("PATH",""),
                    "GITHUB_EVENT_NAME":event_name, "GITHUB_REPOSITORY":REPO,
                    "GITHUB_REF":"refs/heads/main", "GITHUB_SHA":MERGE,
                    "GITHUB_EVENT_PATH":str(ep),
                    "FIXTURE_TRACE":str(work/"calls.txt"),
                    "FIXTURE":json.dumps({"report":rep if rep is not None else report(PILLOW_VULN),
                        "pr":pr,"git":git,"merge":MERGE,
                        "candidate":approval.get("candidate_sha",HEAD) if isinstance(approval,dict) else HEAD,
                        "token":token,**extras})})
        if approval is not None:
            env["SEC_PILLOW_02_APPROVAL"]=approval if isinstance(approval,str) else json.dumps(approval)
        if token is not None:
            env["SEC_PILLOW_02_GITHUB_TOKEN"]=token
        r=subprocess.run([bash,"-e","-c",step["run"]], cwd=work/step["working-directory"],
                         env=env, capture_output=True, text=True, timeout=40)
        evidence=work/"python_backend/security-exception-report.txt"
        decision=evidence.read_text(encoding="utf-8") if evidence.exists() else ""
        trace=work/"calls.txt"
        calls=trace.read_text(encoding="utf-8").splitlines() if trace.exists() else []
        calls_ok = expected_calls is None or calls == expected_calls
        no_token_leak = not token or not any(token in x for x in (decision,r.stdout,r.stderr))
        if r.returncode==expected and decision and calls_ok and no_token_leak and (
            ("PASS" in decision and expected==0) or ("FAIL" in decision and expected!=0)
        ):
            pass_count+=1
            print(f"PASS workflow {name} (rc={r.returncode})")
        else:
            fail_count+=1
            # Do not print raw subprocess output on failure: even fixture tokens
            # should never be copied to logs.
            print(f"FAIL workflow {name} (rc={r.returncode}, want {expected}, calls={calls}, expected={expected_calls}, no_token_leak={no_token_leak})")

COLLECTED = ["curl"] + ["git"] * 4
workflow_check("valid approved merge",0,expected_calls=COLLECTED)
workflow_check("valid dotted and hyphenated opaque token",0,
               token="ghs_1234_fixture-header.fixture-payload.fixture-signature",
               expected_calls=COLLECTED)
workflow_check("long opaque token",0,token="ghs_fixture."+"x-y_"*300+".signature",
               expected_calls=COLLECTED)
workflow_check("empty API token",1,token="",expected_calls=[])
workflow_check("CR LF token rejected before curl",1,token="fixture\r\ninvalid",expected_calls=[])
workflow_check("space token rejected before curl",1,token="fixture invalid",expected_calls=[])
workflow_check("tab token rejected before curl",1,token="fixture\tinvalid",expected_calls=[])
workflow_check("non ASCII token rejected before curl",1,token="fixture-é",expected_calls=[])
workflow_check("no approval inherits main baseline",0,approval=None,expected_calls=[])
workflow_check("malformed approval inherits main baseline",0,approval="not-json",expected_calls=[])
workflow_check("wrong head inherits main baseline",0,approval=dict(APPROVAL,candidate_sha="d"*40),expected_calls=COLLECTED)
workflow_check("same head and merge inherits main baseline",0,approval=dict(APPROVAL,candidate_sha=MERGE),expected_calls=COLLECTED)
workflow_check("stale approval partial advisory IDs",0,approval=dict(APPROVAL,ids=["CVE-2026-137940"]),expected_calls=COLLECTED)
workflow_check("stale approval extra advisory IDs",0,approval=dict(APPROVAL,ids=APPROVAL["ids"]+["CVE-9999-99999"]),expected_calls=COLLECTED)
workflow_check("stale approval wrong expiry",0,approval=dict(APPROVAL,expiry="2099-01-01T00:00:00Z"),expected_calls=COLLECTED)
workflow_check("stale push metadata inherits baseline",0,event=dict(EVENT,before=HEAD),expected_calls=COLLECTED)
workflow_check("stale PR evidence inherits baseline",0,pr=dict(PR,merged=False),expected_calls=COLLECTED)
workflow_check("unrelated PR evidence inherits baseline",0,pr=dict(PR,number=999),event=dict(EVENT,head_commit={"id":MERGE,"message":"Merge PR #196"}),expected_calls=COLLECTED)
workflow_check("API unavailable inherits main baseline",0,api_fail=True,expected_calls=["curl"])
workflow_check("API malformed inherits main baseline",0,api_malformed=True,expected_calls=["curl"])
workflow_check("no API token inherits main baseline",0,token=None,expected_calls=[])
workflow_check("git evidence unavailable inherits baseline",0,git_fail=True,expected_calls=["curl","git"])
workflow_check("wrong parent inherits baseline",0,git=dict(GIT,parents=[BASE,"d"*40]),expected_calls=COLLECTED)
workflow_check("different merge tree inherits baseline",0,git=dict(GIT,merge_tree="d"*40),expected_calls=COLLECTED)
workflow_check("manual dispatch",1,event_name="workflow_dispatch",expected_calls=[])
workflow_check("additional audit finding",1,rep=report(PILLOW_VULN,{"name":"requests","version":"1.0","vulns":[{"id":"CVE-9999-99999"}]}))
workflow_check("clean audit no approval",0,approval=None,rep=report(PILLOW),audit_rc=0,expected_calls=[])
workflow_check("audit error",1,audit_rc=2,expected_calls=[])

print(f"PILLOW_EXCEPTION pass={pass_count} fail={fail_count}")
sys.exit(1 if fail_count else 0)
