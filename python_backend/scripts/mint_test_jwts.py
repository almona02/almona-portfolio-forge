#!/usr/bin/env python3
"""Mint RLS test-user JWTs from staging account credentials (password grant).

The two-account RLS proof needs live user access tokens, which expire in ~1h.
Storing them as GitHub secrets would go stale; instead this step signs in at
runtime using the test-account credentials (email + password), which do not
expire, and exports the short-lived tokens to the test step.

Reads (env, all required):
  STAGING_SUPABASE_URL           project REST URL, e.g. https://<ref>.supabase.co
  STAGING_SUPABASE_ANON_KEY      anon/publishable key (never service_role)
  STAGING_USER_A_EMAIL / STAGING_USER_A_PASSWORD
  STAGING_USER_B_EMAIL / STAGING_USER_B_PASSWORD

Writes (GITHUB_ENV when present, else stdout as KEY=VALUE):
  RLS_USER_A_JWT, RLS_USER_B_JWT

Exit 1 (BLOCKED) on missing credentials or a failed sign-in. Never prints a
token value.
"""
from __future__ import annotations

import json
import os
import sys
import urllib.error
import urllib.request


def _fail(msg: str) -> None:
    print(f"BLOCKED: {msg}", file=sys.stderr)
    sys.exit(1)


def _sign_in(url: str, anon: str, email: str, password: str) -> str:
    req = urllib.request.Request(
        f"{url.rstrip('/')}/auth/v1/token?grant_type=password",
        data=json.dumps({"email": email, "password": password}).encode("utf-8"),
        method="POST",
        headers={"apikey": anon, "Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        _fail(
            f"sign-in failed for {email} ({exc.code}): "
            + exc.read().decode("utf-8", "replace")[:200]
        )
    token = payload.get("access_token")
    if not token:
        _fail(f"sign-in response missing access_token for {email}")
    return token


def main() -> int:
    url = os.environ.get("STAGING_SUPABASE_URL", "").strip()
    anon = os.environ.get("STAGING_SUPABASE_ANON_KEY", "").strip()
    if not url or not anon:
        _fail("STAGING_SUPABASE_URL and STAGING_SUPABASE_ANON_KEY are required")
    if "service_role" in anon:
        _fail("STAGING_SUPABASE_ANON_KEY must be an anon/publishable key, not service_role")

    pairs = (
        ("STAGING_USER_A_EMAIL", "STAGING_USER_A_PASSWORD", "RLS_USER_A_JWT"),
        ("STAGING_USER_B_EMAIL", "STAGING_USER_B_PASSWORD", "RLS_USER_B_JWT"),
    )
    tokens: list[tuple[str, str]] = []
    for email_key, password_key, out_key in pairs:
        email = os.environ.get(email_key, "").strip()
        password = os.environ.get(password_key, "")
        if not email or not password:
            _fail(f"{email_key} and {password_key} are required")
        tokens.append((out_key, _sign_in(url, anon, email, password)))

    lines = [f"{key}={value}" for key, value in tokens]
    env_file = os.environ.get("GITHUB_ENV")
    if env_file:
        with open(env_file, "a", encoding="utf-8") as fh:
            fh.write("\n".join(lines) + "\n")
    else:
        for line in lines:
            print(line)
    print(
        f"minted {', '.join(key for key, _ in tokens)} (values not printed)",
        file=sys.stderr,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
