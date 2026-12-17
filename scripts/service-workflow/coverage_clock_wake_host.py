#!/usr/bin/env python3
"""
Thin clock-triggered wake host (proposal tip 16e18496 §3).

Forces trigger=scheduled and reuses the durable runner
(coverage_generation_wake_runner.py) — same lock, ledger, continuation, and
generate_slice path. Does not enable the scheduler. Does not install cron.

Typical cron / one-shot (after settings batch×slices are 50×20):

  python coverage_clock_wake_host.py --dsn "$DATABASE_URL"

Optional as_of for authorized one-shot verification (Cairo civil date).
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
from coverage_generation_wake_runner import run_wake  # noqa: E402


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--dsn", default=os.environ.get("AG_WAKE_DSN", ""))
    p.add_argument("--host", default="127.0.0.1")
    p.add_argument("--port", default="55461")
    p.add_argument("--user", default="postgres")
    p.add_argument("--dbname", default="routines_coverage_scheduler")
    p.add_argument("--as-of", default=None, help="Cairo civil date override for one-shot verification")
    p.add_argument(
        "--max-slices",
        type=int,
        default=None,
        help="Override settings max_slices (default: settings / 20)",
    )
    p.add_argument(
        "--batch-limit",
        type=int,
        default=None,
        help="Override settings batch_limit (default: settings / 50)",
    )
    args = p.parse_args(argv)
    dsn = args.dsn or f"host={args.host} port={args.port} user={args.user} dbname={args.dbname}"
    out = run_wake(
        dsn,
        trigger="scheduled",
        as_of=args.as_of,
        max_slices=args.max_slices,
        batch_limit=args.batch_limit,
    )
    out = dict(out)
    out["path"] = "clock_host_durable"
    out["host_trigger"] = "scheduled"
    print(json.dumps(out))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
