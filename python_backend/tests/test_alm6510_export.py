"""
Tests for ALM 6510 Export All-Or-Nothing Behavior (F02) + fail-closed gate.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent))

from fastapi import FastAPI  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from apis.v2.alm6510_export import INTERMEDIATE_FORMAT, router  # noqa: E402
from apis.v2.deps import get_supabase_user  # noqa: E402
from services.production_export_gate import hash_piece_ledger  # noqa: E402

app = FastAPI()
app.include_router(router, prefix="/api/v2")

URL = "/api/v2/alm6510/generate-mdb"
DETAIL_KEY = "detail"
SETTINGS = {"sawKerfMm": 4.0, "trimCutMm": 2.0}


def _auth_user():
    return {"id": "11111111-1111-1111-1111-111111111111", "token": "t", "client": object()}


app.dependency_overrides[get_supabase_user] = _auth_user
client = TestClient(app)


def _cut(**overrides):
    cut = {
        "id": "frame_top",
        "cutId": "frame_top",
        "length": 1500,
        "angle": 90,
        "componentId": "frame_top",
        "profile": {"name": "Frame 60", "code": "FR60", "material": "aluminum", "id": "FR60"},
    }
    cut.update(overrides)
    return cut


def _bar(cuts, stock=6000):
    placed = sum(float(c["length"]) for c in cuts)
    return {
        "stockLength": stock,
        "waste": stock - placed,
        "usage": placed / stock,
        "profile": {"id": "FR60"},
        "cuts": cuts,
    }


def _payload(cutting_plan, **extra):
    body = {
        "orderNumber": "ORDER-1",
        "customerCode": "C1",
        "customerName": "Customer",
        "cuttingPlan": cutting_plan,
        "profiles": [],
        "project": {"positionNumber": 1},
        "projectId": "22222222-2222-2222-2222-222222222222",
        "positionId": "33333333-3333-3333-3333-333333333333",
        "positionSource": "v2",
        "revision": 1,
        "expectedRevision": 1,
        "artifactRevision": 1,
        "approvedSettings": dict(SETTINGS),
        "requiredPieceIds": [
            c.get("id") or c.get("cutId")
            for bar in cutting_plan
            for c in (
                bar.get("cuts")
                if isinstance(bar, dict) and isinstance(bar.get("cuts"), list)
                else ([bar] if isinstance(bar, dict) else [])
            )
        ],
        "wastePercentage": 12,
        "materialUsage": 80,
    }
    body.update(extra)
    return body


def _stub_release(monkeypatch, payload, **overrides):
    import apis.v2.alm6510_export as mod

    bars = [e for e in payload["cuttingPlan"] if isinstance(e, dict) and "cuts" in e]
    record = {
        "id": "rel-1",
        "bom_hash": "b" * 16,
        "piece_ledger_hash": hash_piece_ledger(
            bars or payload["cuttingPlan"],
            waste_percentage=payload.get("wastePercentage"),
            material_usage=payload.get("materialUsage"),
        ),
        "settings_provenance": {"manufacturingSettingsApproved": dict(SETTINGS)},
    }
    record.update(overrides)
    monkeypatch.setattr(mod, "fetch_active_position_release", lambda *a, **k: record)
    return record


class TestAllOrNothingExport:
    def test_rejects_mixed_valid_and_invalid_cuts(self):
        response = client.post(
            URL, json=_payload([_bar([_cut(), _cut(length=0, id="bad", cutId="bad", componentId="bad")])])
        )
        assert response.status_code == 400
        detail = response.json()[DETAIL_KEY]
        assert "no partial file" in detail or "release gate" in detail
        assert "bad" in detail

    def test_rejects_malformed_entries_instead_of_dropping_them(self):
        response = client.post(URL, json=_payload([_cut(), "not-a-cut", 42]))
        assert response.status_code == 422

    def test_rejects_empty_plan(self):
        response = client.post(URL, json=_payload([]))
        assert response.status_code == 400


class TestBinaryMdbFile:
    FILE_URL = "/api/v2/alm6510/generate-mdb-file"

    def test_unavailable_writer_returns_501_with_guidance(self, monkeypatch):
        import services.alm6510_mdb_writer as writer_module
        from services.alm6510_mdb_writer import MdbUnavailableError

        payload = _payload([_bar([_cut()])])
        _stub_release(monkeypatch, payload)

        def _missing(records, dest, template=None):
            raise MdbUnavailableError("driver-missing", "install the engine")

        monkeypatch.setattr(writer_module, "write_mdb", _missing)
        response = client.post(self.FILE_URL, json=payload)
        assert response.status_code == 501
        assert "Binary MDB export unavailable" in response.json()[DETAIL_KEY]

    def test_success_returns_binary_with_acceptance_header(self, monkeypatch):
        import services.alm6510_mdb_writer as writer_module

        payload = _payload([_bar([_cut(), _cut(id="frame_bot", cutId="frame_bot", componentId="frame_bot")])])
        _stub_release(monkeypatch, payload)

        def _ok(records, dest, template=None):
            dest.write_bytes(b"fake-mdb-bytes")
            return dest

        monkeypatch.setattr(writer_module, "write_mdb", _ok)
        response = client.post(self.FILE_URL, json=payload)
        assert response.status_code == 200
        assert response.headers["X-Export-Format"] == "mdb-binary-jet"
        assert response.content == b"fake-mdb-bytes"

    def test_all_or_nothing_applies_to_binary_too(self, monkeypatch):
        import services.alm6510_mdb_writer as writer_module

        calls = []
        monkeypatch.setattr(writer_module, "write_mdb", lambda *a, **k: calls.append(True))
        response = client.post(
            self.FILE_URL, json=_payload([_bar([_cut(), _cut(length=0)])])
        )
        assert response.status_code == 400
        assert calls == []


class TestEndAnglesFailClosed:
    def test_rejects_cut_with_no_angle(self):
        bad = _cut()
        del bad["angle"]
        response = client.post(URL, json=_payload([_bar([_cut(), bad])]))
        assert response.status_code == 400
        assert "end angle" in response.json()[DETAIL_KEY] or "release gate" in response.json()[DETAIL_KEY]


class TestRevisionGate:
    def test_rejects_revision_mismatch(self):
        payload = _payload([_bar([_cut()])], expectedRevision=5, artifactRevision=4, revision=5)
        response = client.post(URL, json=payload)
        assert response.status_code == 400
        assert "revision" in response.json()[DETAIL_KEY].lower()

    def test_rejects_missing_revision(self):
        payload = _payload([_bar([_cut()])])
        payload["revision"] = None
        payload["expectedRevision"] = None
        payload["artifactRevision"] = None
        response = client.post(URL, json=payload)
        assert response.status_code == 400
        assert "revision" in response.json()[DETAIL_KEY].lower()


class TestFailClosedRelease:
    def test_rejects_inf_and_nan_length(self):
        inf_payload = _payload(
            [{"stockLength": 6000, "waste": 0, "usage": 0, "profile": {"id": "FR60"}, "cuts": [_cut(length="Infinity")]}]
        )
        nan_payload = _payload(
            [{"stockLength": 6000, "waste": 0, "usage": 0, "profile": {"id": "FR60"}, "cuts": [_cut(length="NaN")]}]
        )
        inf_resp = client.post(URL, json=inf_payload)
        nan_resp = client.post(URL, json=nan_payload)
        assert inf_resp.status_code == 400
        assert nan_resp.status_code == 400

    def test_rejects_omitted_settings(self, monkeypatch):
        payload = _payload([_bar([_cut()])])
        payload["approvedSettings"] = None
        _stub_release(monkeypatch, payload)
        response = client.post(URL, json=payload)
        assert response.status_code == 400
        assert "settings" in response.json()[DETAIL_KEY].lower()

    def test_rejects_forged_settings(self, monkeypatch):
        payload = _payload([_bar([_cut()])], approvedSettings={"sawKerfMm": 99, "trimCutMm": 99})
        _stub_release(monkeypatch, payload)
        response = client.post(URL, json=payload)
        assert response.status_code == 400
        assert "settings" in response.json()[DETAIL_KEY].lower()

    def test_rejects_missing_release(self, monkeypatch):
        import apis.v2.alm6510_export as mod

        payload = _payload([_bar([_cut()])])
        monkeypatch.setattr(mod, "fetch_active_position_release", lambda *a, **k: None)
        response = client.post(URL, json=payload)
        assert response.status_code == 403
        assert "release" in response.json()[DETAIL_KEY].lower()

    def test_rejects_hash_mismatch(self, monkeypatch):
        payload = _payload([_bar([_cut()])])
        _stub_release(monkeypatch, payload, piece_ledger_hash="c" * 32)
        response = client.post(URL, json=payload)
        assert response.status_code == 400
        assert "hash" in response.json()[DETAIL_KEY].lower()

    def test_rejects_missing_piece(self):
        payload = _payload([_bar([_cut()])], requiredPieceIds=["frame_top", "frame_bot"])
        response = client.post(URL, json=payload)
        assert response.status_code == 400
        assert "missing" in response.json()[DETAIL_KEY].lower()

    def test_rejects_duplicate_piece(self):
        payload = _payload(
            [_bar([_cut(), _cut()])],
            requiredPieceIds=["frame_top"],
        )
        response = client.post(URL, json=payload)
        assert response.status_code == 400
        assert "duplicate" in response.json()[DETAIL_KEY].lower()

    def test_unauthenticated_401(self):
        app.dependency_overrides.clear()
        try:
            anon = TestClient(app)
            response = anon.post(URL, json=_payload([_bar([_cut()])]))
            assert response.status_code == 401
        finally:
            app.dependency_overrides[get_supabase_user] = _auth_user


class TestIntermediateFormatLabeling:
    def test_valid_export_marks_format_and_controller_readiness(self, monkeypatch):
        payload = _payload(
            [_bar([_cut(), _cut(id="frame_bot", cutId="frame_bot", componentId="frame_bot")])]
        )
        _stub_release(monkeypatch, payload)
        response = client.post(URL, json=payload)
        assert response.status_code == 200
        assert response.headers["X-Export-Format"] == INTERMEDIATE_FORMAT
        assert response.headers["X-MDB-Records"] == "2"
        body = response.json()
        assert body["format"] == INTERMEDIATE_FORMAT
        assert body["controllerReady"] is False
        assert len(body["rows"]) == 2
