"""
FP-029 / F04 — Server-side production export release gate.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent))

import pytest

from services.production_export_gate import (
    ProductionExportGateError,
    assert_production_export_allowed,
    evaluate_production_export_gate,
    flatten_cutting_plan_cuts,
)


def test_allows_complete_cuts_with_both_end_angles():
    result = evaluate_production_export_gate(
        [{"length": 1500, "angle": 45, "componentId": "frame_top"}]
    )
    assert result["allowed"] is True


def test_rejects_missing_end_angles():
    result = evaluate_production_export_gate(
        [{"length": 1500, "componentId": "frame_top"}]
    )
    assert result["allowed"] is False
    assert any("end angle" in reason for reason in result["blocking_reasons"])


def test_rejects_revision_mismatch():
    result = evaluate_production_export_gate(
        [{"length": 1500, "angle": 90}],
        expected_revision=4,
        artifact_revision=3,
    )
    assert result["allowed"] is False
    assert any("revision" in reason.lower() for reason in result["blocking_reasons"])


def test_rejects_incomplete_approved_settings_when_required():
    result = evaluate_production_export_gate(
        [{"length": 1500, "angle": 90}],
        approved_settings={"sawKerfMm": 4},
        require_approved_settings=True,
    )
    assert result["allowed"] is False
    assert any("trimCutMm" in reason for reason in result["blocking_reasons"])


def test_assert_raises_on_block():
    with pytest.raises(ProductionExportGateError):
        assert_production_export_allowed([{"length": 0, "angle": 90}])


def test_flatten_preserves_bar_nested_cuts():
    flat = flatten_cutting_plan_cuts(
        [{"cuts": [{"length": 100, "angle": 90}, {"length": 200, "angle": 45}]}]
    )
    assert len(flat) == 2
    assert flat[0]["length"] == 100
