"""
FP-DXF-001 Fixture A — analytical synthetic DXF.

Reproducibility policy (FP-DXF-001-CLOSE):
- Tests MUST load the immutable checked-in bytes via load_fixture_a().
- Do NOT call saveas during routine regression (volatile DXF metadata changes SHA).
- Rebuild only via `python -m tests.fixtures.create_fp_dxf_001_fixtures --write`
  when intentionally refreshing the tracked fixture (record new raw SHA + geometry).
"""

from __future__ import annotations

import argparse
import hashlib
from pathlib import Path

import ezdxf

OUT = Path(__file__).resolve().parent / "fp_dxf_001_synthetic.dxf"

# Canonical geometry expectations (independent of volatile DXF header fields).
CANONICAL_PRIMARY_NET_AREA_MM2 = 3500.0
CANONICAL_PRIMARY_OUTER_AREA_MM2 = 3600.0
CANONICAL_PRIMARY_CAVITY_AREA_MM2 = 100.0
CANONICAL_PRIMARY_WIDTH_MM = 60.0
CANONICAL_PRIMARY_DEPTH_MM = 60.0


def load_fixture_a() -> Path:
    """Read the immutable checked-in fixture. Never regenerates."""
    if not OUT.exists():
        raise FileNotFoundError(
            f"Missing checked-in Fixture A at {OUT}. "
            "Rebuild intentionally with --write, then commit the bytes."
        )
    return OUT


def fixture_a_bytes() -> bytes:
    return load_fixture_a().read_bytes()


def fixture_a_raw_sha256() -> str:
    return hashlib.sha256(fixture_a_bytes()).hexdigest()


def build_fixture_a_document():
    """Construct the analytical document (for intentional writes only)."""
    doc = ezdxf.new("R2010")
    doc.header["$INSUNITS"] = 4  # millimetres
    # Avoid volatile authoring metadata that churns file hashes.
    doc.header["$LASTSAVEDBY"] = "FP-DXF-001-SYNTHETIC"
    msp = doc.modelspace()

    msp.add_lwpolyline(
        [(0, 0), (60, 0), (60, 60), (0, 60)],
        close=True,
        dxfattribs={"layer": "PROFILE"},
    )
    msp.add_lwpolyline(
        [(20, 20), (30, 20), (30, 30), (20, 30)],
        close=True,
        dxfattribs={"layer": "PROFILE"},
    )
    msp.add_lwpolyline(
        [(100, 0), (140, 0), (140, 40), (100, 40)],
        close=True,
        dxfattribs={"layer": "PROFILE2"},
    )
    msp.add_lwpolyline(
        [(100, 0), (140, 0), (140, 40), (100, 40)],
        close=True,
        dxfattribs={"layer": "PROFILE2"},
    )
    msp.add_text("IGNORE_TITLE_BLOCK", dxfattribs={"height": 5, "layer": "ANNOTATION"}).set_placement(
        (0, 80)
    )
    msp.add_line((200, 200), (210, 210), dxfattribs={"layer": "CONSTRUCTION"})
    msp.add_line((200, 0), (220, 0), dxfattribs={"layer": "EXPLODED"})
    msp.add_line((220, 20), (220, 0), dxfattribs={"layer": "EXPLODED"})
    msp.add_line((220, 20), (200, 20), dxfattribs={"layer": "EXPLODED"})
    msp.add_line((200, 0), (200, 20), dxfattribs={"layer": "EXPLODED"})
    msp.add_arc(center=(300, 0), radius=10, start_angle=0, end_angle=90, dxfattribs={"layer": "ARC_REF"})
    return doc


def write_fixture_a() -> Path:
    """Intentional rebuild — updates tracked bytes; record new raw SHA in evidence."""
    doc = build_fixture_a_document()
    OUT.parent.mkdir(parents=True, exist_ok=True)
    doc.saveas(OUT)
    return OUT


# Backward-compatible name used by older call sites — read-only.
def build_fixture_a() -> Path:
    return load_fixture_a()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--write", action="store_true", help="Overwrite checked-in fixture bytes")
    args = parser.parse_args()
    if args.write:
        path = write_fixture_a()
        print(path)
        print("sha256", hashlib.sha256(path.read_bytes()).hexdigest())
    else:
        path = load_fixture_a()
        print(path)
        print("sha256", hashlib.sha256(path.read_bytes()).hexdigest())
