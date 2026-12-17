#!/usr/bin/env python3
"""
Supported durable coverage auto-generation wake (B-SCHED-1).

This is the only path that commits after run-open / each slice / terminal so
crash successors can recover. SQL `run_coverage_generation_wake` and
`invoke_coverage_generation_wake` share the same lock, ledger, and continuation
selection rule but do **not** provide this per-slice durability.

Continuation: `admin_private.coverage_scheduler_last_continuation()` — resume
only when the latest relevant ledger run is still unfinished; after `complete`,
wakes are cursor-free (older incompletes never revive consumed cursors).
`overlap_skipped` / `disabled_skipped` are skipped when selecting.

Local/cron only. Does not enable the scheduler. Stop after isolated fixture tests.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from typing import Any

import psycopg2
import psycopg2.extensions

LOCK_K1 = 872014031
LOCK_K2 = 20261121


def connect(dsn: str) -> psycopg2.extensions.connection:
    conn = psycopg2.connect(dsn)
    conn.autocommit = True
    return conn


def _fetch_settings(cur) -> dict[str, Any]:
    cur.execute(
        """
        SELECT enabled, execution_actor_id, batch_limit, max_slices_per_wake
        FROM public.service_coverage_scheduler_settings WHERE id
        """
    )
    row = cur.fetchone()
    return {
        "enabled": row[0],
        "execution_actor_id": row[1],
        "batch_limit": row[2],
        "max_slices_per_wake": row[3],
    }


def _latest_run(cur) -> dict[str, Any]:
    cur.execute(
        """
        SELECT jsonb_build_object(
          'run_id', id,
          'status', status,
          'created', created,
          'skipped', skipped,
          'failed', failed,
          'processed', processed,
          'slice_count', slice_count,
          'continuation_coverage_id', continuation_coverage_id,
          'continuation_next_sequence', continuation_next_sequence,
          'recovery_reason', recovery_reason,
          'as_of', as_of,
          'trigger', trigger
        )
        FROM public.service_coverage_generation_runs
        ORDER BY started_at DESC
        LIMIT 1
        """
    )
    row = cur.fetchone()
    return row[0] if row else {}


def run_wake(
    dsn: str,
    *,
    trigger: str = "scheduled",
    as_of: str | None = None,
    max_slices: int | None = None,
    batch_limit: int | None = None,
    actor_uid: str = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1",
    crash_after_open: bool = False,
    crash_after_slices: int | None = None,
    force_fail: str | None = None,
) -> dict[str, Any]:
    conn = connect(dsn)
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT set_config('app.b1_uid', %s, false)", (actor_uid,))
            if force_fail:
                cur.execute("SELECT set_config('app.coverage_force_fail', %s, false)", (force_fail,))
            else:
                cur.execute("SELECT set_config('app.coverage_force_fail', '', false)")

            settings = _fetch_settings(cur)
            cur.execute("SELECT COALESCE(%s::date, admin_private.cairo_today())", (as_of,))
            as_of_date = cur.fetchone()[0]
            max_slices = max_slices or settings["max_slices_per_wake"]
            batch_limit = batch_limit or settings["batch_limit"]
            exec_actor = settings["execution_actor_id"]

            if not settings["enabled"]:
                cur.execute(
                    """
                    INSERT INTO public.service_coverage_generation_runs (
                      as_of, trigger, status, finished_at, actor_id, details
                    ) VALUES (
                      %s, %s, 'disabled_skipped', now(), %s,
                      jsonb_build_object('reason', 'scheduler_disabled', 'path', 'python_runner')
                    )
                    """,
                    (as_of_date, trigger, exec_actor),
                )
                return _latest_run(cur)

            if exec_actor is None:
                raise RuntimeError("coverage_scheduler_actor_missing")

            cur.execute("SELECT pg_try_advisory_lock(%s, %s)", (LOCK_K1, LOCK_K2))
            locked = cur.fetchone()[0]
            if not locked:
                cur.execute(
                    """
                    INSERT INTO public.service_coverage_generation_runs (
                      as_of, trigger, status, finished_at, actor_id, details
                    ) VALUES (
                      %s, %s, 'overlap_skipped', now(), %s,
                      jsonb_build_object('reason', 'advisory_lock_held', 'path', 'python_runner')
                    )
                    """,
                    (as_of_date, trigger, exec_actor),
                )
                return _latest_run(cur)

            try:
                cur.execute(
                    """
                    UPDATE public.service_coverage_generation_runs
                    SET status = 'failed',
                        finished_at = now(),
                        recovery_reason = 'recovered_stale_running',
                        error_summary = COALESCE(error_summary, 'abandoned running run recovered by successor')
                    WHERE status = 'running'
                    """
                )

                cur.execute("SELECT admin_private.coverage_scheduler_last_continuation()")
                cont = cur.fetchone()[0] or {}
                if trigger == "manual_full":
                    cont = {"coverage_id": None, "next_sequence": None}
                cur.execute(
                    """
                    SELECT admin_private.coverage_scheduler_resolve_continuation(
                      %s, %s::uuid, %s::integer
                    )
                    """,
                    (
                        trigger,
                        cont.get("coverage_id"),
                        cont.get("next_sequence"),
                    ),
                )
                cont = cur.fetchone()[0]
                discarded = bool(cont.get("discarded"))
                cont_cov = cont.get("coverage_id")
                cont_seq = cont.get("next_sequence")

                cur.execute(
                    """
                    INSERT INTO public.service_coverage_generation_runs (
                      as_of, trigger, status, actor_id,
                      continuation_coverage_id, continuation_next_sequence, details
                    ) VALUES (
                      %s, %s, 'running', %s, %s, %s,
                      jsonb_build_object('cursor_discarded', %s, 'path', 'python_runner')
                    ) RETURNING id
                    """,
                    (as_of_date, trigger, exec_actor, cont_cov, cont_seq, discarded),
                )
                run_id = cur.fetchone()[0]

                if crash_after_open:
                    # Real process crash after durable run-open (lock released by session death).
                    os._exit(99)

                created = skipped = failed = processed = slice_n = 0
                while slice_n < max_slices:
                    cur.execute("SELECT enabled FROM public.service_coverage_scheduler_settings WHERE id")
                    if not cur.fetchone()[0]:
                        cur.execute(
                            """
                            UPDATE public.service_coverage_generation_runs
                            SET status = 'incomplete', finished_at = now(),
                                created=%s, skipped=%s, failed=%s, processed=%s, slice_count=%s,
                                continuation_coverage_id=%s, continuation_next_sequence=%s,
                                error_summary='disabled_mid_run'
                            WHERE id=%s
                            """,
                            (created, skipped, failed, processed, slice_n, cont_cov, cont_seq, run_id),
                        )
                        break

                    cur.execute(
                        """
                        SELECT admin_private.coverage_scheduler_generate_slice(
                          %s::date, %s::uuid, %s, %s::uuid, %s::integer
                        )
                        """,
                        (as_of_date, exec_actor, batch_limit, cont_cov, cont_seq),
                    )
                    slice_payload = cur.fetchone()[0]
                    slice_n += 1
                    created += int(slice_payload.get("created") or 0)
                    skipped += int(slice_payload.get("skipped") or 0)
                    failed += int(slice_payload.get("failed") or 0)
                    processed += int(slice_payload.get("processed") or 0)
                    status = slice_payload.get("status") or "complete"
                    cont_obj = slice_payload.get("continuation")
                    if status == "incomplete" and cont_obj:
                        cont_cov = cont_obj.get("coverage_id")
                        cont_seq = cont_obj.get("next_sequence")
                    else:
                        cont_cov = None
                        cont_seq = None

                    cur.execute(
                        """
                        UPDATE public.service_coverage_generation_runs
                        SET created=%s, skipped=%s, failed=%s, processed=%s, slice_count=%s,
                            continuation_coverage_id=%s, continuation_next_sequence=%s
                        WHERE id=%s
                        """,
                        (created, skipped, failed, processed, slice_n, cont_cov, cont_seq, run_id),
                    )

                    if crash_after_slices is not None and slice_n >= crash_after_slices:
                        os._exit(98)

                    if status != "incomplete":
                        break

                terminal = "incomplete" if cont_cov is not None else "complete"
                cur.execute(
                    """
                    UPDATE public.service_coverage_generation_runs
                    SET status=%s, finished_at=now(),
                        created=%s, skipped=%s, failed=%s, processed=%s, slice_count=%s,
                        continuation_coverage_id=%s, continuation_next_sequence=%s
                    WHERE id=%s AND status = 'running'
                    """,
                    (terminal, created, skipped, failed, processed, slice_n, cont_cov, cont_seq, run_id),
                )
            finally:
                cur.execute("SELECT pg_advisory_unlock(%s, %s)", (LOCK_K1, LOCK_K2))

            return _latest_run(cur)
    finally:
        conn.close()


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--dsn", default=os.environ.get("AG_WAKE_DSN", ""))
    p.add_argument("--host", default="127.0.0.1")
    p.add_argument("--port", default="55461")
    p.add_argument("--user", default="postgres")
    p.add_argument("--dbname", default="routines_coverage_scheduler")
    p.add_argument("--trigger", default="scheduled", choices=["scheduled", "manual_resume", "manual_full"])
    p.add_argument("--as-of", default=None)
    p.add_argument("--max-slices", type=int, default=None)
    p.add_argument("--batch-limit", type=int, default=None)
    p.add_argument("--crash-after-open", action="store_true")
    p.add_argument("--crash-after-slices", type=int, default=None)
    p.add_argument("--force-fail", default=None)
    args = p.parse_args(argv)
    dsn = args.dsn or f"host={args.host} port={args.port} user={args.user} dbname={args.dbname}"
    out = run_wake(
        dsn,
        trigger=args.trigger,
        as_of=args.as_of,
        max_slices=args.max_slices,
        batch_limit=args.batch_limit,
        crash_after_open=args.crash_after_open,
        crash_after_slices=args.crash_after_slices,
        force_fail=args.force_fail,
    )
    print(json.dumps(out))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
