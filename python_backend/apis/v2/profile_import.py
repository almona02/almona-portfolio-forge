"""
Minimal CAD profile import endpoint.

DXF/DWG path is enabled with certified CAD accuracy. Other source types are
stubbed for future expansion to PDF and image-based ingestion.

FP-DXF-001 adds /extract-contours for candidate ProfileContourGeometry rings
without replacing the legacy metrics ingest contract.
"""

from typing import Literal, Optional, Union

from fastapi import APIRouter, File, HTTPException, UploadFile, Form

from core.cad_ingest import CadProfileIngestor
from core.dxf_contour_extract import (
    MAX_FILE_BYTES,
    extract_profile_contours,
    parse_unit_override_mm_factor,
)

router = APIRouter(prefix="/profile-import", tags=["Profile Import"])


@router.post("/ingest")
async def ingest_profile(
    file: UploadFile = File(...),
    source_type: Literal["dxf", "dwg", "pdf", "image"] = "dxf",
    material_type: Literal["aluminium", "upvc"] = "aluminium",
):
    """
    Unified profile import endpoint. DXF/DWG is implemented; PDF/image are stubs.
    """

    if not file.filename:
        raise HTTPException(status_code=400, detail="No filename provided")

    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Empty file")

    if source_type in ("dxf", "dwg"):
        ingestor = CadProfileIngestor(material_type=material_type)
        result = ingestor.process_dxf(content)

        if result.get("status") != "success":
            raise HTTPException(status_code=400, detail=result.get("error", "CAD ingestion failed"))

        result["egyptian_context"] = {
            "import_method": "cad_direct",
            "suitable_for_nafeza": True,
        }
        return result

    if source_type == "pdf":
        return {
            "status": "pending",
            "message": "PDF import not yet implemented",
            "accuracy_score": 0.0,
            "confidence": "not_implemented",
        }

    if source_type == "image":
        return {
            "status": "pending",
            "message": "Use SmartScan for image ingestion",
            "accuracy_score": 0.0,
            "confidence": "use_smartscan_endpoint",
        }

    raise HTTPException(status_code=400, detail=f"Unsupported source type: {source_type}")


@router.post("/extract-contours")
async def extract_contours(
    file: UploadFile = File(...),
    unit_override_mm_factor: Optional[str] = Form(default=None),
    include_layers: Optional[str] = Form(default=None),
    include_handles: Optional[str] = Form(default=None),
):
    """
    FP-DXF-001/002 — Extract closed contour candidates (outer + cavities).

    Does not auto-select manufacturing truth. Does not grant manufacturing authority.
    Operator must confirm units when the drawing is unitless.

    unit_override_mm_factor: omitted ⇒ use drawing units / may need confirmation.
    Invalid supplied override ⇒ 400 (never treated as omitted).

    include_layers / include_handles: optional CSV scope for operator isolation
    (same extractor — not a second service).
    """
    if not file.filename:
        raise HTTPException(status_code=400, detail="No filename provided")
    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Empty file")
    if len(content) > MAX_FILE_BYTES:
        raise HTTPException(status_code=413, detail=f"File exceeds {MAX_FILE_BYTES} bytes")

    # Distinguish omitted vs invalid. Empty form field after strip → treat as omitted
    # only when the key was not meaningfully supplied; Form(None) stays None.
    override_raw: Union[str, None] = unit_override_mm_factor
    if isinstance(override_raw, str) and override_raw.strip() == "":
        override_raw = None

    parsed, parse_err = parse_unit_override_mm_factor(override_raw)
    if parse_err:
        raise HTTPException(status_code=400, detail=parse_err)

    # CSV transport cannot unambiguously encode layer/handle names that contain commas.
    # Reject unsupported names pending a separately authorized transport improvement.
    def _parse_csv_ids(raw: Optional[str], *, field: str) -> Optional[list[str]]:
        if raw is None or str(raw).strip() == "":
            return None
        parts = [p.strip() for p in str(raw).split(",") if p.strip()]
        # Reconstructing with join must round-trip; a comma inside a token is impossible to
        # detect after split — require callers to avoid commas in names for this transport.
        # Explicit rejection: empty tokens after split already dropped; if original contains
        # consecutive commas or trailing commas with empty segments, reject.
        if ",," in str(raw) or str(raw).strip().startswith(",") or str(raw).strip().endswith(","):
            raise HTTPException(
                status_code=400,
                detail=f"invalid_{field}:empty_csv_segment",
            )
        for part in parts:
            if "," in part:
                raise HTTPException(
                    status_code=400,
                    detail=f"invalid_{field}:comma_in_name_unsupported",
                )
        return parts or None

    try:
        layers = _parse_csv_ids(include_layers, field="include_layers")
        handles = _parse_csv_ids(include_handles, field="include_handles")
    except HTTPException:
        raise

    result = extract_profile_contours(
        content,
        unit_override_mm_factor=parsed,
        source_filename=file.filename,
        provenance_kind="source_file_geometry",
        include_layers=layers,
        include_handles=handles,
        include_source_preview=True,
    )
    if result.get("status") == "error":
        raise HTTPException(status_code=400, detail=result.get("error", "contour extraction failed"))
    return result
