from __future__ import annotations

from typing import Any, Dict
from uuid import UUID, uuid4

from apis.v2.services.ticket_service import TicketService, utcnow_iso
from models.api_v2_models import TicketCategory, TicketPriority, TicketStatus


class DummyTable:
    def __init__(self, name: str, store: Dict[str, list]):
        self.name = name
        self.store = store

    def insert(self, data):
        if isinstance(data, list):
            items = data
        else:
            items = [data]
        # assign id and other fields if not present
        for item in items:
            item.setdefault("id", str(uuid4()))
            # Generate ticket_number if inserting into service_tickets table
            if self.name == "service_tickets" and "ticket_number" not in item:
                from datetime import datetime
                year = datetime.now().year
                # Simple mock ticket number generation
                existing = [row for row in self.store.get(self.name, []) 
                           if row.get("ticket_number", "").startswith(f"TKT-{year}-")]
                next_num = len(existing) + 1
                item["ticket_number"] = f"TKT-{year}-{next_num:06d}"
        self.store.setdefault(self.name, []).extend(items)

        class R:
            def __init__(self, data):
                self.data = data

            def execute(self):
                return self

        return R(items)

    def select(self, *_cols):
        class Q:
            def __init__(self, table: DummyTable):
                self.table = table
                self.filters: Dict[str, Any] = {}

            def eq(self, key, value):
                self.filters[key] = value
                return self

            def order(self, *_args, **_kwargs):
                return self

            def execute(self):
                data = [row for row in self.table.store.get(self.table.name, []) if all(row.get(k) == v for k, v in self.filters.items())]
                class R:
                    def __init__(self, data):
                        self.data = data
                return R(data)

        return Q(self)

    def update(self, update):
        class Q:
            def __init__(self, table: DummyTable, update: Dict[str, Any]):
                self.table = table
                self.update = update
                self.filters: Dict[str, Any] = {}

            def eq(self, key, value):
                self.filters[key] = value
                return self

            def execute(self):
                rows = self.table.store.get(self.table.name, [])
                updated = []
                for row in rows:
                    if all(row.get(k) == v for k, v in self.filters.items()):
                        row.update(self.update)
                        updated.append(row)
                class R:
                    def __init__(self, data):
                        self.data = data
                return R(updated)

        return Q(self, update)


class DummyClient:
    def __init__(self):
        self.store: Dict[str, list] = {}

    def table(self, name: str):
        return DummyTable(name, self.store)

    def rpc(self, fn_name: str, params: Dict[str, Any]):
        class R:
            def __init__(self, client: "DummyClient", fn_name: str, params: Dict[str, Any]):
                self.client = client
                self.fn_name = fn_name
                self.params = params
                self.data = None

            def execute(self):
                tickets = self.client.store.setdefault("service_tickets", [])
                ticket_id = self.params.get("p_ticket_id")
                row = next((t for t in tickets if t.get("id") == ticket_id), None)
                if row is None:
                    self.data = None
                    return self
                if self.fn_name == "govern_ticket_transition":
                    row["status"] = self.params.get("p_to_status")
                    if self.params.get("p_resolution_summary"):
                        row["resolution_summary"] = self.params["p_resolution_summary"]
                    row["updated_at"] = utcnow_iso()
                elif self.fn_name == "govern_ticket_assign":
                    row["assigned_to"] = self.params.get("p_assignee_id")
                    row["assigned_by"] = self.params.get("p_actor_id")
                    row["assigned_at"] = utcnow_iso()
                    if row.get("status") == TicketStatus.OPEN.value:
                        row["status"] = TicketStatus.ASSIGNED.value
                    row["updated_at"] = utcnow_iso()
                elif self.fn_name == "govern_ticket_set_priority":
                    row["priority"] = self.params.get("p_priority")
                    row["updated_at"] = utcnow_iso()
                self.data = row
                return self

        return R(self, fn_name, params)


class DummySupabase:
    def __init__(self):
        self._client = DummyClient()

    def table(self, name: str):
        return self._client.table(name)

    def rpc(self, fn_name: str, params: Dict[str, Any]):
        return self._client.rpc(fn_name, params)


def build_payload():
    return type("P", (), {
        "title": "Issue",
        "description": "Desc",
        "priority": TicketPriority.MEDIUM,
        "machine_id": None,
        "machine_serial_number": None,
    })()


def test_ticket_service_has_no_direct_insert_create():
    supabase = DummySupabase()
    svc = TicketService(supabase)  # type: ignore
    # AS-002B1: the direct-INSERT create_ticket path is retired; creation must
    # go through the canonical user-scoped create_service_ticket RPC.
    assert not hasattr(svc, "create_ticket")
    assert hasattr(svc, "create_ticket_canonical")


def test_ticket_service_update_and_assign():
    supabase = DummySupabase()
    svc = TicketService(supabase)  # type: ignore
    user_id = uuid4()
    ticket_id = uuid4()
    supabase._client.store["service_tickets"] = [{
        "id": str(ticket_id),
        "ticket_number": "TKT-2026-000001",
        "user_id": str(user_id),
        "title": "Issue",
        "description": "Desc",
        "priority": "medium",
        "category": "support",
        "type": "general",
        "status": "open",
        "created_at": utcnow_iso(),
        "updated_at": utcnow_iso(),
    }]

    assigned = svc.assign_ticket(ticket_id, uuid4(), user_id)
    assert assigned is not None
    assert assigned.status == TicketStatus.ASSIGNED

    updated = svc.update_ticket_status(
        ticket_id, TicketStatus.IN_PROGRESS, actor_id=user_id
    )
    assert updated is not None
    assert updated.status == TicketStatus.IN_PROGRESS

    reassigned = svc.assign_ticket(ticket_id, uuid4(), user_id)
    assert reassigned is not None
    assert reassigned.status == TicketStatus.IN_PROGRESS


