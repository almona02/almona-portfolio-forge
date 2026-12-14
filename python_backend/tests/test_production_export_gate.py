"""
FP-029 / F04 — Server-side production export release gate.
"""

import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent))

import pytest

from services.production_export_gate import (
    ProductionExportGateError,
    _finite_positive,
    assert_production_export_allowed,
    evaluate_production_export_gate,
    flatten_cutting_plan_cuts,
    fingerprint_piece_ledger,
    hash_piece_ledger,
)


SETTINGS = {"sawKerfMm": 4, "trimCutMm": 2}


def test_finite_positive_rejects_inf_and_nan():
    assert _finite_positive(1.5) is True
    assert _finite_positive(float("inf")) is False
    assert _finite_positive(float("-inf")) is False
    assert _finite_positive(float("nan")) is False
    assert math.isnan(float("nan"))


def test_allows_complete_cuts_with_both_end_angles():
    result = evaluate_production_export_gate(
        [{"length": 1500, "angle": 45, "id": "frame_top", "componentId": "frame_top"}],
        expected_revision=1,
        artifact_revision=1,
        approved_settings=SETTINGS,
        required_piece_ids=["frame_top"],
    )
    assert result["allowed"] is True


def test_rejects_missing_end_angles():
    result = evaluate_production_export_gate(
        [{"length": 1500, "componentId": "frame_top", "id": "frame_top"}],
        expected_revision=1,
        artifact_revision=1,
        approved_settings=SETTINGS,
        required_piece_ids=["frame_top"],
    )
    assert result["allowed"] is False
    assert any("end angle" in reason for reason in result["blocking_reasons"])


def test_rejects_missing_revision():
    result = evaluate_production_export_gate(
        [{"length": 1500, "angle": 90, "id": "a"}],
        approved_settings=SETTINGS,
        required_piece_ids=["a"],
    )
    assert result["allowed"] is False
    assert any("revision" in reason.lower() for reason in result["blocking_reasons"])


def test_rejects_revision_mismatch():
    result = evaluate_production_export_gate(
        [{"length": 1500, "angle": 90, "id": "a"}],
        expected_revision=4,
        artifact_revision=3,
        approved_settings=SETTINGS,
        required_piece_ids=["a"],
    )
    assert result["allowed"] is False
    assert any("revision" in reason.lower() for reason in result["blocking_reasons"])


def test_rejects_incomplete_approved_settings_when_required():
    result = evaluate_production_export_gate(
        [{"length": 1500, "angle": 90, "id": "a"}],
        expected_revision=1,
        artifact_revision=1,
        approved_settings={"sawKerfMm": 4},
        require_approved_settings=True,
        required_piece_ids=["a"],
    )
    assert result["allowed"] is False
    assert any("trimCutMm" in reason for reason in result["blocking_reasons"])


def test_assert_raises_on_block():
    with pytest.raises(ProductionExportGateError):
        assert_production_export_allowed(
            [{"length": 0, "angle": 90, "id": "a"}],
            expected_revision=1,
            artifact_revision=1,
            approved_settings=SETTINGS,
            required_piece_ids=["a"],
        )


def test_flatten_preserves_bar_nested_cuts():
    flat = flatten_cutting_plan_cuts(
        [{"cuts": [{"length": 100, "angle": 90}, {"length": 200, "angle": 45}]}]
    )
    assert len(flat) == 2
    assert flat[0]["length"] == 100


def test_piece_ledger_hash_is_stable():
    bars = [
        {
            "stockLength": 6000,
            "cuts": [{"id": "c1:0", "length": 1200, "angle": 45}],
        }
    ]
    digest = hash_piece_ledger(bars, waste_percentage=12, material_usage=80)
    assert digest == hash_piece_ledger(bars, waste_percentage=12, material_usage=80)
    assert digest == "29510a3a31b9272ae9f28544cfb42b20b0b74368d238cbedee842bb396d5cfcb"


def test_piece_ledger_hash_orders_frame_top_before_frame_bottom():
    """UTF-16/code-point order: 'T' < 'b'. localeCompare would reverse this."""
    bars = [
        {
            "stockLength": 6000,
            "cuts": [
                {"id": "frame_bottom", "length": 1200, "angle": 45},
                {"id": "frame_Top", "length": 1200, "angle": 45},
            ],
        }
    ]
    fp = fingerprint_piece_ledger(bars, waste_percentage=12, material_usage=80)
    assert fp.index("frame_Top") < fp.index("frame_bottom")
    assert hash_piece_ledger(bars, waste_percentage=12, material_usage=80) == (
        "b298862ac8bb40714f9eb584920005ec75c0ba9b41849f9be25f6eb45e1e997c"
    )
