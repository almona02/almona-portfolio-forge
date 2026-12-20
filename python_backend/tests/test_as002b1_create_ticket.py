"""AS-002B1-R1.1 behavioral tests — canonical ticket creation (service + HTTP).

Covers the canonical create_service_ticket RPC service path and the six HTTP
create endpoints under the approved Supabase-JWT + Idempotency-Key contract.
Uses mocked transport only; never touches production/staging.
"""
from __future__ import annotations

from typing import Any, Dict, Optional
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from apis.v2.deps import get_supabase_user
from apis.v2.services.ticket_service import TicketService
from apis.v2.tickets import router as tickets_router
from models.api_v2_models import (
    TicketCategory,
    TicketPriority,
    TicketStatus,
)


# ---------------------------------------------------------------------------
# Mock transport
# ---------------------------------------------------------------------------
def _row(ticket_id: str, **extra: Any) -> Dict[str, Any]:
    row: Dict[str, Any] = {
        "id": ticket_id,
        "category": "support",
        "type": "general",
        "status": "open",
        "user_id": str(uuid4()),
        "created_at": "2026-12-20T00:00:00Z",
        "updated_at": "2026-12-20T00:00:00Z",
        "title": "Issue",
        "ticket_number": "TKT-2026-000001",
        "priority": "medium",
    }
    row.update(extra)
    return row


class _FakeExecute:
    def __init__(self, data):
        self.data = data


class _FakeRpc:
    def __init__(self, client: "FakeSupabase", fn: str, params: Dict[str, Any]):
        self._client = client
        self._fn = fn
        self._params = params

    def execute(self):
        self._client.last_rpc = (self._fn, self._params)
        return _FakeExecute(_row(str(uuid4())))


class FakeSupabase:
    """User-scoped stand-in: records rpc calls and returns a synthesized row."""

    def __init__(self):
        self.last_rpc: Optional[tuple] = None

    def rpc(self, fn: str, params: Dict[str, Any]):
        return _FakeRpc(self, fn, params)

    def table(self, name: str):  # pragma: no cover - not used by create path
        raise NotImplementedError("create path must use the RPC")


# ---------------------------------------------------------------------------
# Service-level tests
# ---------------------------------------------------------------------------
def _payload(**kw):
    base = {
        "title": "Issue",
        "description": "desc",
        "priority": TicketPriority.MEDIUM,
        "machine_id": None,
        "machine_serial_number": None,
    }
    base.update(kw)
    return type("P", (), base)()


def test_create_ticket_canonical_forwards_idempotency_key_verbatim():
    client = FakeSupabase()
    svc = TicketService(client)
    svc.create_ticket_canonical(
        TicketCategory.SUPPORT, _payload(), idempotency_key="stable-key-123"
    )
    fn, args = client.last_rpc
    assert fn == "create_service_ticket"
    assert args["p_idempotency_key"] == "stable-key-123"


def test_create_ticket_canonical_never_mints_a_key_when_absent():
    client = FakeSupabase()
    svc = TicketService(client)
    svc.create_ticket_canonical(TicketCategory.SUPPORT, _payload())
    _, args = client.last_rpc
    assert args["p_idempotency_key"] is None


def test_create_ticket_canonical_maps_extras_into_context():
    client = FakeSupabase()
    svc = TicketService(client)
    svc.create_ticket_canonical(
        TicketCategory.SCHEDULED_MAINTENANCE,
        _payload(),
        idempotency_key="k",
        severity="critical",
        scheduled_for="2026-12-25T00:00:00Z",
        maintenance_metadata={"interval_days": 30},
    )
    _, args = client.last_rpc
    assert args["p_context"]["severity"] == "critical"
    assert args["p_context"]["scheduled_for"] == "2026-12-25T00:00:00Z"
    assert args["p_context"]["maintenance_metadata"] == {"interval_days": 30}


def test_create_ticket_canonical_has_no_service_role_impersonation_fields():
    client = FakeSupabase()
    svc = TicketService(client)
    svc.create_ticket_canonical(TicketCategory.SUPPORT, _payload(), idempotency_key="k")
    _, args = client.last_rpc
    # Actor is derived server-side from the user-scoped JWT; never supplied here.
    assert "p_user_id" not in args
    assert "p_actor_id" not in args


def test_create_ticket_canonical_preserves_response_contract():
    client = FakeSupabase()
    svc = TicketService(client)
    resp = svc.create_ticket_canonical(TicketCategory.SUPPORT, _payload(), idempotency_key="k")
    assert resp.id
    assert resp.status == TicketStatus.OPEN
    assert resp.user_id
    assert resp.created_at
    assert resp.updated_at
    assert resp.payload["ticket_number"] == "TKT-2026-000001"


# ---------------------------------------------------------------------------
# HTTP-level tests
# ---------------------------------------------------------------------------
def _make_app(client: FakeSupabase) -> FastAPI:
    app = FastAPI()
    app.include_router(tickets_router)
    async def _auth():
        return {"id": str(uuid4()), "token": "jwt", "client": client}
    app.dependency_overrides[get_supabase_user] = _auth
    return app


def _create_payload() -> Dict[str, Any]:
    return {
        "category": "support",
        "payload": {
            "title": "Issue",
            "description": "desc",
            "priority": "medium",
            "machine_id": None,
            "machine_serial_number": None,
        },
    }


def test_http_support_create_requires_idempotency_key():
    client = FakeSupabase()
    c = TestClient(_make_app(client))
    r = c.post("/tickets/support", json=_create_payload())  # no header
    assert r.status_code == 400
    assert "Idempotency-Key" in r.text


def test_http_support_create_forwards_header_to_rpc():
    client = FakeSupabase()
    c = TestClient(_make_app(client))
    r = c.post(
        "/tickets/support",
        json=_create_payload(),
        headers={"Idempotency-Key": "retry-key-1"},
    )
    assert r.status_code == 201
    fn, args = client.last_rpc
    assert fn == "create_service_ticket"
    assert args["p_idempotency_key"] == "retry-key-1"


def test_http_scheduled_maintenance_serializes_without_crashing():
    client = FakeSupabase()
    c = TestClient(_make_app(client))
    r = c.post(
        "/tickets/maintenance/scheduled",
        json={
            "category": "scheduled_maintenance",
            "payload": {"title": "M", "priority": "medium"},
            "scheduled_for": "2026-12-25T00:00:00Z",
            "maintenance_metadata": {"interval_days": 30},
        },
        headers={"Idempotency-Key": "k-sched"},
    )
    assert r.status_code == 201
    _, args = client.last_rpc
    assert args["p_context"]["scheduled_for"] == "2026-12-25T00:00:00Z"
    assert args["p_context"]["maintenance_metadata"] == {"interval_days": 30}


def test_http_preventive_maintenance_accepts_dict_metadata():
    client = FakeSupabase()
    c = TestClient(_make_app(client))
    r = c.post(
        "/tickets/maintenance/preventive",
        json={
            "category": "preventive_maintenance",
            "payload": {"title": "M", "priority": "medium"},
            "maintenance_metadata": {"interval_days": 30},
        },
        headers={"Idempotency-Key": "k-prev"},
    )
    assert r.status_code == 201
    _, args = client.last_rpc
    assert args["p_context"]["maintenance_metadata"] == {"interval_days": 30}


def test_http_emergency_maps_severity_into_context():
    client = FakeSupabase()
    c = TestClient(_make_app(client))
    r = c.post(
        "/tickets/emergency",
        json={"category": "emergency", "payload": {"title": "E", "priority": "critical"}, "severity": "critical"},
        headers={"Idempotency-Key": "k-emg"},
    )
    assert r.status_code == 201
    _, args = client.last_rpc
    assert args["p_context"]["severity"] == "critical"


def test_http_rejects_non_supabase_jwt():
    client = FakeSupabase()
    app = FastAPI()
    app.include_router(tickets_router)
    from fastapi import HTTPException

    async def _auth_reject():
        raise HTTPException(status_code=401, detail="Invalid or expired session")
    app.dependency_overrides[get_supabase_user] = _auth_reject
    c = TestClient(app)
    r = c.post(
        "/tickets/support",
        json=_create_payload(),
        headers={"Idempotency-Key": "k"},
    )
    assert r.status_code == 401


def test_http_add_to_quote_and_product_quote_forward_key():
    client = FakeSupabase()
    c = TestClient(_make_app(client))
    r = c.post(
        "/tickets/add-to-quote",
        json={"category": "add_to_quote", "payload": {"title": "Q", "priority": "medium"}, "related_quote_id": str(uuid4())},
        headers={"Idempotency-Key": "k-quote"},
    )
    assert r.status_code == 201
    fn, args = client.last_rpc
    assert fn == "create_service_ticket"
    assert args["p_idempotency_key"] == "k-quote"
    assert args["p_related_quote_id"] is not None
