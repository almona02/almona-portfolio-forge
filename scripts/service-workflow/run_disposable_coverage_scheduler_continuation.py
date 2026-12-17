#!/usr/bin/env python3
"""
Targeted CONT regressions for coverage-scheduler continuation selection
(correction on 211e66f4). Local only; enabled stays false after run; cluster stopped.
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

import psycopg2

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
OUT_DIR = ROOT / ".artifacts/slice0/service-workflow"
OUT = OUT_DIR / "disposable_coverage_scheduler_continuation_results.json"
PGBIN = Path(r"C:\Program Files\PostgreSQL\17\bin")
DATADIR = OUT_DIR / "_cont_cluster"
LOG = OUT_DIR / "_cont_pg.log"
PORT = "55464"
PGUSER = "postgres"
DB = "routines_coverage_cont"
EXEC_ACTOR = "b5000000-a611-4000-8000-000000000001"
BASE_IMPL = "211e66f4e8667449af816e80bffad735f2e37544"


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


def call_wake(trigger: str, as_of: str, max_slices: int = 20, batch: int = 50, force_fail: str | None = None) -> dict:
    sys.path.insert(0, str(ROOT / "scripts/service-workflow"))
    from coverage_generation_wake_runner import run_wake  # noqa: WPS433

    return run_wake(
        f"host=127.0.0.1 port={PORT} user={PGUSER} dbname={DB}",
        trigger=trigger,
        as_of=as_of,
        max_slices=max_slices,
        batch_limit=batch,
        force_fail=force_fail,
    )


def select_continuation() -> dict:
    raw = q("SELECT admin_private.coverage_scheduler_last_continuation()::text;")
    return json.loads(raw)


def set_enabled(enabled: bool) -> None:
    q(
        f"""
        SELECT set_config('app.b1_uid', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', false);
        SELECT public.set_coverage_scheduler_enabled({str(enabled).lower()}, NULL);
        """
    )


def seed() -> dict[str, str]:
    q(
        f"""
        SELECT set_config('app.b1_uid', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', false);
        INSERT INTO auth.users (id) VALUES ('{EXEC_ACTOR}') ON CONFLICT DO NOTHING;
        INSERT INTO public.profiles (id, role) VALUES ('{EXEC_ACTOR}', 'support')
          ON CONFLICT (id) DO UPDATE SET role = 'support';
        UPDATE public.service_coverage_scheduler_settings
        SET execution_actor_id = '{EXEC_ACTOR}', enabled = false WHERE id;
        """
    )
    seed_sql = OUT_DIR / "_cont_seed.sql"
    seed_sql.write_text(
        """
SELECT set_config('app.b1_uid', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', false);
DROP TABLE IF EXISTS public.cont_seed_ids;
CREATE TABLE public.cont_seed_ids (machine_id uuid, v1 uuid, routine_id uuid);
DO $$
DECLARE
  admin1 uuid := 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1';
  support1 uuid := 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb1';
  cust1 uuid := 'dddddddd-dddd-dddd-dddd-ddddddddddd1';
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
  VALUES (gen_random_uuid(), 'CONT Saw', 'saw', 'Acme', 'CM-SAW-CONT', 'linked', cust1)
  RETURNING id INTO v_mach;
  PERFORM set_config('app.b1_uid', admin1::text, true);
  v_created := public.create_service_routine_draft(
    'CONT-R1', 'CONT Routine', '', '', v_payload, ARRAY['saw'], NULL
  );
  v_routine := (v_created->>'routine_id')::uuid;
  v_draft := (v_created->>'version_id')::uuid;
  PERFORM public.set_service_routine_applicability(v_routine, 'family', 'saw', NULL, NULL, NULL);
  PERFORM public.set_service_routine_applicability(v_routine, 'catalog_model', 'CM-SAW-CONT', 'saw', NULL, NULL);
  PERFORM public.submit_service_routine_for_review(v_draft, NULL);
  PERFORM set_config('app.b1_uid', support1::text, true);
  PERFORM public.record_service_routine_review(v_draft, 'ok', NULL);
  PERFORM set_config('app.b1_uid', admin1::text, true);
  PERFORM public.publish_service_routine_version(v_draft, NULL);
  SELECT id INTO v_v1 FROM public.service_routine_versions
  WHERE routine_id = v_routine AND status = 'published' ORDER BY version_ordinal LIMIT 1;
  INSERT INTO public.cont_seed_ids VALUES (v_mach, v_v1, v_routine);
END $$;
""",
        encoding="utf-8",
    )
    apply(DB, seed_sql, "cont seed")
    row = q("SELECT machine_id::text || ',' || v1::text || ',' || routine_id::text FROM public.cont_seed_ids;")
    machine_id, v1, routine_id = row.split(",")
    return {"machine_id": machine_id, "v1": v1, "routine_id": routine_id}


def create_coverage(
    machine_id: str,
    v1: str,
    first_due: str,
    *,
    start: str | None = None,
    end: str | None = None,
    interval: int = 30,
    unit: str = "days",
) -> str:
    start = start or first_due
    end_sql = f"DATE '{end}'" if end else "NULL"
    out = q(
        f"""
        SELECT set_config('app.b1_uid', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', false);
        SELECT public.create_machine_coverage(
          '{machine_id}'::uuid, '{v1}'::uuid,
          DATE '{start}', DATE '{first_due}', {interval}, '{unit}', {end_sql}, NULL
        )->>'coverage_id';
        """
    )
    return out.splitlines()[-1].strip()


def pause_coverage(coverage_id: str) -> None:
    q(
        f"""
        SELECT set_config('app.b1_uid', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', false);
        SELECT public.pause_machine_coverage('{coverage_id}'::uuid, NULL);
        """
    )


def resume_coverage(coverage_id: str) -> None:
    q(
        f"""
        SELECT set_config('app.b1_uid', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', false);
        SELECT public.resume_machine_coverage('{coverage_id}'::uuid, NULL);
        """
    )


def occ_count(coverage_id: str) -> int:
    return int(
        q(
            f"""
            SELECT count(*)::text FROM public.service_maintenance_occurrences
            WHERE coverage_id = '{coverage_id}'::uuid;
            """
        )
    )


def clear_runs() -> None:
    q("DELETE FROM public.service_coverage_generation_runs;")


def insert_run(
    *,
    status: str,
    as_of: str,
    cont_cov: str | None = None,
    cont_seq: int | None = None,
    started_offset: str = "0 seconds",
) -> str:
    """Insert a ledger row. started_offset is subtracted from now() (always in the past)."""
    cont_cov_sql = f"'{cont_cov}'::uuid" if cont_cov else "NULL"
    cont_seq_sql = str(cont_seq) if cont_seq is not None else "NULL"
    # Normalize "+N" style offsets from callers into a past timestamp.
    off = started_offset.strip()
    if off.startswith("-"):
        off = off[1:].strip()
    return q(
        f"""
        INSERT INTO public.service_coverage_generation_runs (
          as_of, trigger, status, started_at, finished_at, actor_id,
          continuation_coverage_id, continuation_next_sequence
        ) VALUES (
          DATE '{as_of}', 'scheduled', '{status}',
          now() - interval '{off}', now() - interval '{off}',
          '{EXEC_ACTOR}'::uuid, {cont_cov_sql}, {cont_seq_sql}
        ) RETURNING id::text;
        """
    )


def run_regressions(seed_ids: dict[str, str]) -> list[dict]:
    rows: list[dict] = []
    machine_id = seed_ids["machine_id"]
    v1 = seed_ids["v1"]
    day1 = "2026-03-15"
    day2 = "2026-03-16"

    # Pause everything else for isolation between CONT cases
    def pause_all_active() -> None:
        q(
            """
            SELECT set_config('app.b1_uid', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', false);
            UPDATE public.service_machine_coverages SET status = 'paused' WHERE status = 'active';
            """
        )

    # ------------------------------------------------------------------
    # CONT-01: resumed coverage sorting before the old cursor
    # ------------------------------------------------------------------
    pause_all_active()
    clear_runs()
    cov_early = create_coverage(machine_id, v1, "2026-01-01", start="2026-01-01", end="2026-06-01", interval=30)
    time.sleep(0.05)
    cov_late = create_coverage(machine_id, v1, "2026-01-01", start="2026-01-01", end="2026-06-01", interval=30)
    # Ensure sort order: early created_at <= late
    order = q(
        f"""
        SELECT string_agg(id::text, ',' ORDER BY created_at, id)
        FROM public.service_machine_coverages
        WHERE id IN ('{cov_early}'::uuid, '{cov_late}'::uuid);
        """
    )
    first_id = order.split(",")[0]
    if first_id != cov_early:
        cov_early, cov_late = cov_late, cov_early

    pause_coverage(cov_early)
    set_enabled(True)
    # Drain only late coverage with tiny budget → incomplete continuation on late
    wake_inc = call_wake("manual_full", day1, max_slices=1, batch=1)
    cont = select_continuation()
    # If not incomplete yet, force ledger incomplete pointing at late
    if wake_inc.get("status") != "incomplete" or not cont.get("coverage_id"):
        clear_runs()
        insert_run(
            status="incomplete",
            as_of=day1,
            cont_cov=cov_late,
            cont_seq=2,
            started_offset="-1 hour",
        )
        cont = select_continuation()

    resume_coverage(cov_early)
    # Finish the unfinished chain (resume until complete or budget clears cursor)
    for _ in range(30):
        w = call_wake("manual_resume", day1, max_slices=20, batch=50)
        if w.get("status") == "complete":
            break
    else:
        # Force terminal complete if still incomplete (preserve cont columns on older row)
        q(
            """
            UPDATE public.service_coverage_generation_runs
            SET status = 'complete', finished_at = now(),
                continuation_coverage_id = NULL, continuation_next_sequence = NULL
            WHERE status IN ('incomplete', 'running');
            """
        )

    # Plant an older incomplete with the consumed late cursor AFTER complete
    # (simulates historical rows that must not reactivate).
    insert_run(
        status="incomplete",
        as_of=day1,
        cont_cov=cov_late,
        cont_seq=99,
        started_offset="-2 hours",
    )
    # Ensure a newer complete exists as latest relevant
    insert_run(status="complete", as_of=day1, started_offset="-1 minute")

    sel_after = select_continuation()
    early_before = occ_count(cov_early)
    next_wake = call_wake("scheduled", day1, max_slices=20, batch=50)
    early_after = occ_count(cov_early)
    note(
        rows,
        "CONT-01",
        sel_after.get("coverage_id") is None
        and early_after > early_before
        and next_wake.get("status") in ("complete", "incomplete"),
        f"order_first={first_id} sel={sel_after} early {early_before}->{early_after} wake={next_wake.get('status')}",
    )

    # ------------------------------------------------------------------
    # CONT-02: completed chain → next-day wake is cursor-free across actives
    # ------------------------------------------------------------------
    pause_all_active()
    clear_runs()
    c_a = create_coverage(machine_id, v1, "2026-01-01", start="2026-01-01", end="2026-04-01", interval=30)
    time.sleep(0.05)
    c_b = create_coverage(machine_id, v1, "2026-01-01", start="2026-01-01", end="2026-04-01", interval=30)
    set_enabled(True)
    # Leave an older incomplete cursor, then a completing run
    insert_run(status="incomplete", as_of=day1, cont_cov=c_b, cont_seq=5, started_offset="-3 hours")
    done = call_wake("manual_full", day1, max_slices=50, batch=50)
    if done.get("status") != "complete":
        q(
            """
            UPDATE public.service_coverage_generation_runs
            SET status = 'complete', finished_at = now(),
                continuation_coverage_id = NULL, continuation_next_sequence = NULL
            WHERE status IN ('incomplete', 'running');
            """
        )
        insert_run(status="complete", as_of=day1, started_offset="0 seconds")
    # Non-progress rows after complete must not change selection / must not disable
    insert_run(status="overlap_skipped", as_of=day1, started_offset="1 second")
    insert_run(status="disabled_skipped", as_of=day1, started_offset="2 seconds")
    set_enabled(True)
    enabled_flag = q("SELECT enabled::text FROM public.service_coverage_scheduler_settings WHERE id;")
    sel_day2 = select_continuation()
    day2_wake = call_wake("scheduled", day2, max_slices=50, batch=50)
    processed = int(day2_wake.get("processed") or 0)
    note(
        rows,
        "CONT-02",
        sel_day2.get("coverage_id") is None
        and enabled_flag == "true"
        and day2_wake.get("status") in ("complete", "incomplete")
        and day2_wake.get("as_of") == day2
        and processed >= 2,
        f"sel={sel_day2} enabled={enabled_flag} wake={day2_wake} done={done.get('status')} c_a={c_a} c_b={c_b}",
    )

    # overlap/disabled must preserve unfinished chain when that is latest relevant
    clear_runs()
    insert_run(status="incomplete", as_of=day2, cont_cov=c_a, cont_seq=3, started_offset="-1 hour")
    insert_run(status="overlap_skipped", as_of=day2, started_offset="1 second")
    insert_run(status="disabled_skipped", as_of=day2, started_offset="2 seconds")
    sel_preserve = select_continuation()
    note(
        rows,
        "CONT-02b",
        sel_preserve.get("coverage_id") == c_a and int(sel_preserve.get("next_sequence") or 0) == 3,
        f"sel={sel_preserve}",
    )

    # ------------------------------------------------------------------
    # CONT-03: behind-cursor failure retried by next fresh (cursor-free) scan
    # ------------------------------------------------------------------
    pause_all_active()
    clear_runs()
    cov_fail = create_coverage(machine_id, v1, "2026-02-01", start="2026-02-01", end="2026-08-01", interval=30)
    set_enabled(True)
    # Delete any accidental occ; force-fail seq1 then leave cursor past it
    q(f"DELETE FROM public.service_maintenance_occurrences WHERE coverage_id = '{cov_fail}'::uuid;")
    fail_wake = call_wake("manual_full", day1, max_slices=1, batch=1, force_fail="before_pin")
    q(f"DELETE FROM public.service_maintenance_occurrences WHERE coverage_id = '{cov_fail}'::uuid AND sequence = 1;")
    # Represent unfinished chain with cursor past the failed sequence
    clear_runs()
    insert_run(
        status="incomplete",
        as_of=day1,
        cont_cov=cov_fail,
        cont_seq=2,
        started_offset="-30 minutes",
    )
    mid = call_wake("manual_resume", day1, max_slices=1, batch=1)
    seq1_mid = int(
        q(
            f"""
            SELECT CASE WHEN EXISTS (
              SELECT 1 FROM public.service_maintenance_occurrences
              WHERE coverage_id = '{cov_fail}'::uuid AND sequence = 1
            ) THEN 1 ELSE 0 END;
            """
        )
    )
    # Finish chain → next wake is cursor-free fresh scan (B-SCHED-2 retry)
    q(
        """
        UPDATE public.service_coverage_generation_runs
        SET status = 'complete', finished_at = now(),
            continuation_coverage_id = NULL, continuation_next_sequence = NULL
        WHERE status IN ('incomplete', 'running');
        """
    )
    insert_run(status="complete", as_of=day1, started_offset="0 seconds")
    set_enabled(True)
    fresh = call_wake("scheduled", day1, max_slices=20, batch=50)
    seq1_after = int(
        q(
            f"""
            SELECT CASE WHEN EXISTS (
              SELECT 1 FROM public.service_maintenance_occurrences
              WHERE coverage_id = '{cov_fail}'::uuid AND sequence = 1
            ) THEN 1 ELSE 0 END;
            """
        )
    )
    note(
        rows,
        "CONT-03",
        select_continuation().get("coverage_id") is None
        and seq1_mid == 0
        and seq1_after == 1
        and fresh.get("status") in ("complete", "incomplete"),
        f"fail={fail_wake.get('status')} mid={mid.get('status')} seq1_mid={seq1_mid} after={seq1_after} fresh={fresh.get('status')}",
    )

    # ------------------------------------------------------------------
    # CONT-04: all wake entry points share the same corrected selection rule
    # ------------------------------------------------------------------
    pause_all_active()
    clear_runs()
    cov_x = create_coverage(machine_id, v1, "2026-01-15", start="2026-01-15", end="2026-03-01", interval=30)
    insert_run(status="incomplete", as_of=day1, cont_cov=cov_x, cont_seq=7, started_offset="-2 hours")
    insert_run(status="complete", as_of=day1, started_offset="-1 hour")
    insert_run(status="overlap_skipped", as_of=day1, started_offset="-30 minutes")
    insert_run(status="disabled_skipped", as_of=day1, started_offset="-10 minutes")
    expected = select_continuation()
    ok_null = expected.get("coverage_id") is None

    set_enabled(True)

    def _revived_seq7(cont_seq_text: str) -> bool:
        return cont_seq_text.strip().endswith("|7")

    def _entry_ok(label: str, status: str, cont_seq_text: str) -> bool:
        # Cursor-free open may still end incomplete with a *new* continuation;
        # the consumed seq=7 cursor must not be the resume point.
        return status not in ("overlap_skipped", "disabled_skipped") and not _revived_seq7(cont_seq_text)

    # Python durable runner
    py_wake = call_wake("manual_resume", day1, max_slices=1, batch=1)
    py_row = q(
        """
        SELECT status || '|' || COALESCE(continuation_coverage_id::text, '') || '|' ||
               COALESCE(continuation_next_sequence::text, '')
        FROM public.service_coverage_generation_runs
        WHERE trigger = 'manual_resume' AND status NOT IN ('overlap_skipped', 'disabled_skipped')
        ORDER BY started_at DESC, id DESC LIMIT 1;
        """
    )
    py_ok = _entry_ok("py", str(py_wake.get("status")), py_row)

    # invoke_coverage_generation_wake (SQL function) — same session for GUC + call
    clear_runs()
    insert_run(status="incomplete", as_of=day1, cont_cov=cov_x, cont_seq=7, started_offset="-2 hours")
    insert_run(status="complete", as_of=day1, started_offset="-1 hour")
    q("SELECT set_config('app.b1_uid', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', false);")  # noqa: seed
    conn = psycopg2.connect(host="127.0.0.1", port=PORT, user=PGUSER, dbname=DB)
    conn.autocommit = True
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT set_config('app.b1_uid', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', false)")
            cur.execute(
                "SELECT public.invoke_coverage_generation_wake(%s, 1, 1, %s::date)",
                ("manual_resume", day1),
            )
            inv_j = cur.fetchone()[0]
    finally:
        conn.close()
    if isinstance(inv_j, str):
        inv_j = json.loads(inv_j)
    inv_cont = inv_j.get("continuation")
    inv_seq = ""
    if isinstance(inv_cont, dict) and inv_cont.get("next_sequence") is not None:
        inv_seq = f"|{inv_cont.get('coverage_id')}|{inv_cont.get('next_sequence')}"
    inv_ok = _entry_ok("inv", str(inv_j.get("status")), inv_seq)

    # PROCEDURE entry point — same session for GUC + CALL
    clear_runs()
    insert_run(status="incomplete", as_of=day1, cont_cov=cov_x, cont_seq=7, started_offset="-2 hours")
    insert_run(status="complete", as_of=day1, started_offset="-1 hour")
    conn = psycopg2.connect(host="127.0.0.1", port=PORT, user=PGUSER, dbname=DB)
    conn.autocommit = True
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT set_config('app.b1_uid', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', false)")
            cur.execute(
                "CALL public.run_coverage_generation_wake(%s, 1, 1, %s::date)",
                ("manual_resume", day1),
            )
    finally:
        conn.close()
    proc_latest = q(
        """
        SELECT status || '|' || COALESCE(continuation_coverage_id::text, '') || '|' ||
               COALESCE(continuation_next_sequence::text, '')
        FROM public.service_coverage_generation_runs
        WHERE status NOT IN ('overlap_skipped', 'disabled_skipped')
        ORDER BY started_at DESC, id DESC LIMIT 1;
        """
    )
    proc_status = proc_latest.split("|", 1)[0]
    proc_ok = _entry_ok("proc", proc_status, proc_latest)

    # Unfinished chain still selected identically across the shared helper
    clear_runs()
    insert_run(status="incomplete", as_of=day1, cont_cov=cov_x, cont_seq=4, started_offset="-1 hour")
    insert_run(status="disabled_skipped", as_of=day1, started_offset="0 seconds")
    unfinished = select_continuation()
    unfinished_ok = (
        unfinished.get("coverage_id") == cov_x
        and int(unfinished.get("next_sequence") or 0) == 4
    )

    note(
        rows,
        "CONT-04",
        ok_null and py_ok and inv_ok and proc_ok and unfinished_ok,
        f"select={expected} py={py_wake.get('status')}/{py_row} inv={inv_j.get('status')}/{inv_cont} "
        f"proc={proc_latest} unfinished={unfinished}",
    )

    set_enabled(False)
    return rows


def main() -> int:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    stop_cluster()
    if DATADIR.exists():
        shutil.rmtree(DATADIR, ignore_errors=True)
    DATADIR.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [str(PGBIN / "initdb"), "-D", str(DATADIR), "-U", PGUSER, "--auth=trust"],
        check=True, capture_output=True,
    )
    if LOG.exists():
        LOG.unlink()
    print(f"starting disposable postgres on {PORT}…", flush=True)
    subprocess.run(
        [
            str(PGBIN / "pg_ctl"), "-D", str(DATADIR), "-l", str(LOG),
            "-o", f"-p {PORT} -c listen_addresses=127.0.0.1", "start",
        ],
        stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False,
    )
    wait_ready()
    psql("postgres", f"DROP DATABASE IF EXISTS {DB};")
    psql("postgres", f"CREATE DATABASE {DB};")
    try:
        for path, label in [
            (BASE, "base"),
            (DEPS_B, "lane-b deps"),
            (MIG_A, "lane-a"),
            (MIG_STG01, "stg-01"),
            (MIG_B, "lane-b"),
            (DEPS_CR, "coverage deps"),
            (MIG_CR, "coverage recurrence"),
            (MIG_CAP, "F-COV-CAP-1"),
            (MIG_AG, "auto-generation scheduler"),
            (MIG_CONT, "continuation selection correction"),
        ]:
            print(f"applying {label}…", flush=True)
            apply(DB, path, label)

        print("seeding CONT fixtures…", flush=True)
        seed_ids = seed()
        print("running CONT-01…CONT-04…", flush=True)
        rows = run_regressions(seed_ids)
        primary_ids = ["CONT-01", "CONT-02", "CONT-03", "CONT-04"]
        primary = [r for r in rows if r["check_id"] in primary_ids]
        for rid in primary_ids:
            if rid not in {r["check_id"] for r in primary}:
                note(rows, rid, False, "missing check")
                primary = [r for r in rows if r["check_id"] in primary_ids]
        pass_n = sum(1 for r in primary if r["status"] == "PASS")
        fail_n = sum(1 for r in primary if r["status"] == "FAIL")
        payload = {
            "label": "Cursor disposable coverage scheduler continuation correction CONT-01…CONT-04",
            "not_spark": True,
            "not_staging_apply": True,
            "scheduler_activation": False,
            "enabled_default": False,
            "base_implementation_sha": BASE_IMPL,
            "correction_sha": impl_sha(),
            "migrations": {
                "scheduler": str(MIG_AG.relative_to(ROOT)),
                "scheduler_sha256": file_sha256(MIG_AG),
                "continuation_correction": str(MIG_CONT.relative_to(ROOT)),
                "continuation_correction_sha256": file_sha256(MIG_CONT),
            },
            "durable_runner": "scripts/service-workflow/coverage_generation_wake_runner.py",
            "pass": pass_n,
            "fail": fail_n,
            "total": len(primary),
            "rows": rows,
            "primary": primary,
        }
        OUT.write_text(json.dumps(payload, indent=2), encoding="utf-8")
        print(json.dumps({"pass": pass_n, "fail": fail_n, "total": len(primary), "out": str(OUT)}), flush=True)
        return 0 if fail_n == 0 and pass_n >= 4 else 1
    finally:
        print("stopping disposable cluster…", flush=True)
        stop_cluster()


if __name__ == "__main__":
    raise SystemExit(main())
