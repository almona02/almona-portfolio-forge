"""Local HTTP qualification of the registered v2 router and real bearer dependency."""
from datetime import datetime, timedelta, timezone
from uuid import UUID, uuid4

import jwt
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from apis.v2 import deps
from apis.v2.tickets import router
from services.unified_ticket_service import UnifiedTicketService
from tests.test_ticket_access_scope import FakeClient, _seed_ticket


@pytest.fixture
def service_api(monkeypatch):
    signing_key = "local-as001v-fixture-signing-key-only"
    monkeypatch.setattr(deps.settings, "JWT_SECRET_KEY", signing_key)
    db = FakeClient()
    users = {
        name: str(uuid4()) for name in (
            "owner", "unrelated", "sales", "assigned", "unassigned", "support", "admin",
        )
    }
    roles = ("customer", "customer", "sales_rep", "technician", "technician", "support", "admin")
    db.store["profiles"] = [{"id": uid, "role": role} for uid, role in zip(users.values(), roles)]
    ticket = _seed_ticket(db.store, user_id=users["owner"], assigned_to=users["assigned"])
    db.store["ticket_messages"] = [
        {"id": str(uuid4()), "ticket_id": ticket["id"], "message": "Customer update", "message_type": "message"},
        {"id": str(uuid4()), "ticket_id": ticket["id"], "message": "Staff update", "is_internal_note": True},
    ]

    app = FastAPI()
    app.include_router(router, prefix="/api/v2")
    app.dependency_overrides[deps.get_supabase] = lambda: db

    def authenticate(name):
        claims = {"sub": users[name], "type": "access",
                  "exp": datetime.now(timezone.utc) + timedelta(minutes=2)}
        return {"Authorization": f"Bearer {jwt.encode(claims, signing_key, algorithm='HS256')}"}

    with TestClient(app) as client:
        yield client, "/api/v2/tickets", ticket["id"], authenticate, db, users


@pytest.mark.parametrize(("actor", "status", "visible"), [
    (None, 401, []),
    ("unrelated", 404, []),
    ("owner", 200, ["Customer update"]),
    ("sales", 404, []),
    ("assigned", 200, ["Customer update", "Staff update"]),
    ("unassigned", 404, []),
    ("support", 200, ["Customer update", "Staff update"]),
    ("admin", 200, ["Customer update", "Staff update"]),
])
def test_message_read_boundary(service_api, actor, status, visible):
    client, base, ticket, authenticate, _, _ = service_api
    headers = {} if actor is None else authenticate(actor)
    response = client.get(f"{base}/{ticket}/messages", headers=headers)
    assert response.status_code == status
    if status == 200:
        assert [row["message"] for row in response.json()] == visible


@pytest.mark.parametrize(("actor", "status"), [(None, 401), ("unrelated", 404), ("owner", 200), ("assigned", 200)])
def test_message_post_is_scoped(service_api, actor, status):
    client, base, ticket, authenticate, db, users = service_api
    headers = {} if actor is None else authenticate(actor)
    response = client.post(f"{base}/{ticket}/messages", headers=headers, json={"message": "Status update"})
    assert response.status_code == status
    if status == 200:
        assert db.store["ticket_messages"][-1]["author_id"] == users[actor]
    else:
        assert len(db.store["ticket_messages"]) == 2


def test_ticket_intake_binds_authenticated_owner(service_api):
    client, base, _, authenticate, db, users = service_api
    payload = {"category": "support", "payload": {"title": "Machine service request", "description": "Synthetic intake"}}
    assert client.post(f"{base}/support", json=payload).status_code == 401
    response = client.post(f"{base}/support", json=payload, headers=authenticate("owner"))
    assert response.status_code == 201
    assert db.store["service_tickets"][-1]["user_id"] == users["owner"]


@pytest.mark.parametrize("classification", [{"is_internal": True}, {"message_type": "internal_note"}])
@pytest.mark.parametrize(("actor", "status"), [
    ("owner", 403), ("unrelated", 404), ("unassigned", 404),
    ("assigned", 200), ("support", 200), ("admin", 200),
])
def test_internal_message_creation_requires_staff(service_api, classification, actor, status):
    client, base, ticket, authenticate, db, users = service_api
    response = client.post(f"{base}/{ticket}/messages", headers=authenticate(actor),
                           json={"message": "Synthetic staff-only note", **classification})
    assert response.status_code == status
    if status == 200:
        assert db.store["ticket_messages"][-1]["author_id"] == users[actor]
        owner_view = client.get(f"{base}/{ticket}/messages", headers=authenticate("owner"))
        assert [row["message"] for row in owner_view.json()] == ["Customer update"]
    else:
        assert len(db.store["ticket_messages"]) == 2


def test_legacy_service_checks_message_scope_before_insert(service_api):
    _, _, ticket, _, db, users = service_api
    service = UnifiedTicketService(db)
    ticket_id = UUID(ticket)
    with pytest.raises(PermissionError):
        service.add_message(ticket_id, UUID(users["unrelated"]), "Synthetic update")
    with pytest.raises(PermissionError):
        service.add_message(ticket_id, UUID(users["owner"]), "Synthetic note", message_type="internal_note")
    assert len(db.store["ticket_messages"]) == 2

    note = service.add_message(ticket_id, UUID(users["assigned"]), "Synthetic note", is_internal=True)
    assert note["is_internal_note"] is True
    assert len(db.store["ticket_messages"]) == 3
