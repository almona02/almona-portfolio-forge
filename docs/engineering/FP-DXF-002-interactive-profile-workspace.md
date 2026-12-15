# FP-DXF-002 — Interactive Industrial Profile Recognition Workspace

| Field | Value |
| --- | --- |
| Document ID | FP-DXF-002 |
| Date (UTC) | 2026-12-15T11:50:00Z |
| Worktree | `C:\projects\almona-fp-qs-001a` |
| Branch | `engineering/fp-qs-001a` |
| DXF-001/CLOSE checkpoint | `a80f19d8964d293cf631b568afceb63352fa3d04` |
| FP-3D checkpoint | `e099db0187193994a36a201144c8ac7b9a55a198` |
| Studio checkpoint | `f9248267dbdf15521f4a79dc941d1f7329d9939f` |
| FP-DXF-001-CLOSE checksum | `144b0cf7fd20652e1fac48c6ecf286b41d555885e91b4d1672d68a1509f75407` |
| Evidence | `.artifacts/fp-dxf-002/` |
| Detached checksum | `.artifacts/fp-dxf-002/evidence-manifest.CHECKSUM.txt` |
| Browser / operator release | **OPERATOR RELEASE BLOCKED — BROWSER INTERACTION UNVERIFIED** |
| Commercial qualification | **BLOCKED** |
| Manufacturing authority | **unavailable** |
| Status | **PENDING INDEPENDENT VALIDATION** |

**Software qualification only — not physical manufacturing certification.**

---

## 1. Exact implementation baseline

| Item | Value |
| --- | --- |
| HEAD before FP-DXF-002 work | `a80f19d8` (owner-authorized DXF-001 + CLOSE checkpoint) |
| Checkpoint message | `checkpoint: FP-DXF-001 extraction and CLOSE validation foundation` |
| Inventory | Docs, extractor, API, bridge, RoleManager, importer, fixtures, golden JSON, CLOSE tests — **no** bytecode / secrets / `.agents` |
| Push / merge / deploy | **None** |
| Workshop history | Preserved |

---

## 2. Architecture reused

| Path | Role |
| --- | --- |
| `DXFProfileImporter.tsx` | Existing upload/ingest (unchanged contract) |
| `DxfProfileRecognitionWorkspace.tsx` | **New** interactive workspace mounted in ProfileTuningStudio Smartscan |
| `ProfileTuningStudio.tsx` | Host surface |
| `dxfContourBridge.ts` / `decideContourAcceptance` | Confirmation gate |
| `dxfRecognitionSession.ts` | Session phases, stale binding, workshop save |
| `dxfSourceViewModel.ts` | Shared mm viewBox / overlay paths |
| `/profile-import/extract-contours` | Extended with `include_layers` / `include_handles` + `source_preview` |
| `dxf_contour_extract.py` | Same extractor (scoped filter — not a second engine) |
| `validateProfileContour` / `generateProfileCrossSection` / Window3D path | Contour-derived preview |
| `commitWorkshopEngineeringRevision` | New revision without historical overwrite |
| `CatalogResolver` / `fingerprintPackProfileGeometry` | Historical identity |

No parallel Profile Studio, CAD kernel, or catalog model.

---

## 3. Operator workflow

1. Upload authorized DXF in Recognition Workspace  
2. Optional unit→mm override when unitless  
3. Extract → candidate explorer populated  
4. Source-edge overlay (mm) + candidate outer/cavity overlays  
5. Hover/select candidates (largest **not** auto-selected)  
6. Inspect dimensions, area, cavities, units, handles, diagnostics  
7. Toggle layers; optional re-extract on visible layers (scoped)  
8. Adjust datum (translation) / profile role  
9. Confirm → `decideContourAcceptance(operatorConfirmed: true)`  
10. Preview representation label via `generateProfileCrossSection`  
11. Save → `commitWorkshopEngineeringRevision` (design/simulation only)

States remain distinct: discovery → selected → confirmed → saved; manufacturing authority unavailable; commercial blocked.

---

## 4. Visualization and coordinates

- Overlay entities and candidates share **millimetre** space after unit conversion (`source_preview.coordinate_space = millimetres`).
- SVG paths flip Y for display; viewBox computed from mm extents.
- Source edges labeled tessellated where curves exist — **not** a complete original DXF viewer.
- Unsupported inventory types listed honestly.
- Fit drawing / fit candidate / zoom / pan provided.

---

## 5. Confirmation semantics

Confirmation binds: source SHA, filename, unit factor, candidate id + fingerprint, datum, orientation, role.

Any change invalidates confirmation (`isConfirmationStale` / cleared on datum/role/select).

Blocking diagnostics cannot be overridden by confirm click.

Confirmed profile still requires topology validation; commercial qualification remains blocked.

---

## 6. Historical revision behavior

`saveConfirmedContourWorkshopRevision` allocates a **new** workshop version via existing commit API; does not overwrite referenced historical rows. Failed save does not publish binding. Durable server persistence **UNQUALIFIED**. Catalog contourless `kompen_60_eco` fingerprint unchanged (`7a6d715e…`).

---

## 7. Fixtures

| Fixture | Use |
| --- | --- |
| A immutable synthetic | Multi-candidate; 3500 mm² confirm/extrude/save (DXF2 tests) |
| B MC 103 | Ambiguity / non-OEM (sheet-scale candidates not manufacturer-qualified) |
| C | Not introduced (no authorized documented supplier drawing beyond B) |

---

## 8. UI reachability

Mounted at **Profile Tuning Studio → Smartscan → DXF Direct Import card** below existing importer (`ProfileTuningStudio.tsx`).

Authenticated full-browser demo: **UNVERIFIED** (no Playwright/operator run in this slice).

---

## 9. Verification

```text
cd python_backend && python -m pytest tests/test_fp_dxf_001_extract.py -v
# 29 passed (includes scoped layer test)

npx vitest run src/tests/fabricator/fpDxf002 src/tests/fabricator/fpDxf001 \
  src/tests/fabricator/fp3d001 src/tests/fabricator/fpQs001a \
  src/tests/fabricator/fpStudio001 src/tests/fabricator/fpStudio002 \
  src/tests/fabricator/fpStudio003 src/tests/fabricator/gate2ManufacturingTruth.test.ts
# 11 files, 138 passed

npm run type-check   # PASS
npm run lint         # 0 errors
npm run validate:constitutional  # PASS
```

---

## 10. Performance

| Operation | Note |
| --- | --- |
| Fixture A extract + preview | Sub-10 ms class (prior CLOSE metrics) |
| Viewer | Overlay from extract response — no re-extract on pan/zoom/hover |
| Scoped re-extract | Explicit button only |

Existing file/entity/block caps preserved.

---

## 11. Remaining limitations

- Not a full CAD DXF viewer (no paperspace, dims as geometry, OLE, etc.).
- Authenticated browser operator release **BLOCKED / UNVERIFIED**.
- Workshop pack must be supplied for revision save from SystemPackTuningStudio; ProfileTuningStudio confirm updates open profile draft + dirty flag.
- Arabic RTL: layout uses logical `start`/`me` classes; full RTL browser capture unverified.
- No FP-ALU-001 / bulk catalogue / commercial approval.

---

## 12. Changed-file inventory (FP-DXF-002)

| Path | Change |
| --- | --- |
| `src/components/fabricator/smartscan/DxfProfileRecognitionWorkspace.tsx` | Interactive workspace |
| `src/lib/fabricator/dxf/dxfRecognitionSession.ts` | Session / confirm / save |
| `src/lib/fabricator/dxf/dxfSourceViewModel.ts` | View transforms |
| `src/lib/fabricator/dxf/dxfContourBridge.ts` | Preview/inventory types |
| `src/components/fabricator/tuning/ProfileTuningStudio.tsx` | Mount |
| `python_backend/core/dxf_contour_extract.py` | Scope + source_preview |
| `python_backend/apis/v2/profile_import.py` | Form scope fields |
| `python_backend/tests/test_fp_dxf_001_extract.py` | Scoped test |
| `src/tests/fabricator/fpDxf002/fpDxf002.workspace.test.ts` | DXF2-T* |
| `docs/engineering/FP-DXF-002-*.md` | This packet |

---

## 13. Acceptance matrix

| ID | Result |
| --- | --- |
| DXF2-T01 | PASS |
| DXF2-T02/T03 | PASS |
| DXF2-T04 | PASS (scoped layer extract pytest) |
| DXF2-T05 | PASS |
| DXF2-T06/T07 | PASS |
| DXF2-T08 | PASS |
| DXF2-T09/T11 | PASS |
| DXF2-T10 | PASS |
| DXF2-T12 | PASS |
| DXF2-T13 | PASS |
| DXF2-T14 | PASS (138 regressions) |
| DXF2-T15 | PASS |
| Browser | **UNVERIFIED** |

STATUS: **PENDING INDEPENDENT VALIDATION.**
