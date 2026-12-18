"""
AS-001R-FIX2: /quotes/lookup authorization (carried-forward G-8 slice).

portal_quote_lookup is documented as SECURITY INVOKER applying RLS, so callers
see only their own quotes. The endpoint previously used the service-role client
(bypassing RLS). It now requires an authenticated user and runs the RPC on the
user-scoped client, and restricts the response to QuoteSummary fields.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent))

import pytest  # noqa: E402
from fastapi import FastAPI  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from apis.v2.deps import get_supabase_user  # noqa: E402
from apis.v2.quotes import router  # noqa: E402


class FakeRpcBuilder:
    def __init__(self, data):
        self._data = data

    def execute(self):
        return type("Resp", (), {"data": self._data})()


class FakeClient:
    def __init__(self, rows):
        self._rows = rows
        self.rpc_calls = []

    def rpc(self, name, params):
        self.rpc_calls.append((name, params))
        return FakeRpcBuilder(self._rows)


@pytest.fixture
def harness():
    application = FastAPI()
    application.include_router(router, prefix="/api/v2")
    return application


def test_lookup_requires_authentication(harness):
    application = harness
    application.dependency_overrides.pop(get_supabase_user, None)
    resp = TestClient(application).get("/api/v2/quotes/lookup?q=abc")
    assert resp.status_code == 401


def test_lookup_runs_rpc_on_user_scoped_client(harness):
    application = harness
    fake = FakeClient(rows=[])
    application.dependency_overrides[get_supabase_user] = (
        lambda: {"id": "user", "token": "t", "client": fake}
    )
    resp = TestClient(application).get("/api/v2/quotes/lookup?q=QT-000")
    assert resp.status_code == 200
    assert fake.rpc_calls == [("portal_quote_lookup", {"_query": "QT-000"})]
    assert resp.json() == {"results": [], "count": 0}


def test_lookup_restricts_response_fields(harness):
    application = harness
    fake = FakeClient(rows=[{
        "id": "q1", "quote_number": "QT-000001", "status": "sent",
        "digital_twin_code": "DTC-2026-0001", "portal_reference": "REF-1",
        "total_amount": 1500.0, "created_at": "2026-01-01T00:00:00Z",
        "contact_email": "owner@example.invalid",
        "customer_tax_id": "EG123",
        "contact_phone": "+20 100 000 0000",
    }])
    application.dependency_overrides[get_supabase_user] = (
        lambda: {"id": "user", "token": "t", "client": fake}
    )
    resp = TestClient(application).get("/api/v2/quotes/lookup?q=QT-000")
    assert resp.status_code == 200
    body = resp.json()
    assert body["count"] == 1
    result = body["results"][0]
    assert set(result.keys()) == {
        "id", "quote_number", "status", "digital_twin_code",
        "portal_reference", "total_amount", "created_at",
    }
    assert "contact_email" not in result
    assert "customer_tax_id" not in result
    assert "contact_phone" not in result
