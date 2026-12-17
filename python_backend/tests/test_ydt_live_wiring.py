"""YDT live wiring: the standalone Prestige app must import the real engines.

Regression coverage for the live YDT failure: prestige_endpoints appended the
ydt_agent directory to sys.path and imported its modules top-level, so the
engine's relative import failed and every endpoint silently served mocks.
"""

from fastapi.testclient import TestClient

import api.prestige_endpoints as prestige


def test_prestige_app_imports_real_ydt_engines():
    assert prestige.YDTChatbotEngine is not None
    assert prestige.YDTGCodeEnhancer is not None


def test_gcode_validate_uses_initialized_enhancer():
    with TestClient(prestige.app) as client:
        assert prestige.gcode_enhancer is not None
        response = client.post(
            "/api/v1/gcode/validate",
            json={
                "gcode_program": "G21 G90\nG1 X10 Y10 F2000\nM30",
                "operation_type": "milling",
                "material": "aluminum",
                "language": "en",
            },
        )
    assert response.status_code == 200
    body = response.json()
    assert body["success"] is True
    assert "validation" in body["data"]
