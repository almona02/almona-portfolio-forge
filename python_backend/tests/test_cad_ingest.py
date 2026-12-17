"""CAD ingestion tests: hardened DXF parser and DXF router wiring.

Regression coverage for the live DXF import failures:
- services.security_gateway used a nonexistent SecurityEventType.ERROR default,
  which broke the DXF router import in the v2 app.
- _extract_geometry unpacked Vec3 vertices as XY, so every valid DXF was
  rejected as empty_file.
- _validate_tolerance flagged the closing wrap segment of closed polygons as
  degenerate, so valid profiles were rejected as tolerance_exceeded.
"""

from pathlib import Path

from fastapi import FastAPI
from fastapi.testclient import TestClient

from services.dxf_parser_hardened import get_production_dxf_parser
from services.security_gateway import SecurityError, SecurityErrorSeverity

FIXTURES = Path(__file__).parent


def _parse(name: str):
    parser = get_production_dxf_parser()
    return parser.parse_with_validation(
        file_bytes=(FIXTURES / name).read_bytes(), filename=name
    )


def _collect_paths(routes) -> set[str]:
    """Collect leaf route paths from a routes list, descending into nesting.

    FastAPI 0.137+ wraps included routers as ``_IncludedRouter`` entries that
    expose the wrapped router via ``original_router`` (no ``.path``); older
    versions flatten into ``.routes`` or ``.router.routes``. Handle all shapes.
    """
    paths: set[str] = set()
    for route in routes:
        path = getattr(route, "path", None)
        if isinstance(path, str):
            paths.add(path)
            continue
        nested = None
        original = getattr(route, "original_router", None)
        if original is not None:
            nested = getattr(original, "routes", None)
        if nested is None:
            nested = getattr(route, "routes", None)
        if nested is None:
            wrapped = getattr(route, "router", None)
            nested = getattr(wrapped, "routes", None) if wrapped is not None else None
        if nested is not None:
            paths |= _collect_paths(nested)
    return paths


def _router_paths(router) -> set[str]:
    return _collect_paths(getattr(router, "routes", []))


def test_security_error_default_severity_is_valid():
    error = SecurityError(code="x", message="x", message_ar="x")
    assert error.severity is SecurityErrorSeverity.ERROR


def test_dxf_router_imports_with_parse_route():
    from apis.v2.dxf_parser import router

    assert "/dxf/parse" in _router_paths(router)


def test_unified_v2_router_mounts_dxf_for_deployed_app():
    # apis.main (the deployed entry) mounts apis.v2.routers under /api/v2.
    from apis.v2.routers import router

    assert "/dxf/parse" in _router_paths(router)


def test_square_dxf_parses_with_exact_metrics():
    result = _parse("test_square.dxf")
    assert result["status"] == "success"
    assert result["tolerance_validated"] is True
    assert result["geometry"]["polygon_count"] == 1
    assert result["metrics"]["area_mm2"] == 10000.0
    assert result["metrics"]["perimeter_mm"] == 400.0


def test_egyptian_profile_dxf_parses():
    result = _parse("test_egyptian_60mm.dxf")
    assert result["status"] == "success"
    assert result["metrics"]["area_mm2"] == 1640.0


def test_invalid_dxf_is_rejected_as_malformed():
    result = _parse("test_invalid.dxf")
    assert result["status"] == "error"
    assert result["error_type"] == "malformed_file"


def test_dxf_parse_endpoint_accepts_valid_upload():
    from apis.v2.dxf_parser import router

    app = FastAPI()
    app.include_router(router)
    client = TestClient(app)
    with open(FIXTURES / "test_square.dxf", "rb") as handle:
        response = client.post(
            "/dxf/parse",
            files={"file": ("test_square.dxf", handle, "application/dxf")},
            data={"material_type": "aluminium", "language": "en"},
        )
    assert response.status_code == 200
    assert response.json()["status"] == "success"
