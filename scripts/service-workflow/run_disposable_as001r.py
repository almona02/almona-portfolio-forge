"""AS-001R cutover rehearsal: prod-shaped quotes + full cutover sequence + assertions.

Rehearses the AS-001R cutover candidate on an isolated PostgreSQL 17 cluster:
prod-compat (20261121230000) -> portal_quote_lookup version+grants -> quotes RLS
-> the three AS-001 migrations, then runs the AS-001 and AS-001R assertion batteries
(synthetic identities only). Never touches staging/production.
"""
import shutil
import socket
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SW = ROOT / "scripts/service-workflow"
MIG = ROOT / "supabase/migrations"
DEVNULL = subprocess.DEVNULL

CUTOVER = [
    MIG / "20261121230000_service_prod_compatibility_p1_p6.sql",
    MIG / "20261216100000_as001_service_access_boundary.sql",
    MIG / "20261216101000_as001_private_service_media.sql",
    MIG / "20261216102000_as001_service_rpc_and_warranty_authority.sql",
    MIG / "20261217000000_as001r_quotes_twin_linkage_compat.sql",
    MIG / "20261218000000_as001r_portal_quote_lookup.sql",
    MIG / "20261218010000_as001r_quotes_rls_owner_scoped.sql",
    MIG / "20261219000000_as001r_quote_lookup_projection_and_notes.sql",
    MIG / "20261219010000_as001r_quote_notes_staff_boundary.sql",
]


def run(*a, sql=None, check=True, capture=False):
    kw = {"input": sql, "text": True}
    if capture:
        kw["capture_output"] = True
    else:
        kw["stdout"] = DEVNULL
        kw["stderr"] = DEVNULL
    r = subprocess.run(a, **kw)
    if check and r.returncode != 0:
        print(f"FAILED rc={r.returncode}: {' '.join(a)[:140]}")
        sys.exit(1)
    return r


with socket.socket() as s:
    s.bind(("127.0.0.1", 0))
    port = str(s.getsockname()[1])

with tempfile.TemporaryDirectory(prefix="almona-as001r-") as d:
    base = Path(d)
    cluster = base / "pgdata"
    run("initdb", "-D", str(cluster), "-U", "as001_owner", "-A", "trust", "--no-locale", "-E", "UTF8")
    run("pg_ctl", "-D", str(cluster), "-l", str(base / "pg.log"),
        "-o", f"-p {port} -h 127.0.0.1", "-w", "start")
    try:
        psql = ("psql", "-X", "-q", "-h", "127.0.0.1", "-p", port, "-U", "as001_owner",
                "-d", "postgres", "-v", "ON_ERROR_STOP=1")
        run(*psql, "-f", str(SW / "disposable_as001_base.sql"))
        run(*psql, "-f", str(SW / "disposable_as001r_quotes_base.sql"))
        src = (MIG / "20261113013000_service_workflow_b4_attachment_insert_definer.sql").read_text(encoding="utf-8")
        for name in ("can_insert_ticket_attachment", "can_read_ticket_attachment", "can_read_ticket_workflow"):
            start = src.index(f"CREATE OR REPLACE FUNCTION admin_private.{name}(")
            end = src.index("$$;", start) + 3
            run(*psql, sql=src[start:end])
        for m in CUTOVER:
            r = run(*psql, "-f", str(m), check=False, capture=True)
            print(f"CUTOVER {m.name}: rc={r.returncode}", flush=True)
            if r.returncode != 0:
                print("STDERR:", r.stderr[-600:], flush=True)
                sys.exit(1)
        total_pass = 0
        total_fail = 0
        for f in (SW / "disposable_as001_assertions.sql", SW / "disposable_as001r_assertions.sql"):
            r = run(*psql, "-f", str(f), check=False, capture=True)
            combined = r.stdout + r.stderr
            total_pass += combined.count("PASS ")
            total_fail += combined.count("FAIL ")
            print(f"ASSERT {f.name}: rc={r.returncode} PASS={combined.count('PASS ')} FAIL={combined.count('FAIL ')}", flush=True)
            if r.returncode != 0:
                print("STDERR:", r.stderr[-600:], flush=True)
        print(f"TOTAL_PASS={total_pass} TOTAL_FAIL={total_fail}", flush=True)
        if total_fail:
            sys.exit(1)
    finally:
        run("pg_ctl", "-D", str(cluster), "-m", "fast", "-w", "stop", check=False)
