# FP-DXF-001 — Muse Spark Review Packet

| Field | Value |
| --- | --- |
| Document ID | FP-DXF-001-MUSE |
| Companion | `docs/engineering/FP-DXF-001-extraction-qualification.md` |
| Date (UTC) | 2026-12-15T11:12:00Z |
| Studio checkpoint | `f9248267` |
| FP-3D + CLOSE checkpoint | `e099db01` |
| FP-3D-001-CLOSE checksum | `6ef5747eca7651a164180ca975aca8025e2eb25c398da0a3bd6cd202b863b203` |
| Status | **PENDING INDEPENDENT VALIDATION** |

**Software qualification only — not physical manufacturing certification.**

---

## Ask of Muse Spark

1. Confirm Fixture A independent geometry (60×60 − 10×10 = 3500 mm²) is the correctness oracle — not parser output self-check.
2. Confirm Fixture B (`MC 103.dxf`, sha256 `72edd4d0…`) is correctly classified **source-file geometry only**, not manufacturer-approved.
3. Confirm extraction reuses ezdxf **1.4.3** EdgeMiner/EdgeSmith + existing `Profile.contourGeometry` / `validateProfileContour` without weakening topology rejection or elevating manufacturing authority.
4. Confirm multi-candidate drawings do not auto-select the largest contour as manufacturing truth; single-candidate Studio apply is the only automatic contour attach.
5. Confirm DXF-T13 reaches the production contour-derived extrusion path (`contour_derived`), not a standalone parser image.
6. Confirm historical contourless fingerprint `7a6d715e…` (`kompen_60_eco`) is unchanged (DXF-T14).
7. Confirm no dependency upgrade, migration, CAD kernel, manufacturing formula/authority change, deploy, or bulk catalogue onboarding occurred.
8. Confirm arc tessellation is chord-bounded approximation with provenance retained — not claimed exact curved manufacturing geometry.
9. Confirm browser operator release remains **UNVERIFIED**.

---

## Evidence pointers

| Artifact | Path |
| --- | --- |
| Qualification report | `docs/engineering/FP-DXF-001-extraction-qualification.md` |
| Extractor | `python_backend/core/dxf_contour_extract.py` |
| API | `python_backend/apis/v2/profile_import.py` (`/extract-contours`) |
| Bridge | `src/lib/fabricator/dxf/dxfContourBridge.ts` |
| Studio hook | `DXFProfileImporter.tsx`, `RoleManager.tsx` |
| Python tests | `python_backend/tests/test_fp_dxf_001_extract.py` |
| TS tests | `src/tests/fabricator/fpDxf001/fpDxf001.bridge.test.ts` |
| Metrics | `.artifacts/fp-dxf-001/extract-metrics.json` |
| Manifest | `.artifacts/fp-dxf-001/evidence-manifest.CHECKSUM.txt` |

---

## Suggested verdict language

- **PASS** — extract→validate→extrude slice correct for Fixture A; Fixture B source-file-only; authority unavailable; regressions green.
- **CONDITIONAL PASS** — engineering OK; list multi-candidate UI / OEM dimension / browser gaps.
- **FAIL** — if largest contour is treated as manufacturing truth, validator weakened, authority elevated, Fixture B claimed OEM-approved, or extrusion path not reached.

STATUS: **PENDING INDEPENDENT VALIDATION.**
