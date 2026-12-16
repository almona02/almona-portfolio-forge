"""Source-contract for reserve_fabricator_material atomicity.

Live two-session concurrency is scripts/probe_concurrent_reserve.py (fail-closed
without a user JWT). This file only greps committed SQL so CI stays green
without mutating stock.
"""

from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RESERVE_SQL = (
    ROOT / "supabase" / "migrations" / "20261212160000_fp029_w2_rework_reserve_invoice_release.sql"
)
TABLE_SQL = (
    ROOT / "supabase" / "migrations" / "20261212150100_fp029_w2_scheduling_persistence.sql"
)


def test_unique_owner_plus_idempotency_key_in_source():
    sql = TABLE_SQL.read_text(encoding="utf-8")
    assert "CREATE TABLE IF NOT EXISTS public.fabricator_material_reservations" in sql
    assert "UNIQUE (owner_user_id, idempotency_key)" in sql


def test_advisory_lock_before_insert_in_authoritative_reserve_rpc():
    sql = RESERVE_SQL.read_text(encoding="utf-8")
    lock_at = sql.find("PERFORM pg_advisory_xact_lock(hashtext('fabricator_material:'")
    insert_at = sql.find("INSERT INTO public.fabricator_material_reservations")
    existing_at = sql.find("SELECT id INTO v_existing")
    assert lock_at >= 0, "pg_advisory_xact_lock missing from reserve_fabricator_material"
    assert 0 <= lock_at < existing_at < insert_at
    assert "IF v_existing IS NOT NULL THEN" in sql
    assert "RETURN v_existing" in sql
