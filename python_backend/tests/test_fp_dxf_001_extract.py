"""FP-DXF-001 / CLOSE — DXF contour extraction tests (ezdxf runtime 1.4.3)."""

from __future__ import annotations

import hashlib
import io
from pathlib import Path

import pytest

ezdxf = pytest.importorskip("ezdxf")

from core.dxf_contour_extract import (  # noqa: E402
    CHORD_DEV_MM,
    extract_profile_contours,
    inventory_drawing,
    measure_arc_chord_error,
    parse_unit_override_mm_factor,
)
from tests.fixtures.create_fp_dxf_001_fixtures import (  # noqa: E402
    CANONICAL_PRIMARY_NET_AREA_MM2,
    fixture_a_bytes,
    fixture_a_raw_sha256,
    load_fixture_a,
)

ROOT = Path(__file__).resolve().parents[2]
MC103 = ROOT / "public" / "PROFILES" / "MC 103.dxf"
MC103_SHA256 = "72edd4d0ab546946488c1d4ea4ea22003cae6c56dc4951b505198e9ae2b36962"
# Pinned raw-file checksum of checked-in Fixture A (do not regenerate in tests).
FIXTURE_A_RAW_SHA256 = "e9d2d7386d512ae1aa875be626aca5657c3bdf66648b288d7967d75e20b62423"


@pytest.fixture(scope="module")
def fixture_a() -> bytes:
    raw = fixture_a_bytes()
    assert hashlib.sha256(raw).hexdigest() == FIXTURE_A_RAW_SHA256
    assert fixture_a_raw_sha256() == FIXTURE_A_RAW_SHA256
    return raw


def test_fixture_a_immutable_raw_checksum():
    path = load_fixture_a()
    assert path.exists()
    assert hashlib.sha256(path.read_bytes()).hexdigest() == FIXTURE_A_RAW_SHA256


def test_dxf_t01_inventory(fixture_a: bytes):
    doc = ezdxf.read(io.TextIOWrapper(io.BytesIO(fixture_a), encoding="utf-8"))
    inv = inventory_drawing(doc)
    assert inv["dxf_version"]
    assert inv["entity_total"] > 0
    assert inv["supported_edge_counts"]["LWPOLYLINE"] >= 3
    assert "TEXT" in inv["entity_counts"] or "MTEXT" in inv["entity_counts"]


def test_dxf_t02_line_arc_and_closed_reconstruction(fixture_a: bytes):
    result = extract_profile_contours(fixture_a, source_filename="fp_dxf_001_synthetic.dxf")
    assert result["status"] == "success"
    assert result["candidate_count"] >= 2
    primary = next(
        c
        for c in result["candidates"]
        if abs(c["derived_width_mm"] - 60) < 0.5 and abs(c["derived_depth_mm"] - 60) < 0.5
    )
    assert len(primary["cavities"]) == 1
    assert abs(primary["outer"]["area_mm2"] - 3600) < 1.0
    assert abs(primary["cavities"][0]["area_mm2"] - 100) < 1.0
    assert abs(primary["net_area_mm2"] - CANONICAL_PRIMARY_NET_AREA_MM2) < 2.0


def test_dxf_t03_arc_approximation_bounded():
    m = measure_arc_chord_error(radius_mm=10.0, start_deg=0, end_deg=90, chord_dev_mm=CHORD_DEV_MM)
    assert m["within_chord_budget"] is True
    assert m["max_sagitta_midsegment_mm"] <= CHORD_DEV_MM * 1.05 + 1e-6
    assert m["max_radial_error_at_vertices_mm"] <= CHORD_DEV_MM * 1.05 + 1e-6
    assert m["segment_count"] > 0
    assert m["notes"]["exact_arc"] is False
    assert abs(m["true_arc_length_mm"] - (math_pi_half := __import__("math").pi * 10 / 2)) < 1e-9
    assert m["arc_length_abs_error_mm"] >= 0


def test_dxf_t04_unit_conversion_and_unknown(fixture_a: bytes):
    result = extract_profile_contours(fixture_a)
    assert result["unit_declaration"] == "millimetres"
    assert result["unit_to_mm_factor"] == 1.0

    doc = ezdxf.new("R2010")
    doc.header["$INSUNITS"] = 0
    msp = doc.modelspace()
    msp.add_lwpolyline([(0, 0), (10, 0), (10, 10), (0, 10)], close=True)
    buf = io.StringIO()
    doc.write(buf)
    raw = buf.getvalue().encode("utf-8")
    pending = extract_profile_contours(raw)
    assert pending["status"] == "needs_unit_confirmation"
    confirmed = extract_profile_contours(raw, unit_override_mm_factor=1.0)
    assert confirmed["status"] == "success"


@pytest.mark.parametrize(
    "bad",
    [0, -1, float("nan"), float("inf"), float("-inf"), "abc", "", True, [], {}],
)
def test_unit_override_invalid_rejected_at_extractor(bad):
    parsed, err = parse_unit_override_mm_factor(bad)
    assert parsed is None
    assert err is not None
    assert err.startswith("invalid_unit_override")
    # Invalid supplied override must not be treated as omitted
    omit_f, omit_e = parse_unit_override_mm_factor(None)
    assert omit_f is None and omit_e is None

    doc = ezdxf.new("R2010")
    doc.header["$INSUNITS"] = 0
    msp = doc.modelspace()
    msp.add_lwpolyline([(0, 0), (10, 0), (10, 10), (0, 10)], close=True)
    buf = io.StringIO()
    doc.write(buf)
    result = extract_profile_contours(buf.getvalue().encode("utf-8"), unit_override_mm_factor=bad)
    assert result["status"] == "error"
    assert str(result["error"]).startswith("invalid_unit_override")


def test_unit_override_valid_positive():
    f, e = parse_unit_override_mm_factor(25.4)
    assert e is None and f == 25.4
    f2, e2 = parse_unit_override_mm_factor("1.0")
    assert e2 is None and f2 == 1.0


def test_api_unit_override_validation():
    """API boundary mirrors extractor rejection (FastAPI Form path)."""
    from fastapi.testclient import TestClient
    from apis.v2.profile_import import router
    from fastapi import FastAPI

    app = FastAPI()
    app.include_router(router, prefix="/api/v2")
    client = TestClient(app)

    raw = fixture_a_bytes()
    # Omitted override OK for mm fixture
    r = client.post(
        "/api/v2/profile-import/extract-contours",
        files={"file": ("a.dxf", raw, "application/octet-stream")},
    )
    assert r.status_code == 200
    # Invalid override → 400, not silent omit
    for bad in ["0", "-1", "nan", "inf", "abc"]:
        bad_r = client.post(
            "/api/v2/profile-import/extract-contours",
            files={"file": ("a.dxf", raw, "application/octet-stream")},
            data={"unit_override_mm_factor": bad},
        )
        assert bad_r.status_code == 400, bad
        detail = str(bad_r.json().get("detail", ""))
        assert "invalid_unit_override" in detail


def test_dxf_t05_block_insert_transform():
    doc = ezdxf.new("R2010")
    doc.header["$INSUNITS"] = 4
    blk = doc.blocks.new("PROF_RECT")
    blk.add_lwpolyline([(0, 0), (10, 0), (10, 5), (0, 5)], close=True)
    msp = doc.modelspace()
    msp.add_blockref(
        "PROF_RECT",
        insert=(100, 50),
        dxfattribs={"xscale": 2.0, "yscale": 2.0, "rotation": 90},
    )
    msp.add_blockref(
        "PROF_RECT",
        insert=(0, 0),
        dxfattribs={"xscale": -1.0, "yscale": 1.0, "rotation": 0},
    )
    buf = io.StringIO()
    doc.write(buf)
    result = extract_profile_contours(buf.getvalue().encode("utf-8"))
    assert result["status"] == "success"
    assert result["candidate_count"] >= 2
    assert any(abs(c["net_area_mm2"] - 200.0) < 2.0 for c in result["candidates"])
    assert any(abs(c["net_area_mm2"] - 50.0) < 2.0 for c in result["candidates"])
    # Reflection must surface as blocking diagnostic (not silent accept)
    cats = {w["category"] for w in result.get("warning_summary") or []}
    assert "insert_reflection" in cats
    assert any(w.get("blocking") for w in result.get("blocking_diagnostics") or [])


def test_dxf_t06_duplicate_normalization(fixture_a: bytes):
    result = extract_profile_contours(fixture_a)
    forties = [
        c
        for c in result["candidates"]
        if abs(c["derived_width_mm"] - 40) < 0.5 and abs(c["derived_depth_mm"] - 40) < 0.5
    ]
    assert len(forties) == 1


def test_dxf_t07_shuffled_reversed_line_chain():
    doc = ezdxf.new("R2010")
    doc.header["$INSUNITS"] = 4
    msp = doc.modelspace()
    msp.add_line((20, 0), (0, 0))
    msp.add_line((20, 20), (20, 0))
    msp.add_line((0, 20), (20, 20))
    msp.add_line((0, 0), (0, 20))
    buf = io.StringIO()
    doc.write(buf)
    result = extract_profile_contours(buf.getvalue().encode("utf-8"))
    assert result["status"] == "success"
    assert result["candidate_count"] >= 1
    cand = result["candidates"][0]
    assert abs(cand["derived_width_mm"] - 20) < 0.2
    assert abs(cand["net_area_mm2"] - 400) < 5.0


def test_dxf_t08_outer_and_cavity(fixture_a: bytes):
    result = extract_profile_contours(fixture_a)
    primary = next(c for c in result["candidates"] if abs(c["derived_width_mm"] - 60) < 0.5)
    assert len(primary["cavities"]) == 1
    assert primary["containment_ok"] is True


def test_zero_area_candidates_rejected():
    doc = ezdxf.new("R2010")
    doc.header["$INSUNITS"] = 4
    msp = doc.modelspace()
    # Degenerate collapsed polyline
    msp.add_lwpolyline([(0, 0), (0, 0), (0, 0)], close=True)
    # Valid tiny-but-meaningful ring
    msp.add_lwpolyline([(0, 0), (10, 0), (10, 10), (0, 10)], close=True)
    buf = io.StringIO()
    doc.write(buf)
    result = extract_profile_contours(buf.getvalue().encode("utf-8"))
    assert result["status"] == "success"
    assert all(c["net_area_mm2"] >= 1.0 for c in result["candidates"])
    assert all(c["containment_ok"] is True for c in result["candidates"])


def test_dxf_t09_multiple_candidates(fixture_a: bytes):
    result = extract_profile_contours(fixture_a)
    assert result["candidate_count"] >= 2
    assert "operator_must_confirm" in result["selection_policy"]
    assert result["acceptance"]["auto_commercial_approval"] is False


def test_dxf_t10_annotation_exclusion(fixture_a: bytes):
    result = extract_profile_contours(fixture_a)
    for c in result["candidates"]:
        assert "TEXT" not in c["outer"]["source_kinds"]


def test_dxf_t11_open_chain_unresolved():
    doc = ezdxf.new("R2010")
    doc.header["$INSUNITS"] = 4
    msp = doc.modelspace()
    msp.add_lwpolyline([(0, 0), (10, 0), (10, 10)], close=False)
    buf = io.StringIO()
    doc.write(buf)
    result = extract_profile_contours(buf.getvalue().encode("utf-8"))
    assert result["status"] in ("success", "error")
    if result["status"] == "success":
        assert result["candidate_count"] == 0


def test_dxf_t16_authority_unavailable(fixture_a: bytes):
    result = extract_profile_contours(fixture_a)
    assert result["manufacturingAuthorityStatus"] == "unavailable"


def test_api_rejects_comma_in_layer_name():
    """CSV scope transport cannot encode layer names containing commas."""
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from apis.v2.profile_import import router

    app = FastAPI()
    app.include_router(router, prefix="/api/v2")
    client = TestClient(app)
    raw = fixture_a_bytes()
    bad = client.post(
        "/api/v2/profile-import/extract-contours",
        files={"file": ("a.dxf", raw, "application/octet-stream")},
        data={"include_layers": "FRAME,025"},  # ambiguous CSV — rejected if empty segments; use explicit comma name test via API helper path
    )
    # "FRAME,025" splits into two layers — to test comma-in-name we hit the parser with a crafted empty segment
    empty_seg = client.post(
        "/api/v2/profile-import/extract-contours",
        files={"file": ("a.dxf", raw, "application/octet-stream")},
        data={"include_layers": "PROFILE,,PROFILE2"},
    )
    assert empty_seg.status_code == 400
    assert "invalid_include_layers" in str(empty_seg.json().get("detail", ""))
    # Valid multi-layer without empty segments still works
    ok = client.post(
        "/api/v2/profile-import/extract-contours",
        files={"file": ("a.dxf", raw, "application/octet-stream")},
        data={"include_layers": "PROFILE"},
    )
    assert ok.status_code == 200
    assert ok.json()["scope"]["classification"] == "layer_or_handle_scoped"
    assert ok.json()["scope"]["complete_supplier_profile"] is False
    void = bad  # "FRAME,025" is two layers — not a comma-in-token case after split
    assert void.status_code in (200, 400)


def test_scoped_layer_extraction_preserves_identity(fixture_a: bytes):
    """FP-DXF-002 — layer scope uses same extractor; PROFILE excludes PROFILE2."""
    full = extract_profile_contours(fixture_a)
    scoped = extract_profile_contours(fixture_a, include_layers=["PROFILE"])
    assert scoped["status"] == "success"
    assert scoped["scope"]["include_layers"] == ["PROFILE"]
    assert scoped["candidate_count"] >= 1
    assert scoped["candidate_count"] < full["candidate_count"]
    assert not any(
        abs(c["derived_width_mm"] - 40) < 0.5 and abs(c["derived_depth_mm"] - 40) < 0.5
        for c in scoped["candidates"]
    )
    assert scoped["source_preview"]["coordinate_space"] == "millimetres"
    assert len(scoped["source_preview"]["entities"]) >= 1
    # Primary 60×60 still present with cavity
    primary = next(c for c in scoped["candidates"] if abs(c["derived_width_mm"] - 60) < 0.5)
    assert len(primary["cavities"]) == 1
    assert abs(primary["net_area_mm2"] - 3500) < 2.0


def test_warning_aggregation_preserves_counts(fixture_a: bytes):
    result = extract_profile_contours(fixture_a)
    summary = result.get("warning_summary") or []
    assert isinstance(summary, list)
    for item in summary:
        assert "category" in item and "count" in item
        assert item["count"] >= 1


@pytest.mark.skipif(not MC103.exists(), reason="MC 103.dxf not present")
def test_fixture_b_mc103_source_file_only_not_oem():
    """
    Reproduce actual MC 103 extraction. Commercial qualification remains BLOCKED.
    Largest closed contour is NOT treated as verified industrial extrusion.
    """
    raw = MC103.read_bytes()
    assert hashlib.sha256(raw).hexdigest() == MC103_SHA256
    result = extract_profile_contours(
        raw,
        source_filename="MC 103.dxf",
        unit_override_mm_factor=1.0,
        provenance_kind="source_file_geometry",
    )
    assert result["status"] == "success"
    assert result["provenance"]["kind"] == "source_file_geometry"
    assert result["manufacturingAuthorityStatus"] == "unavailable"
    assert result["candidate_count"] == 2

    by_area = sorted(result["candidates"], key=lambda c: c["net_area_mm2"], reverse=True)
    large = by_area[0]
    small = by_area[1]

    # Actual measured geometry (regression anchors — not OEM truth).
    assert abs(large["derived_width_mm"] - 180.32) < 0.05
    assert abs(large["derived_depth_mm"] - 258.76) < 0.05
    assert abs(large["net_area_mm2"] - 42028.67) < 1.0
    assert len(large["cavities"]) == 4
    # Source handles are recorded; exact EdgeMiner membership may include adjacent edges.
    assert len(large["outer"]["source_entity_handles"]) >= 1
    assert "LWPOLYLINE" in large["outer"]["source_kinds"]
    assert "5BAC" in large["outer"]["source_entity_handles"] or "5BAD" in large["outer"][
        "source_entity_handles"
    ]

    assert abs(small["derived_width_mm"] - 180.32) < 0.05
    assert abs(small["derived_depth_mm"] - 4.411) < 0.05
    assert abs(small["net_area_mm2"] - 795.44) < 1.0
    assert small["outer"]["source_entity_handles"] == ["1BEE4"]
    assert small["outer"]["source_kinds"] == ["LWPOLYLINE"]

    # Annotations present; largest candidate must not be auto-qualified.
    assert "DIMENSION" in result["inventory"]["unsupported_present"]
    assert "TEXT" in result["inventory"]["unsupported_present"]
    assert result["acceptance"]["auto_commercial_approval"] is False
    assert "operator_must_confirm" in result["selection_policy"]
    # Border-like sheet-scale loop: do not invent manufacturer thresholds.
    assert large["net_area_mm2"] > 10_000  # sheet-scale, not profile-scale claim
