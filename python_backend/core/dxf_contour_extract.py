"""
FP-DXF-001 — Deterministic industrial DXF profile contour extraction.

Reuses ezdxf (runtime 1.4.3) including EdgeMiner/EdgeSmith when joining exploded
LINE/ARC/CIRCLE edges. Returns candidate closed contours compatible with the
TypeScript Profile.contourGeometry + validateProfileContour contract.

Does NOT:
- Auto-select the largest contour as manufacturing truth
- Silently project unsupported 3D entities
- Grant manufacturing authority
- Modify dependency pins
"""

from __future__ import annotations

import hashlib
import io
import logging
import math
import time
from dataclasses import asdict, dataclass, field
from typing import Any, Dict, List, Optional, Sequence, Tuple

import ezdxf
from ezdxf import edgeminer, edgesmith
from ezdxf.math import Vec2
from ezdxf.path import make_path

logger = logging.getLogger(__name__)

# --- Tolerances (mm unless noted) ---
# Endpoint connection for EdgeMiner deposit / chain joining.
GAP_TOL_MM = 0.05
# Chord deviation for ARC/CIRCLE/bulge flattening into polylines (approximation).
# Not a manufacturer fabrication tolerance.
CHORD_DEV_MM = 0.05
# Consecutive duplicate vertex collapse during DXF preprocessing only.
DUP_VERTEX_MM = 1.0e-4
# Treat start≈end as closed for open polylines.
CLOSE_LOOP_MM = 1.0e-3
# Minimum absolute area to keep a candidate ring (noise filter).
MIN_AREA_MM2 = 1.0
# Resource caps (untrusted supplier input).
MAX_FILE_BYTES = 10 * 1024 * 1024
MAX_ENTITIES = 50_000
MAX_CANDIDATES = 64
MAX_ARC_SEGMENTS = 256

SUPPORTED_EDGE_TYPES = {"LINE", "ARC", "CIRCLE", "LWPOLYLINE", "POLYLINE", "INSERT"}
UNSUPPORTED_REPORT = {"SPLINE", "ELLIPSE", "HATCH", "DIMENSION", "TEXT", "MTEXT", "3DFACE", "3DSOLID"}
# INSERT is supported via virtual_entities() expansion; clipped/XREF inserts reported separately.
MAX_INSERT_DEPTH = 8
MAX_VIRTUAL_ENTITIES = 20_000


@dataclass
class Point2:
    x: float
    y: float


@dataclass
class ContourRing:
    points_mm: List[Point2]
    area_mm2: float
    source_entity_handles: List[str] = field(default_factory=list)
    source_kinds: List[str] = field(default_factory=list)
    normalizations: List[str] = field(default_factory=list)


@dataclass
class ProfileCandidate:
    candidate_id: str
    outer: ContourRing
    cavities: List[ContourRing]
    net_area_mm2: float
    derived_width_mm: float
    derived_depth_mm: float
    bbox_mm: Tuple[float, float, float, float]
    containment_ok: bool
    warnings: List[str] = field(default_factory=list)


def _sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


# Max absolute unit→mm factor before geometry is considered pathological.
MAX_UNIT_OVERRIDE_MM_FACTOR = 1.0e6


def parse_unit_override_mm_factor(value: Any) -> Tuple[Optional[float], Optional[str]]:
    """
    Validate an explicitly supplied unit override.

    Returns:
      (None, None) — override omitted (caller uses drawing $INSUNITS).
      (factor, None) — valid finite factor > 0.
      (None, error_code) — override was supplied but invalid (do NOT treat as omitted).
    """
    if value is None:
        return None, None
    if isinstance(value, bool):
        return None, "invalid_unit_override:unsupported_type_bool"
    if isinstance(value, (int, float)):
        factor = float(value)
    elif isinstance(value, str):
        text = value.strip()
        if text == "":
            return None, "invalid_unit_override:empty_string"
        try:
            factor = float(text)
        except ValueError:
            return None, "invalid_unit_override:non_numeric"
    else:
        return None, f"invalid_unit_override:unsupported_type_{type(value).__name__}"

    if math.isnan(factor):
        return None, "invalid_unit_override:nan"
    if math.isinf(factor):
        return None, "invalid_unit_override:infinity"
    if factor <= 0.0:
        return None, "invalid_unit_override:not_strictly_positive"
    if factor > MAX_UNIT_OVERRIDE_MM_FACTOR:
        return None, "invalid_unit_override:exceeds_max_factor"
    return factor, None


def _coords_finite(pts: Sequence[Point2]) -> bool:
    return all(math.isfinite(p.x) and math.isfinite(p.y) for p in pts)


def _ring_meaningful(pts: Sequence[Point2], area: float) -> bool:
    """Minimum-area + non-degeneracy shared by all candidate-generation paths."""
    if len(pts) < 3:
        return False
    if not _coords_finite(pts):
        return False
    if not math.isfinite(area) or area < MIN_AREA_MM2:
        return False
    # Reject collapsed rings (zero extent in both axes).
    minx, miny, maxx, maxy = _bbox(pts)
    if not all(math.isfinite(v) for v in (minx, miny, maxx, maxy)):
        return False
    if (maxx - minx) <= DUP_VERTEX_MM and (maxy - miny) <= DUP_VERTEX_MM:
        return False
    return True


def _aggregate_warnings(raw: Sequence[str], *, max_handles: int = 8) -> List[Dict[str, Any]]:
    """
    Aggregate repetitive warnings while preserving count, category, and sample handles.
    Blocking categories are flagged explicitly for acceptance gates.
    """
    buckets: Dict[str, Dict[str, Any]] = {}
    blocking_prefixes = (
        "insert_non_uniform_xy_scale",
        "insert_reflection",
        "tilted_ocs",
        "unsupported_3d",
        "virtual_entity_budget_exhausted",
        "insert_depth_exceeded",
        "invalid_unit_override",
        "non_finite_geometry",
    )
    for item in raw:
        if ":" in item:
            category, rest = item.split(":", 1)
        else:
            category, rest = item, ""
        bucket = buckets.setdefault(
            category,
            {
                "category": category,
                "count": 0,
                "representative_handles": [],
                "blocking": category.startswith(blocking_prefixes) or category in blocking_prefixes,
                "samples": [],
            },
        )
        bucket["count"] += 1
        # Prefer trailing handle token when present (e.g. TYPE:HANDLE).
        parts = [p for p in rest.split(":") if p]
        handle = parts[-1] if parts else ""
        if handle and handle not in bucket["representative_handles"] and len(bucket["representative_handles"]) < max_handles:
            bucket["representative_handles"].append(handle)
        if len(bucket["samples"]) < 3:
            bucket["samples"].append(item)
        # Mark blocking when category matches known transform issues
        if any(category.startswith(p) or category == p for p in blocking_prefixes):
            bucket["blocking"] = True
    return sorted(buckets.values(), key=lambda b: (-b["count"], b["category"]))


def _entity_tilted_ocs(ent: Any) -> bool:
    """True when extrusion direction is not parallel to +Z (unsupported for cross-section)."""
    try:
        ext = getattr(ent.dxf, "extrusion", None)
        if ext is None:
            return False
        x, y, z = float(ext[0]), float(ext[1]), float(ext[2])
        if not all(math.isfinite(v) for v in (x, y, z)):
            return True
        # Parallel to Z if |xy| negligible and z nonzero
        return abs(x) > 1e-9 or abs(y) > 1e-9 or abs(z) < 1e-9
    except Exception:
        return False


def _polygon_area(pts: Sequence[Point2]) -> float:
    if len(pts) < 3:
        return 0.0
    s = 0.0
    n = len(pts)
    for i in range(n):
        a, b = pts[i], pts[(i + 1) % n]
        s += a.x * b.y - b.x * a.y
    return abs(s) * 0.5


def _bbox(pts: Sequence[Point2]) -> Tuple[float, float, float, float]:
    xs = [p.x for p in pts]
    ys = [p.y for p in pts]
    return (min(xs), min(ys), max(xs), max(ys))


def _point_in_poly(p: Point2, poly: Sequence[Point2]) -> bool:
    inside = False
    n = len(poly)
    j = n - 1
    for i in range(n):
        xi, yi = poly[i].x, poly[i].y
        xj, yj = poly[j].x, poly[j].y
        denom = (yj - yi) or 1e-15
        if ((yi > p.y) != (yj > p.y)) and (p.x < (xj - xi) * (p.y - yi) / denom + xi):
            inside = not inside
        j = i
    return inside


def _dedupe_consecutive(pts: Sequence[Point2], eps: float = DUP_VERTEX_MM) -> Tuple[List[Point2], List[str]]:
    """Collapse consecutive near-duplicates; does not merge distinct thin walls."""
    notes: List[str] = []
    if not pts:
        return [], notes
    out = [pts[0]]
    removed = 0
    for p in pts[1:]:
        prev = out[-1]
        if math.hypot(p.x - prev.x, p.y - prev.y) <= eps:
            removed += 1
            continue
        out.append(p)
    if len(out) >= 2 and math.hypot(out[0].x - out[-1].x, out[0].y - out[-1].y) <= eps:
        out = out[:-1]
        removed += 1
        notes.append("stripped_closing_duplicate_vertex")
    if removed:
        notes.append(f"collapsed_consecutive_duplicates:{removed}")
    return out, notes


def _flatten_path_to_points(path, chord_dev: float = CHORD_DEV_MM) -> List[Point2]:
    verts = list(path.flattening(distance=chord_dev))
    pts = [Point2(float(v.x), float(v.y)) for v in verts]
    # Cap pathological subdivision
    if len(pts) > MAX_ARC_SEGMENTS * 4:
        step = max(1, len(pts) // (MAX_ARC_SEGMENTS * 2))
        pts = pts[::step]
        if pts[-1] != pts[0] and math.hypot(pts[0].x - pts[-1].x, pts[0].y - pts[-1].y) > CLOSE_LOOP_MM:
            pts.append(pts[0])
    return pts


def _insunits_to_mm_factor(doc) -> Tuple[Optional[float], str]:
    """
    Convert drawing units to millimetres.
    Returns (factor, declaration). factor None ⇒ unknown — operator confirmation required.
    """
    try:
        code = int(doc.header.get("$INSUNITS", 0) or 0)
    except Exception:
        code = 0
    # AutoCAD INSUNITS: 0 unitless, 1 inches, 2 feet, 4 mm, 5 cm, 6 m, ...
    table = {
        0: (None, "unitless_or_unspecified"),
        1: (25.4, "inches"),
        2: (304.8, "feet"),
        4: (1.0, "millimetres"),
        5: (10.0, "centimetres"),
        6: (1000.0, "metres"),
    }
    if code in table:
        return table[code]
    return (None, f"unsupported_insunits_{code}")


def inventory_drawing(doc) -> Dict[str, Any]:
    msp = doc.modelspace()
    entities = list(msp)
    counts: Dict[str, int] = {}
    layers: Dict[str, int] = {}
    handles_by_type: Dict[str, List[str]] = {}
    for e in entities:
        t = e.dxftype()
        counts[t] = counts.get(t, 0) + 1
        layer = getattr(e.dxf, "layer", "?")
        layers[layer] = layers.get(layer, 0) + 1
        h = getattr(e.dxf, "handle", "")
        handles_by_type.setdefault(t, []).append(str(h))
    layouts = []
    try:
        layouts = [layout.name for layout in doc.layouts]
    except Exception:
        layouts = []
    return {
        "dxf_version": getattr(doc, "dxfversion", None),
        "entity_counts": counts,
        "layers": layers,
        "layouts": layouts,
        "entity_total": len(entities),
        "unsupported_present": sorted(set(counts) & UNSUPPORTED_REPORT),
        "supported_edge_counts": {k: counts.get(k, 0) for k in sorted(SUPPORTED_EDGE_TYPES)},
    }


def _iter_geometry_entities(msp) -> Tuple[List[Any], List[str]]:
    """
    Collect planar edge-bearing entities from modelspace, expanding INSERT
    via virtual_entities() (translation / rotation / reflection / uniform scale).
    Non-uniform scale and unsupported nested content are reported, not projected.
    """
    warnings: List[str] = []
    collected: List[Any] = []
    virtual_budget = MAX_VIRTUAL_ENTITIES

    def _append_entity(ent: Any, depth: int, notes: List[str]) -> None:
        nonlocal virtual_budget
        t = ent.dxftype()
        if t == "INSERT":
            if depth >= MAX_INSERT_DEPTH:
                warnings.append(f"insert_depth_exceeded:{getattr(ent.dxf, 'handle', '')}")
                return
            try:
                xscale = float(getattr(ent.dxf, "xscale", 1.0) or 1.0)
                yscale = float(getattr(ent.dxf, "yscale", 1.0) or 1.0)
                handle = str(getattr(ent.dxf, "handle", ""))
                # Non-uniform XY scale can shear profile truth — report explicitly (blocking).
                if abs(abs(xscale) - abs(yscale)) > 1e-9:
                    warnings.append(f"insert_non_uniform_xy_scale:{handle}:{xscale}:{yscale}")
                # Reflection (negative scale) — extractable but blocking for auto-accept.
                if xscale < 0 or yscale < 0:
                    warnings.append(f"insert_reflection:{handle}:{xscale}:{yscale}")
                if _entity_tilted_ocs(ent):
                    warnings.append(f"tilted_ocs:{handle}:INSERT")
                for ve in ent.virtual_entities():
                    if virtual_budget <= 0:
                        warnings.append("virtual_entity_budget_exhausted")
                        return
                    virtual_budget -= 1
                    _append_entity(ve, depth + 1, notes + ["insert_virtual"])
            except Exception as exc:
                warnings.append(f"insert_expand_failed:{getattr(ent.dxf, 'handle', '')}:{exc}")
            return
        if t in {"LINE", "ARC", "CIRCLE", "LWPOLYLINE", "POLYLINE"}:
            if _entity_tilted_ocs(ent):
                warnings.append(f"tilted_ocs:{getattr(ent.dxf, 'handle', '')}:{t}")
                return  # do not silently project tilted OCS into a cross-section
            # Tag provenance for virtual entities when possible
            if notes and not hasattr(ent, "_fp_dxf_notes"):
                try:
                    ent._fp_dxf_notes = notes  # type: ignore[attr-defined]
                except Exception:
                    pass
            collected.append(ent)
            return
        if t in UNSUPPORTED_REPORT or t in {"SPLINE", "ELLIPSE"}:
            warnings.append(f"unsupported_in_insert_or_msp:{t}:{getattr(ent.dxf, 'handle', '')}")

    for e in msp:
        _append_entity(e, 0, [])
    return collected, warnings


def _closed_polyline_rings(entities: Sequence[Any], chord_dev: float) -> List[ContourRing]:
    rings: List[ContourRing] = []
    for entity in entities:
        if entity.dxftype() not in {"LWPOLYLINE", "POLYLINE"}:
            continue
        try:
            handle = str(getattr(entity.dxf, "handle", ""))
            closed = bool(getattr(entity, "is_closed", False))
            if not closed:
                pts_raw = list(entity.get_points("xy"))
                if len(pts_raw) > 2:
                    s, e = Vec2(pts_raw[0]), Vec2(pts_raw[-1])
                    if s.distance(e) <= CLOSE_LOOP_MM:
                        closed = True
            if not closed:
                continue
            path = make_path(entity)
            pts = _flatten_path_to_points(path, chord_dev)
            pts, notes = _dedupe_consecutive(pts)
            extra = list(getattr(entity, "_fp_dxf_notes", []) or [])
            area = _polygon_area(pts)
            if not _ring_meaningful(pts, area):
                continue
            rings.append(
                ContourRing(
                    points_mm=pts,
                    area_mm2=area,
                    source_entity_handles=[handle],
                    source_kinds=[entity.dxftype()],
                    normalizations=notes + extra,
                )
            )
        except Exception as exc:
            logger.warning("polyline ring failed: %s", exc)
    return rings


def _edges_from_exploded(entities: Sequence[Any], gap_tol: float, chord_dev: float) -> Tuple[List[ContourRing], List[str]]:
    """Join LINE/ARC/CIRCLE into closed loops via EdgeMiner/EdgeSmith (ezdxf 1.4.3)."""
    warnings: List[str] = []
    try:
        entities = [
            e
            for e in entities
            if e.dxftype() in {"LINE", "ARC", "CIRCLE", "LWPOLYLINE", "POLYLINE"}
        ]
        # Prefer open edge entities for miner; closed polylines handled elsewhere.
        open_entities = [
            e
            for e in entities
            if e.dxftype() in {"LINE", "ARC"}
            or (e.dxftype() in {"LWPOLYLINE", "POLYLINE"} and not getattr(e, "is_closed", False))
        ]
        circles = [e for e in entities if e.dxftype() == "CIRCLE"]
        rings: List[ContourRing] = []

        for circle in circles:
            try:
                path = make_path(circle)
                pts = _flatten_path_to_points(path, chord_dev)
                pts, notes = _dedupe_consecutive(pts)
                area = _polygon_area(pts)
                if _ring_meaningful(pts, area):
                    rings.append(
                        ContourRing(
                            points_mm=pts,
                            area_mm2=area,
                            source_entity_handles=[str(circle.dxf.handle)],
                            source_kinds=["CIRCLE"],
                            normalizations=notes + ["circle_flattened"],
                        )
                    )
            except Exception as exc:
                warnings.append(f"circle_flatten_failed:{exc}")

        if open_entities:
            edges = list(edgesmith.edges_from_entities_2d(open_entities))
            if edges:
                deposit = edgeminer.Deposit(edges, gap_tol=gap_tol)
                loops = edgeminer.find_all_loops(deposit)
                for loop in loops[:MAX_CANDIDATES]:
                    try:
                        path = edgesmith.path2d_from_chain(loop)
                        pts = _flatten_path_to_points(path, chord_dev)
                        pts, notes = _dedupe_consecutive(pts)
                        area = _polygon_area(pts)
                        if not _ring_meaningful(pts, area):
                            continue
                        handles = []
                        kinds = []
                        for edge in loop:
                            payload = getattr(edge, "payload", None)
                            if payload is not None and hasattr(payload, "dxf"):
                                handles.append(str(payload.dxf.handle))
                                kinds.append(payload.dxftype())
                        rings.append(
                            ContourRing(
                                points_mm=pts,
                                area_mm2=area,
                                source_entity_handles=handles,
                                source_kinds=kinds or ["EDGE_CHAIN"],
                                normalizations=notes + ["edgeminer_loop"],
                            )
                        )
                    except Exception as exc:
                        warnings.append(f"loop_build_failed:{exc}")
        return rings, warnings
    except Exception as exc:
        return [], [f"edgeminer_unavailable_or_failed:{exc}"]


def _classify_candidates(rings: List[ContourRing]) -> List[ProfileCandidate]:
    """
    Build profile candidates. Each ring may be an outer; cavities are rings
    strictly inside that outer (by centroid + all vertices). Multiple outers
    ⇒ multiple candidates. Does not auto-pick largest as truth.
    """
    # Sort largest-first only for stable containment search order — not selection truth.
    ordered = sorted(rings, key=lambda r: r.area_mm2, reverse=True)
    used_as_cavity: set[int] = set()
    candidates: List[ProfileCandidate] = []

    for i, outer in enumerate(ordered):
        if i in used_as_cavity:
            continue
        cavities: List[ContourRing] = []
        warnings: List[str] = []
        for j, other in enumerate(ordered):
            if i == j or j in used_as_cavity:
                continue
            if other.area_mm2 >= outer.area_mm2:
                continue
            # centroid containment + all vertices inside
            cx = sum(p.x for p in other.points_mm) / len(other.points_mm)
            cy = sum(p.y for p in other.points_mm) / len(other.points_mm)
            if not _point_in_poly(Point2(cx, cy), outer.points_mm):
                continue
            if not all(_point_in_poly(p, outer.points_mm) for p in other.points_mm):
                warnings.append(f"partial_containment_rejected_ring_{j}")
                continue
            cavities.append(other)
            used_as_cavity.add(j)

        # Skip rings that are cavities of a larger outer (they'll appear nested there)
        is_cavity_of_larger = False
        for k, larger in enumerate(ordered):
            if k == i or larger.area_mm2 <= outer.area_mm2:
                continue
            cx = sum(p.x for p in outer.points_mm) / len(outer.points_mm)
            cy = sum(p.y for p in outer.points_mm) / len(outer.points_mm)
            if _point_in_poly(Point2(cx, cy), larger.points_mm) and all(
                _point_in_poly(p, larger.points_mm) for p in outer.points_mm
            ):
                is_cavity_of_larger = True
                break
        if is_cavity_of_larger:
            continue

        cavity_area = sum(c.area_mm2 for c in cavities)
        net = outer.area_mm2 - cavity_area
        if not math.isfinite(net) or net < MIN_AREA_MM2:
            warnings.append("rejected_non_meaningful_net_area")
            continue
        if not _ring_meaningful(outer.points_mm, outer.area_mm2):
            continue
        # Actual containment result (not a hardcoded success claim).
        containment_ok = True
        for cav in cavities:
            if not all(_point_in_poly(p, outer.points_mm) for p in cav.points_mm):
                containment_ok = False
                warnings.append("containment_failed_after_classify")
                break
        if not containment_ok:
            # Do not emit as a valid selectable profile.
            continue
        minx, miny, maxx, maxy = _bbox(outer.points_mm)
        width = maxx - minx
        depth = maxy - miny
        if not all(math.isfinite(v) for v in (width, depth, net)):
            warnings.append("non_finite_geometry")
            continue
        candidates.append(
            ProfileCandidate(
                candidate_id=f"cand_{len(candidates)}_{int(outer.area_mm2)}",
                outer=outer,
                cavities=cavities,
                net_area_mm2=net,
                derived_width_mm=width,
                derived_depth_mm=depth,
                bbox_mm=(minx, miny, maxx, maxy),
                containment_ok=containment_ok,
                warnings=warnings,
            )
        )
        if len(candidates) >= MAX_CANDIDATES:
            break
    return candidates


def _scale_ring(ring: ContourRing, factor: float) -> Optional[ContourRing]:
    pts = [Point2(p.x * factor, p.y * factor) for p in ring.points_mm]
    if not _coords_finite(pts):
        return None
    area = _polygon_area(pts)
    if not _ring_meaningful(pts, area):
        return None
    return ContourRing(
        points_mm=pts,
        area_mm2=area,
        source_entity_handles=list(ring.source_entity_handles),
        source_kinds=list(ring.source_kinds),
        normalizations=list(ring.normalizations) + [f"scaled_to_mm_x{factor}"],
    )


def _entity_layer(ent: Any) -> str:
    return str(getattr(getattr(ent, "dxf", None), "layer", "") or "")


def _entity_handle(ent: Any) -> str:
    return str(getattr(getattr(ent, "dxf", None), "handle", "") or "")


def _filter_entities_by_scope(
    entities: Sequence[Any],
    *,
    include_layers: Optional[Sequence[str]] = None,
    include_handles: Optional[Sequence[str]] = None,
) -> Tuple[List[Any], List[str]]:
    """
    Operator source isolation (FP-DXF-002). Empty filters ⇒ no restriction.
    Incomplete selections that yield no closed candidates remain unresolved upstream.
    """
    notes: List[str] = []
    layer_set = {x.strip() for x in (include_layers or []) if str(x).strip()}
    handle_set = {x.strip().upper() for x in (include_handles or []) if str(x).strip()}
    if not layer_set and not handle_set:
        return list(entities), notes
    out: List[Any] = []
    for ent in entities:
        layer_ok = (not layer_set) or (_entity_layer(ent) in layer_set)
        handle_ok = (not handle_set) or (_entity_handle(ent).upper() in handle_set)
        if layer_ok and handle_ok:
            out.append(ent)
    notes.append(
        f"scope_filter:layers={sorted(layer_set) or 'ALL'}:handles={len(handle_set) or 'ALL'}:kept={len(out)}"
    )
    return out, notes


def _source_preview_polylines(
    entities: Sequence[Any],
    unit_factor: float,
    chord_dev: float,
    *,
    max_entities: int = 400,
) -> List[Dict[str, Any]]:
    """
    Supported source edges in millimetres for interactive overlay.
    Distinct from reconstructed candidate rings — tessellated where curves exist.
    """
    preview: List[Dict[str, Any]] = []
    for ent in entities:
        if len(preview) >= max_entities:
            break
        t = ent.dxftype()
        if t not in {"LINE", "ARC", "CIRCLE", "LWPOLYLINE", "POLYLINE"}:
            continue
        try:
            path = make_path(ent)
            pts = _flatten_path_to_points(path, chord_dev)
            if abs(unit_factor - 1.0) > 1e-15:
                pts = [Point2(p.x * unit_factor, p.y * unit_factor) for p in pts]
            if len(pts) < 2 or not _coords_finite(pts):
                continue
            # Straight LINE → source_edge; ARC/CIRCLE → tessellated;
            # LWPOLYLINE with bulges → tessellated; straight LWPOLYLINE → source_edge.
            if t == "LINE":
                representation = "source_edge"
            elif t in {"ARC", "CIRCLE"}:
                representation = "source_edge_tessellated"
            elif t == "LWPOLYLINE":
                try:
                    with_bulge = list(ent.get_points("xyb"))
                    representation = (
                        "source_edge_tessellated"
                        if any(abs(float(pt[2])) > 1e-12 for pt in with_bulge)
                        else "source_edge"
                    )
                except Exception:
                    representation = "source_edge_tessellated"
            else:
                representation = "source_edge_tessellated"
            preview.append(
                {
                    "handle": _entity_handle(ent),
                    "dxftype": t,
                    "layer": _entity_layer(ent),
                    "points_mm": [{"x": p.x, "y": p.y} for p in pts],
                    "representation": representation,
                }
            )
        except Exception:
            continue
    return preview


def extract_profile_contours(
    file_bytes: bytes,
    *,
    unit_override_mm_factor: Any = None,
    gap_tol_mm: float = GAP_TOL_MM,
    chord_dev_mm: float = CHORD_DEV_MM,
    source_filename: Optional[str] = None,
    provenance_kind: str = "source_file_geometry",
    include_layers: Optional[Sequence[str]] = None,
    include_handles: Optional[Sequence[str]] = None,
    include_source_preview: bool = True,
) -> Dict[str, Any]:
    """
    Extract contour candidates from a DXF byte stream.

    If drawing units are unknown/unitless, returns status=needs_unit_confirmation
    unless a *valid* unit_override_mm_factor is provided.
    An *invalid* supplied override returns status=error (never treated as omitted).

    Optional include_layers / include_handles scopes extraction to operator-selected
    source entities (same extractor — not a second service).
    """
    t0 = time.perf_counter()
    if not file_bytes:
        return {"status": "error", "error": "empty_file"}
    if len(file_bytes) > MAX_FILE_BYTES:
        return {
            "status": "error",
            "error": f"file_exceeds_max_bytes:{MAX_FILE_BYTES}",
        }

    digest = _sha256_bytes(file_bytes)

    override_factor, override_error = parse_unit_override_mm_factor(unit_override_mm_factor)
    if override_error:
        return {
            "status": "error",
            "error": override_error,
            "source_sha256": digest,
            "source_filename": source_filename,
            "manufacturingAuthorityStatus": "unavailable",
        }

    try:
        if isinstance(file_bytes, str):
            file_bytes = file_bytes.encode("utf-8", errors="ignore")
        buffer = io.BytesIO(file_bytes)
        text_stream = io.TextIOWrapper(buffer, encoding="utf-8", errors="ignore")
        doc = ezdxf.read(text_stream)
    except Exception as exc:
        return {"status": "error", "error": f"dxf_read_failed:{exc}", "source_sha256": digest}

    inv = inventory_drawing(doc)
    if inv["entity_total"] > MAX_ENTITIES:
        return {
            "status": "error",
            "error": f"entity_count_exceeds_max:{MAX_ENTITIES}",
            "inventory": inv,
            "source_sha256": digest,
        }

    # Reject non-planar solids
    msp = doc.modelspace()
    if any(e.dxftype() in {"3DFACE", "3DSOLID", "BODY", "REGION"} for e in msp):
        return {
            "status": "error",
            "error": "unsupported_3d_entities",
            "inventory": inv,
            "source_sha256": digest,
        }

    unit_factor, unit_decl = _insunits_to_mm_factor(doc)
    if override_factor is not None:
        unit_factor = override_factor
        unit_decl = f"operator_override_mm_factor:{unit_factor}"
    if unit_factor is None:
        return {
            "status": "needs_unit_confirmation",
            "error": "drawing_units_unknown",
            "unit_declaration": unit_decl,
            "inventory": inv,
            "source_sha256": digest,
            "source_filename": source_filename,
            "tolerances": _tolerances_dict(gap_tol_mm, chord_dev_mm),
            "message": "Provide unit_override_mm_factor (drawing units → mm) after operator confirmation.",
            "manufacturingAuthorityStatus": "unavailable",
        }

    geom_entities, insert_warnings = _iter_geometry_entities(msp)
    geom_entities, scope_notes = _filter_entities_by_scope(
        geom_entities,
        include_layers=include_layers,
        include_handles=include_handles,
    )
    rings = _closed_polyline_rings(geom_entities, chord_dev_mm)
    # Always attempt EdgeMiner for open LINE/ARC chains; merge with polyline rings.
    exploded_rings, exploded_warnings = _edges_from_exploded(geom_entities, gap_tol_mm, chord_dev_mm)
    rings.extend(exploded_rings)

    # Scale to mm
    scale_warnings: List[str] = []
    if abs(unit_factor - 1.0) > 1e-15:
        scaled: List[ContourRing] = []
        for r in rings:
            sr = _scale_ring(r, unit_factor)
            if sr is None:
                scale_warnings.append("non_finite_geometry:scale_rejected_ring")
                continue
            scaled.append(sr)
        rings = scaled

    # Deduplicate identical rings (same rounded bbox + area)
    unique: List[ContourRing] = []
    seen = set()
    for r in rings:
        if not _ring_meaningful(r.points_mm, r.area_mm2):
            continue
        key = (
            round(r.area_mm2, 3),
            tuple(round(x, 3) for x in _bbox(r.points_mm)),
        )
        if key in seen:
            r.normalizations.append("skipped_identical_duplicate_ring")
            continue
        seen.add(key)
        unique.append(r)

    open_chains_note: List[str] = []
    open_count = 0
    for entity in geom_entities:
        if entity.dxftype() in {"LWPOLYLINE", "POLYLINE"} and not getattr(entity, "is_closed", False):
            open_count += 1
    if open_count:
        open_chains_note.append(f"open_polylines_unresolved:{open_count}")

    candidates = _classify_candidates(unique)
    raw_warnings = insert_warnings + exploded_warnings + open_chains_note + scale_warnings + scope_notes
    warning_summary = _aggregate_warnings(raw_warnings)
    blocking = [w for w in warning_summary if w.get("blocking")]
    elapsed_ms = (time.perf_counter() - t0) * 1000.0

    source_preview = (
        _source_preview_polylines(geom_entities, unit_factor, chord_dev_mm)
        if include_source_preview
        else []
    )

    return {
        "status": "success",
        "source_sha256": digest,
        "source_filename": source_filename,
        "provenance": {
            "kind": provenance_kind,
            "label": "DXF contour extraction — design/simulation only; not manufacturing approval",
            "ezdxf_version": ezdxf.__version__,
            "extractor": "dxf_contour_extract.extract_profile_contours",
            "qualified_ezdxf_runtime": "1.4.3",
        },
        "unit_declaration": unit_decl,
        "unit_to_mm_factor": unit_factor,
        "tolerances": _tolerances_dict(gap_tol_mm, chord_dev_mm),
        "inventory": inv,
        "warnings": raw_warnings,
        "warning_summary": warning_summary,
        "blocking_diagnostics": blocking,
        "ring_count": len(unique),
        "candidates": [_candidate_to_dict(c) for c in candidates],
        "candidate_count": len(candidates),
        "selection_policy": "operator_must_confirm_candidate — largest is NOT manufacturing truth",
        "scope": {
            "include_layers": list(include_layers) if include_layers else None,
            "include_handles": list(include_handles) if include_handles else None,
            "notes": scope_notes,
            "classification": (
                "layer_or_handle_scoped"
                if (include_layers or include_handles)
                else "full_modelspace_supported_edges"
            ),
            "complete_supplier_profile": False if (include_layers or include_handles) else None,
            "scope_warning": (
                "Scoped extraction may omit cavities or geometry from excluded source layers — "
                "not a complete original supplier profile reproduction."
                if (include_layers or include_handles)
                else None
            ),
        },
        "source_preview": {
            "coordinate_space": "millimetres",
            "note": "Supported source edges for overlay — not a complete DXF viewer; ARC/CIRCLE/bulge edges may be tessellated",
            "entities": source_preview,
        },
        "acceptance": {
            "contour_pending_operator_review": True,
            "auto_commercial_approval": False,
            "human_confirmation_distinct_from_discovery": True,
        },
        "performance": {
            "extract_ms": round(elapsed_ms, 3),
            "file_bytes": len(file_bytes),
            "entity_total": inv["entity_total"],
            "preview_entity_count": len(source_preview),
        },
        "manufacturingAuthorityStatus": "unavailable",
    }


def _tolerances_dict(gap_tol: float, chord_dev: float) -> Dict[str, Any]:
    return {
        "gap_tol_mm": gap_tol,
        "chord_dev_mm": chord_dev,
        "dup_vertex_mm": DUP_VERTEX_MM,
        "close_loop_mm": CLOSE_LOOP_MM,
        "min_area_mm2": MIN_AREA_MM2,
        "notes": {
            "chord_dev_mm": "ARC/CIRCLE/bulge polyline approximation bound — not fabrication tolerance",
            "gap_tol_mm": "EdgeMiner endpoint joining tolerance",
            "dup_vertex_mm": "Consecutive duplicate collapse in DXF preprocessing only",
        },
    }


def _ring_to_dict(ring: ContourRing) -> Dict[str, Any]:
    return {
        "points_mm": [{"x": p.x, "y": p.y} for p in ring.points_mm],
        "area_mm2": ring.area_mm2,
        "source_entity_handles": ring.source_entity_handles,
        "source_kinds": ring.source_kinds,
        "normalizations": ring.normalizations,
    }


def _candidate_to_dict(c: ProfileCandidate) -> Dict[str, Any]:
    return {
        "candidate_id": c.candidate_id,
        "outer": _ring_to_dict(c.outer),
        "cavities": [_ring_to_dict(x) for x in c.cavities],
        "net_area_mm2": c.net_area_mm2,
        "derived_width_mm": c.derived_width_mm,
        "derived_depth_mm": c.derived_depth_mm,
        "bbox_mm": list(c.bbox_mm),
        "containment_ok": c.containment_ok,
        "warnings": c.warnings,
    }


def measure_arc_chord_error(
    radius_mm: float,
    start_deg: float,
    end_deg: float,
    chord_dev_mm: float = CHORD_DEV_MM,
) -> Dict[str, Any]:
    """
    Independent ARC approximation quality (analytical).

    Distinguishes:
    - max_radial_error_at_vertices_mm: |r_sample - R| at tessellation vertices
    - max_sagitta_midsegment_mm: circle-to-chord distance at segment mid-angles
      (primary check against chord_dev_mm budget)
    - polyline_length_mm vs true_arc_length_mm
    Tessellation is approximation — not exact CAD arc reproduction.
    """
    doc = ezdxf.new("R2010")
    msp = doc.modelspace()
    msp.add_arc(center=(0, 0), radius=radius_mm, start_angle=start_deg, end_angle=end_deg)
    arcs = list(msp.query("ARC"))
    if not arcs:
        return {"error": "arc_missing"}
    path = make_path(arcs[0])
    pts = _flatten_path_to_points(path, chord_dev_mm)

    max_radial = 0.0
    for p in pts:
        max_radial = max(max_radial, abs(math.hypot(p.x, p.y) - radius_mm))

    # Mid-segment sagitta vs true circle (chord deviation along segments).
    max_sagitta = 0.0
    poly_len = 0.0
    for i in range(len(pts) - 1):
        a, b = pts[i], pts[i + 1]
        poly_len += math.hypot(b.x - a.x, b.y - a.y)
        ang_a = math.atan2(a.y, a.x)
        ang_b = math.atan2(b.y, b.x)
        # unwrap short arc between a and b
        d = ang_b - ang_a
        while d <= -math.pi:
            d += 2 * math.pi
        while d > math.pi:
            d -= 2 * math.pi
        mid = ang_a + d * 0.5
        true_mid = Point2(radius_mm * math.cos(mid), radius_mm * math.sin(mid))
        # distance from true_mid to chord ab
        abx, aby = b.x - a.x, b.y - a.y
        ab_len2 = abx * abx + aby * aby
        if ab_len2 < 1e-30:
            continue
        t = ((true_mid.x - a.x) * abx + (true_mid.y - a.y) * aby) / ab_len2
        t = max(0.0, min(1.0, t))
        proj = Point2(a.x + t * abx, a.y + t * aby)
        sag = math.hypot(true_mid.x - proj.x, true_mid.y - proj.y)
        max_sagitta = max(max_sagitta, sag)

    span_rad = math.radians(end_deg - start_deg)
    true_len = abs(span_rad) * radius_mm
    within = max_sagitta <= chord_dev_mm * 1.05 + 1e-9
    return {
        "radius_mm": radius_mm,
        "chord_dev_mm": chord_dev_mm,
        "segment_count": max(0, len(pts) - 1),
        "max_radial_error_at_vertices_mm": max_radial,
        "max_radial_error_mm": max_radial,  # backward-compatible alias
        "max_sagitta_midsegment_mm": max_sagitta,
        "polyline_length_mm": poly_len,
        "true_arc_length_mm": true_len,
        "arc_length_abs_error_mm": abs(poly_len - true_len),
        "within_chord_budget": within,
        "notes": {
            "chord_dev_mm": "Bound on mid-segment sagitta — not fabrication tolerance",
            "exact_arc": False,
        },
    }
