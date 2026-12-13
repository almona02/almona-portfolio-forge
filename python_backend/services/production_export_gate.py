"""
FP-029 / F04 — Server-enforced production export release gate.

Every machine-file export endpoint must call `evaluate_production_export_gate`
before generating bytes. A direct API call must not bypass conservation or
end-angle requirements that the UI gate enforces.
"""

from __future__ import annotations

import hashlib
import json
import math
from typing import Any, Dict, List, Mapping, MutableMapping, Optional, Sequence

STOCK_BALANCE_TOLERANCE_MM = 0.01
MIN_HASH_CHARS = 16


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
    return math.isfinite(number) and number > 0


def _finite_angle(value: Any) -> bool:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return False
    return math.isfinite(number) and 0 < number <= 180


def _js_like(value: Any) -> Any:
    """Match JS number formatting (12 not 12.0) for canonical hashes."""
    if isinstance(value, bool) or value is None:
        return value
    if isinstance(value, float) and value.is_integer():
        return int(value)
    if isinstance(value, Mapping):
        return {k: _js_like(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_js_like(item) for item in value]
    return value


def _js_undef(value: Any) -> str:
    """Match TypeScript template interpolation of a possibly-undefined value."""
    if value is None:
        return "undefined"
    return str(_js_like(value))


def _json_omit_none(value: Any) -> Any:
    if isinstance(value, Mapping):
        return {k: _json_omit_none(v) for k, v in value.items() if v is not None}
    if isinstance(value, list):
        return [_json_omit_none(item) for item in value]
    return value


def _bar_profile_id(bar: Mapping[str, Any]) -> Optional[str]:
    profile = bar.get("profile")
    if isinstance(profile, Mapping):
        pid = profile.get("id")
        return str(pid) if pid is not None else None
    if isinstance(profile, str) and profile:
        return profile
    return None


def _cut_id(cut: Mapping[str, Any]) -> Optional[str]:
    for key in ("id", "cutId", "componentId"):
        value = cut.get(key)
        if value is not None and str(value) != "":
            return str(value)
    return None


def fingerprint_piece_ledger(
    bars: Sequence[Mapping[str, Any]],
    *,
    waste_percentage: Any = 0,
    material_usage: Any = 0,
) -> str:
    """
    Canonical string matching src/lib/fabricator/positionRelease.ts
    fingerprintOptimization.
    """
    cut_tokens: List[str] = []
    bar_tokens: List[str] = []
    for bar in bars:
        stock = bar.get("stockLength")
        stock_token = 0 if stock is None else stock
        profile_id = _bar_profile_id(bar)
        cuts = bar.get("cuts") if isinstance(bar.get("cuts"), list) else []
        cut_objs: List[Dict[str, Any]] = []
        for cut in cuts:
            if not isinstance(cut, Mapping):
                continue
            cid = _cut_id(cut) or ""
            length = cut.get("length")
            length_token = 0 if length is None else _js_like(length)
            angle = cut.get("angle")
            cut_tokens.append(
                f"{cid}:{length_token}:{_js_like(stock_token)}:angle={_js_undef(angle)}"
                f":profile={profile_id or ''}"
            )
            cut_objs.append(
                {
                    "id": _cut_id(cut),
                    "length": length,
                    "angle": angle,
                }
            )
        cut_objs.sort(
            key=lambda obj: json.dumps(
                _js_like(_json_omit_none(obj)), separators=(",", ":"), ensure_ascii=False
            )
        )
        bar_obj: Dict[str, Any] = {}
        if profile_id is not None:
            bar_obj["profile"] = profile_id
        bar_obj["stockLength"] = stock
        bar_obj["cuts"] = cut_objs
        bar_tokens.append(
            json.dumps(
                _js_like(_json_omit_none(bar_obj)),
                separators=(",", ":"),
                ensure_ascii=False,
            )
        )
    cut_tokens.sort()
    bar_tokens.sort()
    waste = 0 if waste_percentage is None else _js_like(waste_percentage)
    usage = 0 if material_usage is None else _js_like(material_usage)
    return f"opt:{'|'.join(cut_tokens)};waste:{waste};usage:{usage};bars:{'|'.join(bar_tokens)}"


def hash_piece_ledger(
    bars: Sequence[Mapping[str, Any]],
    *,
    waste_percentage: Any = 0,
    material_usage: Any = 0,
) -> str:
    canonical = fingerprint_piece_ledger(
        bars, waste_percentage=waste_percentage, material_usage=material_usage
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _nested_bars(cutting_plan: Sequence[Any]) -> List[Mapping[str, Any]]:
    bars: List[Mapping[str, Any]] = []
    for entry in cutting_plan:
        if isinstance(entry, Mapping) and isinstance(entry.get("cuts"), list):
            bars.append(entry)
    return bars


def evaluate_production_export_gate(
    cutting_plan: Sequence[Mapping[str, Any]],
    *,
    require_both_end_angles: bool = True,
    expected_revision: Optional[int] = None,
    artifact_revision: Optional[int] = None,
    approved_settings: Optional[Mapping[str, Any]] = None,
    require_approved_settings: bool = True,
    required_piece_ids: Optional[Sequence[str]] = None,
    waste_percentage: Any = None,
    material_usage: Any = None,
    expected_piece_ledger_hash: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Return `{allowed: bool, blocking_reasons: list[str]}`.

    Production export is fail-closed: revision, settings, conservation, and
    (when a release hash is supplied) piece-ledger hash are all required.
    """
    reasons: List[str] = []

    if expected_revision is None or artifact_revision is None:
        reasons.append(
            "Position revision is required for production export "
            "(expectedRevision and artifactRevision must be a matching positive integer)."
        )
    else:
        try:
            expected_i = int(expected_revision)
            artifact_i = int(artifact_revision)
        except (TypeError, ValueError):
            reasons.append("Position revision must be a positive integer.")
        else:
            if expected_i < 1 or artifact_i < 1:
                reasons.append("Position revision must be a positive integer.")
            elif expected_i != artifact_i:
                reasons.append(
                    "Artifact revision does not match the approved pose revision "
                    f"({artifact_revision} ≠ {expected_revision})."
                )

    bars = _nested_bars(cutting_plan) if cutting_plan else []
    cuts_for_check: Sequence[Mapping[str, Any]] = (
        flatten_cutting_plan_cuts(cutting_plan) if bars else cutting_plan
    )

    if not cutting_plan or not cuts_for_check:
        reasons.append("Cutting plan is empty; refused to export nothing.")

    for index, cut in enumerate(cuts_for_check):
        if not isinstance(cut, Mapping):
            reasons.append(f"Cut {index + 1} is not an object.")
            continue
        length = cut.get("length")
        if not _finite_positive(length):
            component = cut.get("componentId", cut.get("id", "?"))
            reasons.append(
                f"Cut {index + 1} (component {component}) has invalid length {length!r}."
            )
        if require_both_end_angles:
            left = cut.get("leftAngle", cut.get("LEFT_ANGLE", cut.get("angle")))
            right = cut.get("rightAngle", cut.get("RIGHT_ANGLE", cut.get("angle")))
            if not _finite_angle(left):
                reasons.append(
                    f"Cut {index + 1} missing or invalid left end angle: {left!r}."
                )
            if not _finite_angle(right):
                reasons.append(
                    f"Cut {index + 1} missing or invalid right end angle: {right!r}."
                )

    if require_approved_settings:
        if not approved_settings:
            reasons.append("Approved manufacturing settings are required before export.")
        else:
            kerf = approved_settings.get("sawKerfMm")
            trim = approved_settings.get("trimCutMm")
            if not _finite_positive(kerf) or not _finite_positive(trim):
                reasons.append(
                    "Approved manufacturing settings must include finite positive "
                    "sawKerfMm and trimCutMm."
                )

    placed_ids: List[str] = []
    if bars:
        for bar_index, bar in enumerate(bars, 1):
            stock = bar.get("stockLength")
            waste = bar.get("waste", bar.get("totalWaste"))
            cuts = [c for c in bar.get("cuts", []) if isinstance(c, Mapping)]
            if not _finite_positive(stock):
                reasons.append(f"Bar {bar_index} has invalid stockLength {stock!r}.")
                continue
            try:
                waste_n = float(waste)
            except (TypeError, ValueError):
                waste_n = float("nan")
            if not math.isfinite(waste_n) or waste_n < 0:
                reasons.append(f"Bar {bar_index} has invalid waste {waste!r}.")
                continue
            placed = 0.0
            for cut in cuts:
                cid = _cut_id(cut)
                if cid:
                    placed_ids.append(cid)
                try:
                    placed += float(cut.get("length"))
                except (TypeError, ValueError):
                    pass
            accounted = placed + waste_n
            if abs(accounted - float(stock)) > STOCK_BALANCE_TOLERANCE_MM:
                reasons.append(
                    f"Bar {bar_index} stock balance failed: "
                    f"placed+waste={accounted} ≠ stock={stock}."
                )
    else:
        for cut in cuts_for_check:
            if isinstance(cut, Mapping):
                cid = _cut_id(cut)
                if cid:
                    placed_ids.append(cid)

    if required_piece_ids is None:
        reasons.append(
            "Required piece identities are missing; conservation cannot be proven."
        )
    else:
        required = [str(pid) for pid in required_piece_ids if pid]
        required_counts: Dict[str, int] = {}
        for pid in required:
            required_counts[pid] = required_counts.get(pid, 0) + 1
        placed_counts: Dict[str, int] = {}
        for pid in placed_ids:
            placed_counts[pid] = placed_counts.get(pid, 0) + 1
        missing = [
            pid
            for pid, count in required_counts.items()
            if placed_counts.get(pid, 0) < count
        ]
        extras = [
            pid
            for pid, count in placed_counts.items()
            if count > required_counts.get(pid, 0)
        ]
        duplicates = [pid for pid, count in placed_counts.items() if count > 1]
        if missing:
            reasons.append(
                "Conservation failed: missing required pieces: " + ", ".join(missing)
            )
        if extras or duplicates:
            reasons.append(
                "Conservation failed: duplicate or extra pieces: "
                + ", ".join(sorted(set(extras + duplicates)))
            )

    if expected_piece_ledger_hash is not None:
        source_bars = bars if bars else list(cutting_plan)
        computed = hash_piece_ledger(
            source_bars,
            waste_percentage=waste_percentage,
            material_usage=material_usage,
        )
        if (
            not isinstance(expected_piece_ledger_hash, str)
            or len(expected_piece_ledger_hash) < MIN_HASH_CHARS
            or computed != expected_piece_ledger_hash
        ):
            reasons.append(
                "Piece-ledger hash does not match the frozen release record."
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


def extract_authoritative_settings(
    settings_provenance: Any,
) -> Optional[Dict[str, Any]]:
    if not isinstance(settings_provenance, Mapping):
        return None
    approved = settings_provenance.get("manufacturingSettingsApproved")
    if not isinstance(approved, Mapping):
        return None
    kerf = approved.get("sawKerfMm")
    trim = approved.get("trimCutMm")
    if not _finite_positive(kerf) or not _finite_positive(trim):
        return None
    return {"sawKerfMm": float(kerf), "trimCutMm": float(trim)}


def settings_match(
    caller: Optional[Mapping[str, Any]],
    authoritative: Mapping[str, Any],
) -> bool:
    if not caller:
        return False
    try:
        return (
            abs(float(caller.get("sawKerfMm")) - float(authoritative["sawKerfMm"]))
            < 1e-9
            and abs(float(caller.get("trimCutMm")) - float(authoritative["trimCutMm"]))
            < 1e-9
        )
    except (TypeError, ValueError, KeyError):
        return False
