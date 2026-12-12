"""
FP-029 / F04 — Server-enforced production export release gate.

Every machine-file export endpoint must call `evaluate_production_export_gate`
before generating bytes. A direct API call must not bypass conservation or
end-angle requirements that the UI gate enforces.
"""

from __future__ import annotations

from typing import Any, Dict, List, Mapping, MutableMapping, Optional, Sequence


class ProductionExportGateError(Exception):
    """Raised when the export must be rejected (fail-closed)."""

    def __init__(self, reasons: Sequence[str]):
        self.reasons = list(reasons)
        message = "; ".join(self.reasons) if self.reasons else "Export gate rejected."
        super().__init__(message)


def _finite_positive(value: Any) -> bool:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return False
    return number == number and number > 0


def evaluate_production_export_gate(
    cutting_plan: Sequence[Mapping[str, Any]],
    *,
    require_both_end_angles: bool = True,
    expected_revision: Optional[int] = None,
    artifact_revision: Optional[int] = None,
    approved_settings: Optional[Mapping[str, Any]] = None,
    require_approved_settings: bool = False,
) -> Dict[str, Any]:
    """
    Return `{allowed: bool, blocking_reasons: list[str]}`.

    Checks (Wave 0 scope):
    - nonempty cutting plan
    - every cut has positive finite length
    - both end angles present and finite when required
    - revision hash/identity match when both sides are supplied
    - approved settings present when required
    """
    reasons: List[str] = []

    if not cutting_plan:
        reasons.append("Cutting plan is empty; refused to export nothing.")

    for index, cut in enumerate(cutting_plan):
        if not isinstance(cut, Mapping):
            reasons.append(f"Cut {index + 1} is not an object.")
            continue
        length = cut.get("length")
        if not _finite_positive(length):
            component = cut.get("componentId", "?")
            reasons.append(
                f"Cut {index + 1} (component {component}) has invalid length {length!r}."
            )
        if require_both_end_angles:
            left = cut.get("leftAngle", cut.get("LEFT_ANGLE", cut.get("angle")))
            right = cut.get("rightAngle", cut.get("RIGHT_ANGLE", cut.get("angle")))
            if not _finite_positive(left) or float(left) > 180:
                reasons.append(
                    f"Cut {index + 1} missing or invalid left end angle: {left!r}."
                )
            if not _finite_positive(right) or float(right) > 180:
                reasons.append(
                    f"Cut {index + 1} missing or invalid right end angle: {right!r}."
                )

    if expected_revision is not None and artifact_revision is not None:
        if int(expected_revision) != int(artifact_revision):
            reasons.append(
                "Artifact revision does not match the approved pose revision "
                f"({artifact_revision} ≠ {expected_revision})."
            )

    if require_approved_settings:
        if not approved_settings:
            reasons.append("Approved manufacturing settings are required before export.")
        else:
            kerf = approved_settings.get("sawKerfMm")
            trim = approved_settings.get("trimCutMm")
            if kerf is None or trim is None:
                reasons.append(
                    "Approved manufacturing settings must include sawKerfMm and trimCutMm."
                )

    return {"allowed": len(reasons) == 0, "blocking_reasons": reasons}


def assert_production_export_allowed(
    cutting_plan: Sequence[Mapping[str, Any]],
    **kwargs: Any,
) -> None:
    """Raise ProductionExportGateError when the gate blocks."""
    result = evaluate_production_export_gate(cutting_plan, **kwargs)
    if not result["allowed"]:
        raise ProductionExportGateError(result["blocking_reasons"])


def flatten_cutting_plan_cuts(
    cutting_plan: Sequence[Any],
) -> List[MutableMapping[str, Any]]:
    """
    Normalize request cuttingPlan entries to a flat cut list.

    Accepts either a flat list of cuts or bar objects with a `cuts` array.
    Malformed entries are preserved as non-mappings so the gate can reject them.
    """
    flat: List[MutableMapping[str, Any]] = []
    for entry in cutting_plan:
        if isinstance(entry, Mapping) and isinstance(entry.get("cuts"), list):
            for cut in entry["cuts"]:
                if isinstance(cut, MutableMapping):
                    flat.append(cut)
                elif isinstance(cut, Mapping):
                    flat.append(dict(cut))
                else:
                    flat.append({"_malformed": cut})  # type: ignore[list-item]
        elif isinstance(entry, MutableMapping):
            flat.append(entry)
        elif isinstance(entry, Mapping):
            flat.append(dict(entry))
        else:
            flat.append({"_malformed": entry})  # type: ignore[list-item]
    return flat
