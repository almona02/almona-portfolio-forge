"""
AS-001R-FIX G-8: ERP dispatch authorization.

Verifies that /quotes/dispatch-erp requires authentication, restricts the
dispatch action to admin/sales_rep/support profiles, enforces quote
ownership (server-side row, not the client body), and that every rejected
request enqueues NO Celery ERP dispatch task.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent))

import pytest  # noqa: E402
from fastapi import FastAPI  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from apis.v2.deps import get_supabase_user  # noqa: E402
from apis.v2.quotes import router  # noqa: E402


class FakeQuery:
    def __init__(self, rows):
        self._rows = rows

    def select(self, *_cols):
        return self

    def eq(self, _col, _value):
        return self

    def order(self, *_args, **_kwargs):
        return self

    def limit(self, *_args, **_kwargs):
        return self

    def execute(self):
        return type("Resp", (), {"data": self._rows})()


class FakeClient:
    def __init__(self, role, quote_owner_id=None):
        self.role = role
        self.quote_owner_id = quote_owner_id

    def table(self, name):
        if name == "profiles":
            return FakeQuery([{"id": "user", "role": self.role}] if self.role else [])
        if name == "quotes":
            return FakeQuery([{"id": "q1", "quote_number": "Q-1", "user_id": self.quote_owner_id}])
        return FakeQuery([])


class FakeTask:
    def __init__(self):
        self.calls = []

    def delay(self, *args, **kwargs):
        self.calls.append((args, kwargs))
        return type("Task", (), {"id": "task-1"})()


@pytest.fixture
def harness(monkeypatch):
    application = FastAPI()
    application.include_router(router, prefix="/api/v2")
    task = FakeTask()
    monkeypatch.setattr("apis.v2.quotes.dispatch_invoice_task", task)
    return application, task


def _override(application, role, quote_owner_id=None):
    fake = FakeClient(role=role, quote_owner_id=quote_owner_id)
    application.dependency_overrides[get_supabase_user] = (
        lambda: {"id": "user", "token": "t", "client": fake}
    )
    return fake


def _payload(quote_id=None):
    data = {"id": quote_id} if quote_id else {"quote_number": "Q-9"}
    return {
        "quote_data": data,
        "ai_costing": {},
        "compliance_data": {},
        "idempotency_key": "k1",
        "backend_type": "sap",
    }


def test_dispatch_requires_authentication(harness):
    application, task = harness
    application.dependency_overrides.pop(get_supabase_user, None)
    resp = TestClient(application).post("/api/v2/quotes/dispatch-erp", json=_payload())
    assert resp.status_code == 401
    assert task.calls == []


@pytest.mark.parametrize("role", ["customer", "technician", None])
def test_dispatch_denies_non_sales_staff(harness, role):
    application, task = harness
    _override(application, role=role)
    resp = TestClient(application).post("/api/v2/quotes/dispatch-erp", json=_payload())
    assert resp.status_code == 403
    assert task.calls == []


@pytest.mark.parametrize("role", ["sales_rep", "support", "admin"])
def test_dispatch_allows_staff_without_quote_id(harness, role):
    application, task = harness
    _override(application, role=role)
    resp = TestClient(application).post("/api/v2/quotes/dispatch-erp", json=_payload())
    assert resp.status_code == 202
    assert len(task.calls) == 1


def test_dispatch_uses_server_side_quote_row(harness):
    application, task = harness
    _override(application, role="sales_rep", quote_owner_id="user")
    resp = TestClient(application).post("/api/v2/quotes/dispatch-erp", json=_payload(quote_id="q1"))
    assert resp.status_code == 202
    # Server-side row is authoritative, not the raw client body.
    assert task.calls[0][0][0]["quote_number"] == "Q-1"
    assert task.calls[0][0][0]["user_id"] == "user"


def test_dispatch_denies_foreign_quote_for_non_admin(harness):
    application, task = harness
    _override(application, role="sales_rep", quote_owner_id="other-user")
    resp = TestClient(application).post("/api/v2/quotes/dispatch-erp", json=_payload(quote_id="q1"))
    assert resp.status_code == 403
    assert task.calls == []


def test_dispatch_allows_admin_for_any_quote(harness):
    application, task = harness
    _override(application, role="admin", quote_owner_id="other-user")
    resp = TestClient(application).post("/api/v2/quotes/dispatch-erp", json=_payload(quote_id="q1"))
    assert resp.status_code == 202
    assert len(task.calls) == 1


def test_dispatch_missing_quote_returns_404(harness):
    application, task = harness

    class EmptyQuotesClient(FakeClient):
        def table(self, name):
            if name == "quotes":
                return FakeQuery([])
            return super().table(name)

    application.dependency_overrides[get_supabase_user] = (
        lambda: {"id": "user", "token": "t", "client": EmptyQuotesClient(role="sales_rep")}
    )
    resp = TestClient(application).post("/api/v2/quotes/dispatch-erp", json=_payload(quote_id="missing"))
    assert resp.status_code == 404
    assert task.calls == []
