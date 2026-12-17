"""Run AS-001 SQL against a fresh local cluster only. Requires PostgreSQL on PATH."""
from __future__ import annotations

import shutil
import socket
import subprocess
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
MIGRATIONS = (
    "20261216100000_as001_service_access_boundary.sql",
    "20261216101000_as001_private_service_media.sql",
    "20261216102000_as001_service_rpc_and_warranty_authority.sql",
)


def run(*args: str, sql: str | None = None) -> None:
    subprocess.run(args, input=sql, text=True, check=True)


def snapshot(psql: tuple[str, ...]) -> bytes:
    """Compare local schema and synthetic fixture rows before and after rollback."""
    connection = psql[3:11]
    return subprocess.check_output(("pg_dump", *connection))


def fingerprint(psql: tuple[str, ...]) -> bytes:
    dump = snapshot(psql)
    # pg_dump uses a random psql restriction key.
    return b"\n".join(line for line in dump.splitlines()
                      if not line.startswith((b"\\restrict ", b"\\unrestrict ")))


def verify_atomicity(psql: tuple[str, ...]) -> None:
    for name in MIGRATIONS:
        migration = (ROOT / "supabase/migrations" / name).read_text(encoding="utf-8")
        body, commit = migration.rsplit("COMMIT;", 1)
        if commit.strip():
            raise RuntimeError(f"Unexpected SQL after COMMIT in {name}")
        before = fingerprint(psql)
        failure = subprocess.run(psql, input=body + "\nSELECT 1/0;\nCOMMIT;\n",
                                 text=True, capture_output=True)
        if failure.returncode == 0 or "division by zero" not in failure.stderr:
            raise RuntimeError(f"Expected injected transaction failure for {name}: {failure.stderr}")
        if fingerprint(psql) != before:
            raise RuntimeError(f"Partial migration state after transaction failure: {name}")
        print(f"PASS atomic rollback: {name}", flush=True)
        run(*psql, sql=migration)



def main() -> None:
    for binary in ("initdb", "pg_ctl", "psql"):
        if not shutil.which(binary):
            raise SystemExit(f"Missing local PostgreSQL executable: {binary}")
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        port = str(listener.getsockname()[1])

    with tempfile.TemporaryDirectory(prefix="almona-as001-") as directory:
        base = Path(directory)
        cluster = base / "pgdata"
        run("initdb", "-D", str(cluster), "-U", "as001_owner", "-A", "trust", "--no-locale", "-E", "UTF8")
        run("pg_ctl", "-D", str(cluster), "-l", str(base / "postgres.log"),
            "-o", f"-p {port} -h 127.0.0.1", "-w", "start")
        try:
            psql = ("psql", "-X", "-q", "-h", "127.0.0.1", "-p", port,
                    "-U", "as001_owner", "-d", "postgres", "-v", "ON_ERROR_STOP=1")
            run(*psql, "-f", str(HERE / "disposable_as001_base.sql"))
            source = (ROOT / "supabase/migrations/20261113013000_service_workflow_b4_attachment_insert_definer.sql").read_text(encoding="utf-8")
            for name in ("can_insert_ticket_attachment", "can_read_ticket_attachment", "can_read_ticket_workflow"):
                start = source.index(f"CREATE OR REPLACE FUNCTION admin_private.{name}(")
                end = source.index("$$;", start) + 3
                run(*psql, sql=source[start:end])
            copies = ("as001_replay", "as001_atomic")
            for database in copies:
                run(*psql, sql=f"CREATE DATABASE {database} TEMPLATE postgres")
            replay = psql[:10] + (copies[0],) + psql[11:]
            atomic = psql[:10] + (copies[1],) + psql[11:]
            run(*replay, "-f", str(HERE / "disposable_as001_battery.sql"))
            verify_atomicity(atomic)
            run(*atomic, "-f", str(HERE / "disposable_as001_assertions.sql"))
        finally:
            run("pg_ctl", "-D", str(cluster), "-m", "fast", "-w", "stop")


if __name__ == "__main__":
    main()
