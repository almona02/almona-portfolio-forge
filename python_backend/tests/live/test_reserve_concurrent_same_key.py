"""Live two-thread same-key reserve. Directory is excluded from default pytest.

Run:
  python scripts/probe_concurrent_reserve.py
  cd python_backend && python -m pytest tests/live/test_reserve_concurrent_same_key.py -q
"""

from __future__ import annotations

import runpy
from pathlib import Path

import pytest

PROBE = Path(__file__).resolve().parents[3] / "scripts" / "probe_concurrent_reserve.py"


def test_two_concurrent_same_key_reserves_once():
    ns = runpy.run_path(str(PROBE), run_name="__probe__")
    main = ns.get("main")
    if not callable(main):
        pytest.fail("probe main() missing")
    try:
        code = main()
    except SystemExit as exc:
        code = exc.code if isinstance(exc.code, int) else 1
    if code == 1:
        pytest.fail(
            "BLOCKED: concurrent reserve probe missing user-scoped env "
            "(SUPABASE_URL, SUPABASE_ANON_KEY, RESERVE_USER_JWT, RESERVE_PROFILE_ID). "
            "Do not use service_role. Inject in the runner environment, never commit."
        )
    if code != 0:
        pytest.fail(f"concurrent reserve probe failed with exit {code}")
