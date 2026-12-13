# Concurrent same-key stock reserve — cycle 2

## Mechanism already on main (no second reservation path)

`reserve_fabricator_material` (migration `20261212160000`) takes `pg_advisory_xact_lock` on the profile, returns an existing `(owner_user_id, idempotency_key)` row if present, then inserts. Table `fabricator_material_reservations` (`20261212150100`) has `UNIQUE (owner_user_id, idempotency_key)`. Sequential same-key reuse is covered by `supabase/tests/fabricator_w2_reserve_release_test.sql`.

## Concurrent proof

| Layer | Status | Evidence |
| --- | --- | --- |
| Source lock-before-insert | VERIFIED | `python_backend/tests/test_reserve_source_atomicity.py` |
| Sequential same key | VERIFIED (pgTAP, when applied) | `fabricator_w2_reserve_release_test.sql` |
| Two concurrent same-key HTTP RPCs | UNPROVEN until probe exit 0 | `scripts/probe_concurrent_reserve.py` |

## Probe

```
python scripts/probe_concurrent_reserve.py
```

Secrets (never commit, never `VITE_*`, never service_role):

| Variable | Where to inject | Role |
| --- | --- | --- |
| `SUPABASE_URL` | runner env / GitHub Actions secret | Staging URL preferred (`apnmoevmvihfzcnttctx`) |
| `SUPABASE_ANON_KEY` | runner env | anon/publishable |
| `RESERVE_USER_JWT` | runner env | user access token; `auth.uid()` owns the reservation |
| `RESERVE_PROFILE_ID` | runner env | row already present in `fabricator_profile_stock_availability` |

Default pytest ignores `tests/live/` so CI does not fail-closed on missing secrets. Explicit path:

```
cd python_backend && python -m pytest tests/live/test_reserve_concurrent_same_key.py -q
```

Missing env → exit 1 `Failed: BLOCKED`. Distinct UUIDs or row count ≠ 1 → exit 2.

This cycle did not run the live probe: `RESERVE_USER_JWT` is unset (same class of gap as `RLS_USER_A_JWT` / `RLS_USER_B_JWT`).
