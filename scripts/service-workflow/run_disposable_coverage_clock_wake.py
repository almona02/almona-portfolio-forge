#!/usr/bin/env python3
"""
Disposable CLK-01…CLK-08 evidence for clock-triggered wake thin host.
Proposal tip 16e18496. Local only; enabled left false; no standing cron; cluster stopped.
"""
from __future__ import annotations

import hashlib
import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / "scripts/service-workflow/disposable_routines_base.sql"
DEPS_B = ROOT / "scripts/service-workflow/disposable_lane_b_deps.sql"
DEPS_CR = ROOT / "scripts/service-workflow/disposable_coverage_deps.sql"
MIG_A = ROOT / "supabase/migrations/20261116180000_service_routines_lane_a_authoring.sql"
MIG_STG01 = ROOT / "supabase/migrations/20261116213000_service_routines_lane_a_stg01_stale_conflict.sql"
MIG_B = ROOT / "supabase/migrations/20261117190000_service_routines_lane_b_job_pins.sql"
MIG_CR = ROOT / "supabase/migrations/20261118210000_service_coverage_recurrence.sql"
MIG_CAP = ROOT / "supabase/migrations/20261118220000_service_coverage_f_cov_cap_1.sql"
MIG_AG = ROOT / "supabase/migrations/20261121003000_service_coverage_auto_generation_scheduler.sql"
MIG_CONT = ROOT / "supabase/migrations/20261121003100_service_coverage_scheduler_continuation_selection.sql"
MIG_CLK = ROOT / "supabase/migrations/20261121220000_service_coverage_clock_triggered_wake_host.sql"
HOST_PY = ROOT / "scripts/service-workflow/coverage_clock_wake_host.py"
RUNNER_PY = ROOT / "scripts/service-workflow/coverage_generation_wake_runner.py"
CRON_REF = ROOT / "scripts/service-workflow/coverage_clock_pg_cron_install.sql"
OUT_DIR = ROOT / ".artifacts/slice0/service-workflow"
OUT = OUT_DIR / "disposable_coverage_clock_wake_results.json"
PGBIN = Path(r"C:\Program Files\PostgreSQL\17\bin")
DATADIR = OUT_DIR / "_clk_cluster"
LOG = OUT_DIR / "_clk_pg.log"
PORT = "55671"
PGUSER = "postgres"
DB = "routines_coverage_clock"
EXEC_ACTOR = "b5000000-a611-4000-8000-000000000001"
PROPOSAL_TIP = "16e184968f5abf58b41f5807b4f18f852e7c2fe8"
CUST = "dddddddd-dddd-dddd-dddd-ddddddddddd1"
TECH = "cccccccc-cccc-cccc-cccc-ccccccccccc1"
ADMIN = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1"


def file_sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes().replace(b"\r\n", b"\n")).hexdigest()


def impl_sha() -> str:
    r = subprocess.run(["git", "rev-parse", "HEAD"], capture_output=True, text=True, cwd=str(ROOT))
    return r.stdout.strip()


def _psql_bin() -> str:
    exe = PGBIN / "psql.exe"
    return str(exe if exe.exists() else PGBIN / "psql")


def _env() -> dict[str, str]:
    env = dict(os.environ)
    env["PGCONNECT_TIMEOUT"] = "5"
    env["PGPASSWORD"] = env.get("PGPASSWORD", "")
    return env


def psql(db: str, sql: str, timeout: int = 120) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [
            _psql_bin(),
            "-h", "127.0.0.1", "-p", PORT, "-U", PGUSER, "-d", db,
            "-v", "ON_ERROR_STOP=1", "-t", "-A", "-c", sql,
        ],
        text=True, capture_output=True, check=False, timeout=timeout, env=_env(),
    )


def psql_file(db: str, path: Path, timeout: int = 300) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [
            _psql_bin(),
            "-h", "127.0.0.1", "-p", PORT, "-U", PGUSER, "-d", db,
            "-v", "ON_ERROR_STOP=1", "-f", str(path),
        ],
        text=True, capture_output=True, check=False, timeout=timeout, env=_env(),
    )


def apply(db: str, path: Path, label: str) -> None:
    r = psql_file(db, path)
    if r.returncode != 0:
        raise SystemExit(f"{label} failed:\n{r.stderr}\n{r.stdout[-8000:]}")


def wait_ready(retries: int = 60) -> None:
    time.sleep(1.0)
    isready = PGBIN / ("pg_isready.exe" if (PGBIN / "pg_isready.exe").exists() else "pg_isready")
    for _ in range(retries):
        ready = subprocess.run(
            [str(isready), "-h", "127.0.0.1", "-p", PORT, "-U", PGUSER],
            capture_output=True, text=True, check=False, timeout=10,
        )
        if ready.returncode == 0:
            return
        time.sleep(0.5)
    raise SystemExit(f"postgres did not become ready; see {LOG}")


def stop_cluster() -> None:
    subprocess.run(
        [str(PGBIN / "pg_ctl"), "-D", str(DATADIR), "stop", "-m", "immediate"],
        capture_output=True, check=False,
    )


def note(rows: list[dict], check_id: str, ok: bool, detail: str = "") -> None:
    rows.append({"check_id": check_id, "status": "PASS" if ok else "FAIL", "detail": detail})
    print(f"{check_id}|{'PASS' if ok else 'FAIL'}|{detail}", flush=True)


def q(sql: str, timeout: int = 120) -> str:
    r = psql(DB, sql, timeout=timeout)
    if r.returncode != 0:
        raise RuntimeError(f"SQL failed:\n{r.stderr}\n{r.stdout}\nSQL={sql[:500]}")
    return (r.stdout or "").strip()


def set_enabled(enabled: bool) -> None:
    q(
        f"""
        SELECT set_config('app.b1_uid', '{ADMIN}', false);
        SELECT public.set_coverage_scheduler_enabled({str(enabled).lower()}, NULL);
        """
    )


def call_clock_durable(as_of: str, max_slices: int | None = None, batch: int | None = None) -> dict:
    cmd = [
        sys.executable,
        str(HOST_PY),
        "--host", "127.0.0.1",
        "--port", PORT,
        "--user", PGUSER,
        "--dbname", DB,
        "--as-of", as_of,
    ]
    if max_slices is not None:
        cmd.extend(["--max-slices", str(max_slices)])
    if batch is not None:
        cmd.extend(["--batch-limit", str(batch)])
    r = subprocess.run(cmd, text=True, capture_output=True, cwd=str(ROOT))
    if r.returncode != 0:
        raise RuntimeError(f"clock host failed rc={r.returncode}: {r.stderr}\n{r.stdout}")
    lines = [ln for ln in (r.stdout or "").splitlines() if ln.strip().startswith("{")]
    return json.loads(lines[-1])


def call_clock_sql(as_of: str) -> dict:
    raw = q(
        f"""
        SELECT admin_private.coverage_scheduler_clock_wake(DATE '{as_of}')::text;
        """
    )
    return json.loads(raw)


def create_coverage(machine_id: str, v1: str, first_due: str, *, interval: int = 1) -> str:
    out = q(
        f"""
        SELECT set_config('app.b1_uid', '{ADMIN}', false);
        SELECT public.create_machine_coverage(
          '{machine_id}'::uuid, '{v1}'::uuid,
          DATE '{first_due}', DATE '{first_due}', {interval}, 'days', NULL, NULL
        )->>'coverage_id';
        """
    )
    return out.splitlines()[-1].strip()


def occ_count(coverage_id: str) -> int:
    return int(
        q(
            f"SELECT count(*)::text FROM public.service_maintenance_occurrences WHERE coverage_id = '{coverage_id}'::uuid;"
        )
    )


def active_count() -> int:
    return int(q("SELECT count(*)::text FROM public.service_machine_coverages WHERE status = 'active';"))


def seed() -> dict[str, str]:
    q(
        f"""
        SELECT set_config('app.b1_uid', '{ADMIN}', false);
        INSERT INTO auth.users (id) VALUES ('{EXEC_ACTOR}') ON CONFLICT DO NOTHING;
        INSERT INTO public.profiles (id, role) VALUES ('{EXEC_ACTOR}', 'support')
          ON CONFLICT (id) DO UPDATE SET role = 'support';
        UPDATE public.service_coverage_scheduler_settings
        SET execution_actor_id = '{EXEC_ACTOR}',
            enabled = false,
            batch_limit = 50,
            max_slices_per_wake = 20,
            schedule_local_time = time '00:30',
            schedule_timezone = 'Africa/Cairo'
        WHERE id;
        """
    )
    seed_sql = OUT_DIR / "_clk_seed.sql"
    seed_sql.write_text(
        f"""
SELECT set_config('app.b1_uid', '{ADMIN}', false);
DROP TABLE IF EXISTS public.clk_seed_ids;
CREATE TABLE public.clk_seed_ids (machine_id uuid, v1 uuid, routine_id uuid);
DO $$
DECLARE
  admin1 uuid := '{ADMIN}';
  support1 uuid := 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb1';
  cust1 uuid := '{CUST}';
  v_payload jsonb;
  v_created jsonb;
  v_routine uuid;
  v_draft uuid;
  v_v1 uuid;
  v_mach uuid;
BEGIN
  v_payload := jsonb_build_object(
    'sections', jsonb_build_array(
      jsonb_build_object(
        'id', 'safety', 'kind', 'safety', 'title', 'Safety',
        'items', jsonb_build_array(jsonb_build_object(
          'id', 'sg1', 'type', 'safety_gate', 'requirement_class', 'safety_gate',
          'instruction', 'LOTO', 'evidence', 'none', 'waivable', false
        ))
      )
    ),
    'cadence', jsonb_build_object('interval', 1, 'unit', 'days')
  );
  INSERT INTO public.machines (id, name, model, brand, catalog_model_id, catalog_link_status, owner_id)
  VALUES (gen_random_uuid(), 'AG-CLK Saw', 'saw', 'Acme', 'CM-SAW-CLK', 'linked', cust1)
  RETURNING id INTO v_mach;
  PERFORM set_config('app.b1_uid', admin1::text, true);
  v_created := public.create_service_routine_draft(
    'AG-CLK-R1', 'AG-CLK Routine', '', '', v_payload, ARRAY['saw'], NULL
  );
  v_routine := (v_created->>'routine_id')::uuid;
  v_draft := (v_created->>'version_id')::uuid;
  PERFORM public.set_service_routine_applicability(v_routine, 'family', 'saw', NULL, NULL, NULL);
  PERFORM public.set_service_routine_applicability(v_routine, 'catalog_model', 'CM-SAW-CLK', 'saw', NULL, NULL);
  PERFORM public.submit_service_routine_for_review(v_draft, NULL);
  PERFORM set_config('app.b1_uid', support1::text, true);
  PERFORM public.record_service_routine_review(v_draft, 'ok', NULL);
  PERFORM set_config('app.b1_uid', admin1::text, true);
  PERFORM public.publish_service_routine_version(v_draft, NULL);
  SELECT id INTO v_v1 FROM public.service_routine_versions
  WHERE routine_id = v_routine AND status = 'published' ORDER BY version_ordinal LIMIT 1;
  INSERT INTO public.clk_seed_ids VALUES (v_mach, v_v1, v_routine);
END $$;
""",
        encoding="utf-8",
    )
    apply(DB, seed_sql, "clk seed")
    row = q("SELECT machine_id::text || ',' || v1::text || ',' || routine_id::text FROM public.clk_seed_ids;")
    machine_id, v1, routine_id = row.split(",")
    return {"machine_id": machine_id, "v1": v1, "routine_id": routine_id}


def run_clk(seed_ids: dict[str, str]) -> list[dict]:
    rows: list[dict] = []
    as_of = "2026-03-15"
    machine_id = seed_ids["machine_id"]
    v1 = seed_ids["v1"]

    # CLK-01 inventory
    inv = json.loads(q("SELECT admin_private.coverage_scheduler_clock_host_inventory()::text;"))
    cron_ref_ok = CRON_REF.is_file() and "coverage_scheduler_clock_wake" in CRON_REF.read_text(encoding="utf-8")
    host_cli_ok = HOST_PY.is_file()
    runner_ok = RUNNER_PY.is_file()
    note(
        rows,
        "CLK-01",
        inv.get("trigger") == "scheduled"
        and inv.get("second_generator") is False
        and inv.get("standing_cron_installed_by_this_migration") is False
        and inv.get("schedule_timezone") == "Africa/Cairo"
        and str(inv.get("schedule_local_time", "")).startswith("00:30")
        and int(inv.get("batch_limit") or 0) == 50
        and int(inv.get("max_slices_per_wake") or 0) == 20
        and cron_ref_ok
        and host_cli_ok
        and runner_ok
        and "generate_machine_coverage_occurrences" in str(inv.get("generate_path")),
        json.dumps(inv),
    )

    # CLK-08 isolation gate before enable (must be 0 actives here)
    actives_before = active_count()
    isolation_ok = actives_before == 0
    note(rows, "CLK-08", isolation_ok, f"active_before_seed={actives_before}")
    if not isolation_ok:
        note(rows, "CLK-02", False, "skipped: isolation gate failed")
        note(rows, "CLK-03", False, "skipped: isolation gate failed")
        note(rows, "CLK-04", False, "skipped: isolation gate failed")
        note(rows, "CLK-05", False, "skipped: isolation gate failed")
        note(rows, "CLK-06", False, "skipped: isolation gate failed")
        note(rows, "CLK-07", False, "skipped: isolation gate failed")
        return rows

    # CLK-02 disabled scheduled fire (durable host + SQL host)
    set_enabled(False)
    before_occ = int(q("SELECT count(*)::text FROM public.service_maintenance_occurrences;"))
    disabled_d = call_clock_durable(as_of)
    disabled_s = call_clock_sql(as_of)
    after_occ = int(q("SELECT count(*)::text FROM public.service_maintenance_occurrences;"))
    note(
        rows,
        "CLK-02",
        disabled_d.get("status") == "disabled_skipped"
        and disabled_s.get("status") == "disabled_skipped"
        and disabled_d.get("trigger") == "scheduled"
        and disabled_s.get("trigger") == "scheduled"
        and after_occ == before_occ,
        f"durable={disabled_d} sql={disabled_s} occ={before_occ}->{after_occ}",
    )

    # Seed AG-CLK fixtures only
    cov = create_coverage(machine_id, v1, as_of)
    fixture_actives = active_count()
    note(
        rows,
        "CLK-08b",
        fixture_actives == 1,
        f"fixture_actives={fixture_actives} cov={cov}",
    )

    # CLK-03 enable + scheduled one-shot
    set_enabled(True)
    wake = call_clock_durable(as_of)
    occ_n = occ_count(cov)
    actor = q(
        """
        SELECT actor_id::text FROM public.service_coverage_generation_runs
        ORDER BY started_at DESC LIMIT 1;
        """
    )
    note(
        rows,
        "CLK-03",
        wake.get("status") in ("complete", "incomplete")
        and wake.get("trigger") == "scheduled"
        and wake.get("host_trigger") == "scheduled"
        and int(wake.get("created") or 0) >= 1
        and occ_n >= 1
        and actor == EXEC_ACTOR,
        f"wake={wake} occ={occ_n} actor={actor}",
    )

    # CLK-04 continuation under tiny batch across scheduled wakes
    _cov2 = create_coverage(machine_id, v1, as_of)
    tiny = call_clock_durable(as_of, max_slices=1, batch=1)
    cont = json.loads(q("SELECT admin_private.coverage_scheduler_last_continuation()::text;"))
    resume = call_clock_durable(as_of, max_slices=20, batch=50)
    cont_after = json.loads(q("SELECT admin_private.coverage_scheduler_last_continuation()::text;"))
    cursor_free = cont_after.get("coverage_id") is None
    note(
        rows,
        "CLK-04",
        tiny.get("trigger") == "scheduled"
        and resume.get("trigger") == "scheduled"
        and resume.get("status") in ("complete", "incomplete")
        and (cursor_free or resume.get("status") == "incomplete"),
        f"tiny={tiny} cont={cont} resume={resume} cont_after={cont_after} cov2={_cov2}",
    )

    # Ensure drained to complete for CLK-05
    drain_guard = 0
    while drain_guard < 5:
        cont_now = json.loads(q("SELECT admin_private.coverage_scheduler_last_continuation()::text;"))
        if cont_now.get("coverage_id") is None:
            break
        call_clock_durable(as_of, max_slices=20, batch=50)
        drain_guard += 1

    # CLK-05 second scheduled fire same as_of after complete
    occ_before = int(q("SELECT count(*)::text FROM public.service_maintenance_occurrences;"))
    second = call_clock_durable(as_of)
    occ_after = int(q("SELECT count(*)::text FROM public.service_maintenance_occurrences;"))
    note(
        rows,
        "CLK-05",
        second.get("trigger") == "scheduled"
        and second.get("status") == "complete"
        and int(second.get("created") or 0) == 0
        and occ_after == occ_before,
        f"second={second} occ={occ_before}->{occ_after}",
    )

    # CLK-06 disable after window
    set_enabled(False)
    disabled_after = call_clock_durable(as_of)
    enabled_flag = q("SELECT enabled::text FROM public.service_coverage_scheduler_settings WHERE id;")
    note(
        rows,
        "CLK-06",
        disabled_after.get("status") == "disabled_skipped"
        and disabled_after.get("trigger") == "scheduled"
        and enabled_flag == "false",
        f"wake={disabled_after} enabled={enabled_flag}",
    )

    # CLK-07 customer/technician cannot enable or wake
    cust_enable = psql(
        DB,
        f"""
        SELECT set_config('app.b1_uid', '{CUST}', false);
        SELECT public.set_coverage_scheduler_enabled(true, NULL);
        """,
    )
    tech_enable = psql(
        DB,
        f"""
        SELECT set_config('app.b1_uid', '{TECH}', false);
        SELECT public.set_coverage_scheduler_enabled(true, NULL);
        """,
    )
    cust_wake = psql(
        DB,
        f"""
        SELECT set_config('app.b1_uid', '{CUST}', false);
        SELECT set_config('request.jwt.claim.role', '', false);
        SELECT public.invoke_coverage_generation_wake('scheduled', 20, 50, DATE '{as_of}');
        """,
    )
    tech_wake = psql(
        DB,
        f"""
        SELECT set_config('app.b1_uid', '{TECH}', false);
        SELECT set_config('request.jwt.claim.role', '', false);
        SELECT public.invoke_coverage_generation_wake('scheduled', 20, 50, DATE '{as_of}');
        """,
    )
    # clock_wake must not be executable by authenticated role probe (simulate revoke)
    grant_probe = q(
        """
        SELECT has_function_privilege('authenticated',
          'admin_private.coverage_scheduler_clock_wake(date)', 'EXECUTE')::text;
        """
    )
    still_disabled = q("SELECT enabled::text FROM public.service_coverage_scheduler_settings WHERE id;")
    note(
        rows,
        "CLK-07",
        cust_enable.returncode != 0
        and tech_enable.returncode != 0
        and cust_wake.returncode != 0
        and tech_wake.returncode != 0
        and grant_probe == "false"
        and still_disabled == "false",
        f"cust_en={cust_enable.returncode} tech_en={tech_enable.returncode} "
        f"cust_wk={cust_wake.returncode} tech_wk={tech_wake.returncode} "
        f"auth_grant={grant_probe} enabled={still_disabled}",
    )

    # Leave disabled
    set_enabled(False)
    return rows


def main() -> int:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    stop_cluster()
    if DATADIR.exists():
        shutil.rmtree(DATADIR, ignore_errors=True)
    DATADIR.mkdir(parents=True, exist_ok=True)

    initdb = PGBIN / ("initdb.exe" if (PGBIN / "initdb.exe").exists() else "initdb")
    pg_ctl = PGBIN / ("pg_ctl.exe" if (PGBIN / "pg_ctl.exe").exists() else "pg_ctl")

    print("init disposable clock cluster…", flush=True)
    subprocess.run([str(initdb), "-D", str(DATADIR), "-U", PGUSER, "--auth=trust"], check=True, capture_output=True)
    if LOG.exists():
        LOG.unlink()
    print(f"starting disposable postgres on {PORT}…", flush=True)
    subprocess.run(
        [
            str(pg_ctl), "-D", str(DATADIR), "-l", str(LOG),
            "-o", f"-p {PORT} -c listen_addresses=127.0.0.1", "start",
        ],
        stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False,
    )
    try:
        wait_ready()
        psql("postgres", f"DROP DATABASE IF EXISTS {DB};")
        psql("postgres", f"CREATE DATABASE {DB};")
        for path, label in [
            (BASE, "base"),
            (DEPS_B, "deps_b"),
            (DEPS_CR, "deps_cr"),
            (MIG_A, "lane_a"),
            (MIG_STG01, "stg01"),
            (MIG_B, "lane_b"),
            (MIG_CR, "coverage"),
            (MIG_CAP, "f_cov_cap_1"),
            (MIG_AG, "scheduler"),
            (MIG_CONT, "continuation"),
            (MIG_CLK, "clock_host"),
        ]:
            print(f"apply {label}…", flush=True)
            apply(DB, path, label)

        print("seeding AG-CLK fixtures…", flush=True)
        seed_ids = seed()
        print("running CLK-01…CLK-08…", flush=True)
        rows = run_clk(seed_ids)

        required = [f"CLK-{i:02d}" for i in range(1, 9)]
        primary = [r for r in rows if r["check_id"] in required]
        for rid in required:
            if rid not in {r["check_id"] for r in primary}:
                note(rows, rid, False, "missing check")
                primary.append({"check_id": rid, "status": "FAIL", "detail": "missing check"})
        primary = [r for r in rows if r["check_id"] in required]
        pass_n = sum(1 for r in primary if r["status"] == "PASS")
        fail_n = sum(1 for r in primary if r["status"] == "FAIL")

        enabled_final = q("SELECT enabled::text FROM public.service_coverage_scheduler_settings WHERE id;")
        payload = {
            "label": "Cursor disposable clock-triggered wake CLK-01…CLK-08",
            "not_spark": True,
            "not_staging_apply": True,
            "standing_cron": False,
            "enabled_final": enabled_final == "false",
            "proposal_tip": PROPOSAL_TIP,
            "implementation_sha": impl_sha(),
            "migrations": {
                "clock_host": str(MIG_CLK.relative_to(ROOT)),
                "clock_host_sha256": file_sha256(MIG_CLK),
                "scheduler": str(MIG_AG.relative_to(ROOT)),
                "scheduler_sha256": file_sha256(MIG_AG),
                "continuation": str(MIG_CONT.relative_to(ROOT)),
                "continuation_sha256": file_sha256(MIG_CONT),
            },
            "artifacts": {
                "durable_runner_sha256": file_sha256(RUNNER_PY),
                "clock_host_cli_sha256": file_sha256(HOST_PY),
                "pg_cron_install_ref": str(CRON_REF.relative_to(ROOT)),
            },
            "execution_actor_id": EXEC_ACTOR,
            "pass": pass_n,
            "fail": fail_n,
            "total": len(primary),
            "rows": rows,
            "primary": primary,
            "cairo_schedule": {
                "timezone": "Africa/Cairo",
                "local_time": "00:30",
                "batch_x_slices": "50x20",
                "trigger": "scheduled",
            },
        }
        OUT.write_text(json.dumps(payload, indent=2), encoding="utf-8")
        print(json.dumps({"pass": pass_n, "fail": fail_n, "total": len(primary), "out": str(OUT)}), flush=True)
        return 0 if fail_n == 0 and pass_n >= 8 else 1
    finally:
        print("stopping disposable cluster…", flush=True)
        stop_cluster()


if __name__ == "__main__":
    raise SystemExit(main())
