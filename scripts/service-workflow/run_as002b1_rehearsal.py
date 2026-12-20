#!/usr/bin/env python3
"""AS-002B1-R1 disposable rehearsal (3 shapes).

Self-managed PG17 cluster. For each shape — all-text, production-enum, and
priority-only-enum — applies a curated base + the REAL 20261220010000 migration,
then the battery (authz, idempotency, SLA, numbering, machine link, audit,
grants, staff-on-behalf) plus two-connection concurrency probes (duplicate and
distinct requests). Stops and removes the cluster after.

Does NOT touch staging/production remotes.
"""
from __future__ import annotations

import json
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / "scripts/service-workflow/as002b1_rehearsal_base.sql"
MIGRATION = ROOT / "supabase/migrations/20261220010000_as002b1_create_service_ticket_rpc.sql"
BATTERY = ROOT / "scripts/service-workflow/as002b1_battery.sql"
SHAPE_PRODUCTION = ROOT / "scripts/service-workflow/as002b1_shape_production_enum.sql"
SHAPE_PRIORITY = ROOT / "scripts/service-workflow/as002b1_shape_priority_enum.sql"
PRE_EXTENSIONS = ROOT / "scripts/service-workflow/as002b1_pre_extensions.sql"
OUT = ROOT / ".artifacts/as002b1/rehearsal_results.json"
PGBIN = Path(r"C:\Program Files\PostgreSQL\17\bin")
DATADIR = ROOT / ".artifacts/as002b1/_cluster"
PORT = "55443"

SHAPES = [
    ("all_text", None, None),
    ("production_enum", SHAPE_PRODUCTION, None),
    ("priority_enum", SHAPE_PRIORITY, None),
    ("extensions_schema", None, PRE_EXTENSIONS),
]

UID = "11111111-1111-1111-1111-111111111111"


def psql(db: str, sql: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [str(PGBIN / "psql"), "-h", "127.0.0.1", "-p", PORT, "-U", "postgres",
         "-d", db, "-v", "ON_ERROR_STOP=1", "-c", sql],
        text=True, capture_output=True, check=False,
    )


def psql_file(db: str, path: Path) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [str(PGBIN / "psql"), "-h", "127.0.0.1", "-p", PORT, "-U", "postgres",
         "-d", db, "-v", "ON_ERROR_STOP=1", "-f", str(path)],
        text=True, capture_output=True, check=False,
    )


def psql_stdin(db: str, sql: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [str(PGBIN / "psql"), "-h", "127.0.0.1", "-p", PORT, "-U", "postgres",
         "-d", db, "-v", "ON_ERROR_STOP=1", "-q", "-t", "-A"],
        input=sql, text=True, capture_output=True, check=False,
    )


def psql_scalar(db: str, sql: str) -> str:
    r = subprocess.run(
        [str(PGBIN / "psql"), "-h", "127.0.0.1", "-p", PORT, "-U", "postgres",
         "-d", db, "-v", "ON_ERROR_STOP=1", "-q", "-t", "-A", "-c", sql],
        text=True, capture_output=True, check=False,
    )
    lines = [ln for ln in (r.stdout or "").splitlines() if ln.strip()]
    return lines[-1].strip() if lines else "?"


def run_concurrency(db: str, statements: list[str], where: str, expect: int) -> dict:
    procs = []
    for stmt in statements:
        procs.append(subprocess.Popen(
            [str(PGBIN / "psql"), "-h", "127.0.0.1", "-p", PORT, "-U", "postgres",
             "-d", db, "-v", "ON_ERROR_STOP=1", "-q", "-t", "-A"],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
        ))
    for p, stmt in zip(procs, statements):
        p.stdin.write(stmt)
        p.stdin.close()
    for p in procs:
        p.wait(timeout=60)
    errs = [p.stderr.read() for p in procs]
    n = psql_scalar(db, f"SELECT count(*) FROM public.service_tickets WHERE {where};")
    ok = n == str(expect)
    return {"ok": ok, "ticket_count": n, "expect": expect,
            "probe_rc": [p.returncode for p in procs], "probe_stderr": [e[-500:] for e in errs if e]}


def run_shape(name: str, shape: Path | None, pre_base: Path | None = None) -> dict:
    db = f"as002b1_{name}"
    psql("postgres", "SELECT pg_terminate_backend(pid) FROM pg_stat_activity "
                     f"WHERE datname = '{db}' AND pid <> pg_backend_pid();")
    for stmt in (f"DROP DATABASE IF EXISTS {db};", f"CREATE DATABASE {db};"):
        r = psql("postgres", stmt)
        if r.returncode != 0:
            raise SystemExit(f"db setup failed ({stmt}): {r.stderr}")

    for path in ([pre_base] if pre_base else []) + [BASE] + ([shape] if shape else []) + [MIGRATION]:
        r = psql_file(db, path)
        if r.returncode != 0:
            raise SystemExit(f"apply {path.name} failed:\nSTDOUT:\n{r.stdout}\nSTDERR:\n{r.stderr}")

    r = psql_file(db, BATTERY)
    out = (r.stdout or "") + "\n" + (r.stderr or "")
    print(f"--- {name} battery ---")
    print(out)
    passes = [ln for ln in out.splitlines() if "PASS " in ln]
    battery_ok = r.returncode == 0

    dup = run_concurrency(db, [
        f"SET app.as002b1_uid = '{UID}';\n"
        "SELECT (public.create_service_ticket(p_title => 'Concurrent', p_idempotency_key => 'key-dup')).id;\n",
        f"SET app.as002b1_uid = '{UID}';\n"
        "SELECT (public.create_service_ticket(p_title => 'Concurrent', p_idempotency_key => 'key-dup')).id;\n",
    ], "creation_idempotency_key = 'key-dup'", 1)

    distinct = run_concurrency(db, [
        f"SET app.as002b1_uid = '{UID}';\n"
        "SELECT (public.create_service_ticket(p_title => 'A', p_idempotency_key => 'key-distinct-a')).id;\n",
        f"SET app.as002b1_uid = '{UID}';\n"
        "SELECT (public.create_service_ticket(p_title => 'B', p_idempotency_key => 'key-distinct-b')).id;\n",
    ], "creation_idempotency_key IN ('key-distinct-a','key-distinct-b')", 2)

    numbers = psql_scalar(db, "SELECT count(DISTINCT ticket_number) FROM public.service_tickets "
                              "WHERE creation_idempotency_key IN ('key-distinct-a','key-distinct-b');")
    distinct_n = numbers
    distinct["distinct_numbers"] = distinct_n
    distinct["ok"] = distinct["ok"] and distinct_n == "2"
    print(("PASS" if dup["ok"] else "FAIL"), f"{name} concurrency duplicate count =", dup["ticket_count"])
    print(("PASS" if distinct["ok"] else "FAIL"), f"{name} concurrency distinct count =", distinct["ticket_count"])

    return {"battery_ok": battery_ok, "n_pass": len(passes), "passes": passes,
            "concurrency_duplicate": dup, "concurrency_distinct": distinct}


def main() -> int:
    OUT.parent.mkdir(parents=True, exist_ok=True)
    if DATADIR.exists():
        shutil.rmtree(DATADIR)
    r = subprocess.run([str(PGBIN / "initdb"), "-D", str(DATADIR), "-E", "UTF8", "-U", "postgres", "-A", "trust"],
                       text=True, capture_output=True)
    if r.returncode != 0:
        raise SystemExit(f"initdb failed: {r.stderr}")
    r = subprocess.run(
        [str(PGBIN / "pg_ctl"), "-D", str(DATADIR),
         "-o", f"-p {PORT} -c listen_addresses=127.0.0.1",
         "-l", str(OUT.parent / "as002b1_cluster.log"), "start"],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if r.returncode != 0:
        raise SystemExit("pg start failed (see as002b1_cluster.log)")

    results: dict = {"shapes": {}}
    overall = True
    try:
        for name, shape, pre_base in SHAPES:
            try:
                results["shapes"][name] = run_shape(name, shape, pre_base)
            except SystemExit as e:
                results["shapes"][name] = {"error": str(e)}
            s = results["shapes"][name]
            if not (s.get("battery_ok") and s.get("concurrency_duplicate", {}).get("ok")
                    and s.get("concurrency_distinct", {}).get("ok")):
                overall = False
    finally:
        subprocess.run([str(PGBIN / "pg_ctl"), "-D", str(DATADIR), "stop", "-m", "fast"], capture_output=True)
        shutil.rmtree(DATADIR, ignore_errors=True)

    results["overall"] = "PASS" if overall else "FAIL"
    OUT.write_text(json.dumps(results, indent=2), encoding="utf-8")
    print("OVERALL:", results["overall"])
    print(f"results -> {OUT}")
    return 0 if overall else 1


if __name__ == "__main__":
    sys.exit(main())
