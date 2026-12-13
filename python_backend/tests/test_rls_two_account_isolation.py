"""
Two authenticated users, never service_role.

Default pytest ignores this file (pytest.ini). The dedicated workflow must run
it; missing env or empty fixtures are FAIL/BLOCKED, not skip.
"""
from __future__ import annotations

import os

import pytest
from postgrest.exceptions import APIError

REQUIRED = (
    "SUPABASE_URL",
    "SUPABASE_ANON_KEY",
    "RLS_USER_A_JWT",
    "RLS_USER_B_JWT",
)


def _require_env() -> dict[str, str]:
    missing = [key for key in REQUIRED if not os.getenv(key)]
    if missing:
        pytest.fail(
            "BLOCKED: two-account RLS proof cannot run without "
            + ", ".join(missing)
            + " (user JWTs, not service_role)"
        )
    anon = os.environ["SUPABASE_ANON_KEY"]
    if "service_role" in anon:
        pytest.fail("BLOCKED: SUPABASE_ANON_KEY looks like a service-role key")
    return {key: os.environ[key] for key in REQUIRED}


def _user_client(url: str, anon: str, jwt: str):
    from supabase import create_client

    client = create_client(url, anon)
    client.postgrest.auth(jwt)
    user = client.auth.get_user(jwt)
    uid = getattr(getattr(user, "user", None), "id", None)
    if not uid:
        pytest.fail("BLOCKED: JWT did not resolve to auth.uid()")
    return client, str(uid)


def test_positions_are_isolated_between_two_users():
    env = _require_env()
    client_a, uid_a = _user_client(
        env["SUPABASE_URL"], env["SUPABASE_ANON_KEY"], env["RLS_USER_A_JWT"]
    )
    client_b, uid_b = _user_client(
        env["SUPABASE_URL"], env["SUPABASE_ANON_KEY"], env["RLS_USER_B_JWT"]
    )
    assert uid_a != uid_b

    rows_a = (
        client_a.table("fabricator_positions")
        .select("id, owner_user_id")
        .execute()
    ).data or []
    rows_b = (
        client_b.table("fabricator_positions")
        .select("id, owner_user_id")
        .execute()
    ).data or []
    if not rows_a:
        pytest.fail("BLOCKED: user A has no fabricator_positions fixtures")
    if not rows_b:
        pytest.fail("BLOCKED: user B has no fabricator_positions fixtures")

    assert all(row["owner_user_id"] == uid_a for row in rows_a)
    assert all(row["owner_user_id"] == uid_b for row in rows_b)

    for row in rows_a:
        seen = (
            client_b.table("fabricator_positions")
            .select("id")
            .eq("id", row["id"])
            .execute()
        )
        assert not seen.data, "user B must not read user A's fabricator_positions row"

    with pytest.raises(APIError) as denied:
        (
            client_b.table("fabricator_positions")
            .insert(
                {
                    "owner_user_id": uid_a,
                    "order_number": "forged",
                    "pos_number": "x",
                    "type": "window",
                    "overall_width_mm": 1000,
                    "overall_height_mm": 1000,
                }
            )
            .execute()
        )
    assert denied.value.code == "42501", "user B must be denied by the access policy"
