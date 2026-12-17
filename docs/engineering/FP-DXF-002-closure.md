# FP-DXF-002-CLOSE — Interactive Recognition Workspace Closure

| Field | Value |
| --- | --- |
| Document ID | FP-DXF-002-CLOSE |
| Date (UTC) | 2026-12-15T12:15:00Z |
| Worktree | `C:\projects\almona-fp-qs-001a` |
| Branch | `engineering/fp-qs-001a` |
| DXF-001/CLOSE checkpoint (HEAD at start) | `a80f19d8964d293cf631b568afceb63352fa3d04` |
| Prior FP-DXF-002 checksum | `dd8c8788f465de84737bd5bb00de2f850450734e822696c090cfc8884bdb624f` |
| Muse prior verdict | **CONDITIONAL PASS** |
| Evidence | `.artifacts/fp-dxf-002-close/` |
| Detached checksum | `.artifacts/fp-dxf-002-close/evidence-manifest.CHECKSUM.txt` |
| Golden contourless fingerprint | `7a6d715e49edbc2636b0899a3b3fa325dca90cdfc46a452de1741edb76b880eb` (preserved) |
| Browser / durable server | **Separate gates — UNVERIFIED / UNQUALIFIED** |
| Manufacturing authority | **unavailable** |
| Commercial qualification | **BLOCKED** |
| Status | **CLOSURE COMPLETE — PENDING independent Muse Spark delta review** |

**Software qualification only — not physical manufacturing certification.**

No automatic commit, push, merge, or deployment. Bytecode / secrets / unrelated artifacts excluded from evidence inventory.

---

## 1. Baseline preservation

| Item | Confirmed |
| --- | --- |
| HEAD | `a80f19d8` (DXF-001 + CLOSE checkpoint) |
| Dirty tree | FP-DXF-002 + CLOSE sources/docs/tests (see status); no bytecode in scope |
| Prior FP-DXF-002 evidence | Preserved under `.artifacts/fp-dxf-002/` |
| FP-QS / Studio / FP-3D / DXF-001 | Regressions green (150 vitest incl. manufacturing fail-closed) |

---

## 2. Exact corrections

### 2.1 Datum validation (`confirmSelectedCandidate`)

- `parseDatumCoordinate` / `validateDatumMm` reject missing, empty, non-numeric, bool, NaN, ±Infinity, and out-of-bounds values.
- `translateCandidateToDatum` requires finite deltas and finite/bounded transformed coordinates (`MAX_ABS_COORD_MM`).
- `validateProfileContour` runs on the **transformed** contour before confirmation.
- UI datum fields use string drafts + actionable `datumError`; invalid input blocks confirm and does not call `onConfirmedProfile` or publish a revision.

### 2.2 Explicit candidate selection

- Confirmation requires `selectedCandidateId`.
- Candidate must belong to the current extract (`selected_candidate_not_in_current_extract`).
- `decideContourAcceptance({ requireExplicitCandidate: true })` disables single-candidate fallthrough on the recognition confirm path.
- Discovery / selection / validation / confirmation / save remain distinct phases.

### 2.3 Save boundary (`validateConfirmedGeometryForSave`)

Before `commitWorkshopEngineeringRevision`, verifies:

- Confirmation present and not stale  
- Selected candidate + source SHA + units + scope fingerprint match  
- Datum / orientation / role match  
- Contour present, finite/bounded coords  
- `validateProfileContour` on confirmed geometry  
- Contour fingerprint match  
- No blocking diagnostics  

Failed gate does not publish a revision or mutate historical configs.

### 2.4 Scope and presentation

- Scoped extracts set `scope.classification = layer_or_handle_scoped`, `complete_supplier_profile = false`, and an explicit `scope_warning`.
- CSV layer/handle transport rejects empty segments; comma-in-name is unsupported for this contract (API 400 / client throw).
- LINE / straight LWPOLYLINE labeled `source_edge`; ARC/CIRCLE/bulge `source_edge_tessellated`.
- Removed redundant blocking→discovered branch noise in `sessionFromExtract` (blocking still enforced at confirm).
- Replaced vacuous T02/T05 assertions with source-handle identity and mm viewBox/extent expectations.

---

## 3. Negative-test evidence (actual)

| Case | Result |
| --- | --- |
| NaN / ±Inf / malformed / missing datum | Rejected (`parseDatumCoordinate` / `validateDatumMm`) |
| Finite input → OOB transformed geometry | Rejected (`transformed_coords_non_finite_or_oob`) |
| Valid translation | Topology OK; area preserved (3500 mm²) |
| Confirm without selection (single-candidate extract) | `explicit_selection_required`; no confirmation |
| Selection not in current extract | `selected_candidate_not_in_current_extract` |
| NaN datum confirm | Rejected; no callback acceptance |
| Corrupted contour at save | Save rejected; history empty; golden fingerprint preserved |
| Valid confirm + save | New revision; `kompen_60_eco` fingerprint unchanged |
| Scoped classification | `layer_or_handle_scoped`; commercial not approved |
| API empty CSV segment | HTTP 400 `invalid_include_layers` |
| Manufacturing authority | `unavailable` |

---

## 4. Verification commands and results

```text
cd python_backend && python -m pytest tests/test_fp_dxf_001_extract.py -v
# 30 passed

npx vitest run src/tests/fabricator/fpDxf002 src/tests/fabricator/fpDxf001 \
  src/tests/fabricator/fp3d001 src/tests/fabricator/fpQs001a \
  src/tests/fabricator/fpStudio001 src/tests/fabricator/fpStudio002 \
  src/tests/fabricator/fpStudio003 src/tests/fabricator/gate2ManufacturingTruth.test.ts
# 12 files, 150 passed

npm run type-check          # PASS
npm run lint -- --quiet     # 0 errors
npm run validate:constitutional  # PASS
```

---

## 5. Changed-file inventory

| Path | Role |
| --- | --- |
| `src/lib/fabricator/dxf/dxfRecognitionSession.ts` | Datum/selection/save gates |
| `src/lib/fabricator/dxf/dxfContourBridge.ts` | `requireExplicitCandidate`; scope types |
| `src/components/fabricator/smartscan/DxfProfileRecognitionWorkspace.tsx` | UI validation / scoped messaging |
| `python_backend/core/dxf_contour_extract.py` | Scope classification; edge labels |
| `python_backend/apis/v2/profile_import.py` | CSV scope rejection |
| `python_backend/tests/test_fp_dxf_001_extract.py` | Comma/scope tests |
| `src/tests/fabricator/fpDxf002/fpDxf002.close.test.ts` | CLOSE negatives |
| `src/tests/fabricator/fpDxf002/fpDxf002.workspace.test.ts` | T02/T05 strengthened |
| `docs/engineering/FP-DXF-002-closure.md` | This document |

---

## 6. Muse Spark delta packet (concise)

1. Confirm transformed-contour validation (not only pre-transform) before confirmation.  
2. Confirm no single-candidate auto-confirm without `selectedCandidateId`.  
3. Confirm save re-validates geometry/identity/scope — fingerprint alone insufficient.  
4. Confirm scoped extracts are labeled incomplete vs supplier profile; no commercial auto-approval.  
5. Confirm golden fingerprint preserved; authority unavailable; browser/server still separate gates.  
6. Confirm no new deps/formulas/authority/migrations/cache/deploy/catalogue onboarding.

Suggested verdict: **PASS** (closure) or **CONDITIONAL PASS** if only browser/OEM gaps remain explicit.

STATUS: **PENDING INDEPENDENT VALIDATION (delta).**
