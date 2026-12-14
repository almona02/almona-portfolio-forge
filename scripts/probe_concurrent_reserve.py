#!/usr/bin/env python3
"""Concurrent same-idempotency-key reserve probe (user JWT only).

Two threads call public.reserve_fabricator_material with the same key.
Pass: both UUIDs equal AND reservation row count for that key is 1.

  python scripts/probe_concurrent_reserve.py

Required env (never commit values):
  SUPABASE_URL              project URL (staging preferred)
  SUPABASE_ANON_KEY         anon/publishable key (not service_role)
  RESERVE_USER_JWT          user-scoped access token (auth.uid() owner)
  RESERVE_PROFILE_ID        profile_id already in fabricator_profile_stock_availability

Optional:
  RESERVE_METRES            default 1.000
  RESERVE_IDEMPOTENCY_KEY   default probe-concurrent-<pid>-<ts>

Exit 1 BLOCKED when env is missing. Exit 2 on atomicity failure.
Does not create a second reservation path.
"""

from __future__ import annotations

import base64
import json
import os
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

REQUIRED = ("SUPABASE_URL", "SUPABASE_ANON_KEY", "RESERVE_USER_JWT", "RESERVE_PROFILE_ID")


def _fail_blocked(msg: str) -> None:
    print(f"Failed: BLOCKED — {msg}", file=sys.stderr)
    sys.exit(1)


def _rpc(url: str, anon: str, jwt: str, body: dict) -> tuple[int, str]:
    req = urllib.request.Request(
        f"{url.rstrip('/')}/rest/v1/rpc/reserve_fabricator_material",
        data=json.dumps(body).encode("utf-8"),
        method="POST",
        headers={
            "apikey": anon,
            "Authorization": f"Bearer {jwt}",
            "Content-Type": "application/json",
            "Prefer": "return=representation",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return resp.status, resp.read().decode("utf-8")
    except urllib.error.HTTPError as exc:
        return exc.code, exc.read().decode("utf-8", errors="replace")


def _count_rows(url: str, anon: str, jwt: str, key: str) -> tuple[int, str]:
    q = urllib.parse.quote(key, safe="")
    req = urllib.request.Request(
        f"{url.rstrip('/')}/rest/v1/fabricator_material_reservations"
        f"?idempotency_key=eq.{q}&select=id",
        method="GET",
        headers={
            "apikey": anon,
            "Authorization": f"Bearer {jwt}",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return resp.status, resp.read().decode("utf-8")
    except urllib.error.HTTPError as exc:
        return exc.code, exc.read().decode("utf-8", errors="replace")


def main() -> int:
    missing = [name for name in REQUIRED if not os.environ.get(name, "").strip()]
    if missing:
        _fail_blocked(
            "missing "
            + ",".join(missing)
            + ". Inject via shell env or GitHub Actions secrets "
            "(never VITE_*, never service_role). See docs/audits/CONCURRENT_STOCK_RESERVE.md"
        )

    jwt = os.environ["RESERVE_USER_JWT"].strip()
    if jwt.count(".") != 2:
        _fail_blocked("RESERVE_USER_JWT is not a three-part JWT")
    try:
        pad = "=" * (-len(jwt.split(".")[1]) % 4)
        claims = json.loads(base64.urlsafe_b64decode(jwt.split(".")[1] + pad))
        if claims.get("role") == "service_role":
            _fail_blocked("RESERVE_USER_JWT must be a user-scoped token, not service_role")
    except SystemExit:
        raise
    except Exception:
        _fail_blocked("RESERVE_USER_JWT claims could not be decoded")

    url = os.environ["SUPABASE_URL"].strip()
    anon = os.environ["SUPABASE_ANON_KEY"].strip()
    profile = os.environ["RESERVE_PROFILE_ID"].strip()
    metres = float(os.environ.get("RESERVE_METRES", "1"))
    key = os.environ.get(
        "RESERVE_IDEMPOTENCY_KEY",
        f"probe-concurrent-{os.getpid()}-{int(time.time())}",
    )
    if len(key) < 8:
        _fail_blocked("idempotency key must be >= 8 chars")

    body = {
        "p_profile_id": profile,
        "p_metres": metres,
        "p_idempotency_key": key,
        "p_job_id": "probe-concurrent",
    }
    barrier = threading.Barrier(2)

    def call() -> tuple[int, str]:
        barrier.wait(timeout=10)
        return _rpc(url, anon, jwt, body)

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = [f.result() for f in (pool.submit(call), pool.submit(call))]

    print("rpc_status", [r[0] for r in results])
    ids: list[str] = []
    for status, payload in results:
        if status != 200:
            print("rpc_body", payload[:500], file=sys.stderr)
            print("ATOMICITY_UNPROVEN rpc non-200", file=sys.stderr)
            return 2
        ids.append(payload.strip().strip('"'))

    if ids[0] != ids[1]:
        print(f"ATOMICITY_FAIL distinct ids {ids[0]!r} vs {ids[1]!r}", file=sys.stderr)
        return 2

    count_status, count_payload = _count_rows(url, anon, jwt, key)
    if count_status != 200:
        print("count_body", count_payload[:500], file=sys.stderr)
        return 2
    rows = json.loads(count_payload)
    if not isinstance(rows, list) or len(rows) != 1:
        print(f"ATOMICITY_FAIL row count {count_payload}", file=sys.stderr)
        return 2
    print("PASS same id", ids[0], "row_count=1")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
