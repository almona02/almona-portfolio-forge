# FP-DXF-001 — Deterministic Industrial DXF Profile Extraction Qualification

| Field | Value |
| --- | --- |
| Document ID | FP-DXF-001 |
| Date (UTC) | 2026-12-15T11:12:00Z |
| Worktree | `C:\projects\almona-fp-qs-001a` |
| Branch | `engineering/fp-qs-001a` |
| HEAD (pre-DXF checkpoint) | `e099db0187193994a36a201144c8ac7b9a55a198` |
| Studio checkpoint | `f9248267dbdf15521f4a79dc941d1f7329d9939f` |
| FP-3D-001-CLOSE checksum | `6ef5747eca7651a164180ca975aca8025e2eb25c398da0a3bd6cd202b863b203` |
| Evidence | `.artifacts/fp-dxf-001/` |
| Detached checksum | `.artifacts/fp-dxf-001/evidence-manifest.CHECKSUM.txt` |
| Manufacturing authority | **unavailable** (unchanged) |
| Commercial manufacturer approval | **Not claimed** — Fixture B is **source-file geometry only** |
| Status | **PENDING INDEPENDENT VALIDATION** |

**Software qualification only — not physical manufacturing certification.**

DXF extraction qualification does **not** establish physical manufacturing accuracy.

---

## 1. Exact implementation baseline

| Item | Value |
| --- | --- |
| Branch / worktree | `engineering/fp-qs-001a` @ `C:\projects\almona-fp-qs-001a` |
| Accepted Studio checkpoint | `f9248267` — `checkpoint: Studio 002/002R/CLOSE/003 engineering baseline` |
| Accepted FP-3D + CLOSE checkpoint | `e099db01` — `checkpoint: FP-3D-001 contour geometry and CLOSE validation` |
| FP-3D-001-CLOSE evidence | `.artifacts/fp-3d-001-close/evidence-manifest.CHECKSUM.txt` = `6ef5747e…b203` |
| Push / merge / deploy | **None** |
| Workshop history | **Preserved** (not cleared) |
| Dependency upgrades | **None** (ezdxf pins unchanged) |

### FP-3D source/test preservation (unchanged contract)

| Path | Role |
| --- | --- |
| `src/lib/3d/profileContourGeometry.ts` | Contour contract + `validateProfileContour` (strict containment) |
| `src/lib/3d/windowGeometry.ts` | Contour-derived frame extrusion path |
| `src/tests/fabricator/fp3d001/fp3d001.geometry.test.ts` | G3D-T01–T12 + CLOSE topology |
| Golden contourless fingerprint | `7a6d715e49edbc2636b0899a3b3fa325dca90cdfc46a452de1741edb76b880eb` (`kompen_60_eco`) |

DXF work adds provenance kind `source_file_geometry` only; validator rejection rules are **not** weakened.

---

## 2. Existing architecture reused

| Asset | Status | Role in this slice |
| --- | --- | --- |
| `CadProfileIngestor` / `/profile-import/ingest` | Operational (metrics/heuristics) | Unchanged legacy ingest |
| **New** `core/dxf_contour_extract.py` | Operational | Contour candidates (EdgeMiner/EdgeSmith) |
| `/profile-import/extract-contours` | Operational | API beside ingest — not a second engine for metrics |
| `multiProfileDXFExtractor.ts` | Heuristic client multi-profile | Still used for legacy multi-profile UI |
| Profile Studio `DXFProfileImporter` | Extended | Best-effort contour extract + operator toasts |
| `RoleManager` → Profile | Extended | Applies contour **only** when exactly one candidate |
| `Profile.contourGeometry` | Reused | mm rings + provenance |
| `validateProfileContour` | Reused, unchanged strictness | Gate before extrusion |
| `CatalogResolver` / `StudioEngineeringBinding` | Reused | Historical fingerprints preserved |
| Contour → `generateProfileCrossSection` / sliding-2s | Reused | Production geometry path |

**Not created:** second CAD kernel, parallel catalogue, DB migration, dormant geometry-cache activation.

---

## 3. Actual dependency versions

| Environment | Declared | Runtime used here |
| --- | --- | --- |
| Installed Python (`import ezdxf`) | — | **1.4.3** |
| `requirements-runtime.txt` / `requirements-prod.txt` | `ezdxf==1.4.3` | Matches |
| `requirements.txt` | `ezdxf==1.1.4` | Declared older — **not upgraded** |
| `requirements-production.txt` | `ezdxf==1.1.0` | Declared older — **not upgraded** |

### Capability vs 1.4.3 (verified in code, not newer docs)

| Capability | Available |
| --- | --- |
| EdgeMiner / EdgeSmith | Yes (`ezdxf.edgeminer`, `ezdxf.edgesmith`) |
| ARC / CIRCLE flattening | Yes (`ezdxf.path.make_path` + `flattening(distance=…)`) |
| LWPOLYLINE / POLYLINE bulges | Yes (via `make_path`) |
| INSERT virtual_entities transforms | Yes (translation, rotation, reflection, uniform scale) |
| Non-uniform XY scale | Reported — not silently accepted as manufacturing truth |
| OCS/WCS exotic 3D | Unsupported 3D solids rejected; no silent projection |
| `$INSUNITS` | Mapped; unitless → `needs_unit_confirmation` |

**Upgrade proposal:** none for this slice. Aligning older requirement pins to 1.4.3 is a separate approval item.

---

## 4. Source drawing inventory (Fixture B — MC 103)

| Field | Value |
| --- | --- |
| Original filename | `MC 103.dxf` |
| Path | `public/PROFILES/MC 103.dxf` |
| SHA-256 | `72edd4d0ab546946488c1d4ea4ea22003cae6c56dc4951b505198e9ae2b36962` |
| DXF version | AC1018 |
| Layouts | `Model`, `Layout1` |
| `$INSUNITS` | `0` (unitless) — operator override `1.0` (treat as mm) for extract |
| Entity total | 169 |
| Entity types | TEXT 22, MTEXT 32, LWPOLYLINE 21, LINE 5, DIMENSION 87, HATCH 1, OLE2FRAME 1 |
| Layers (sample) | DIM, TEXT, 0, FRAME 025, 1 |
| Unsupported / non-contour | DIMENSION, HATCH, TEXT, MTEXT, OLE2FRAME (reported; excluded from edges) |
| INSERT blocks | None in modelspace inventory |
| Provenance class | **source-file geometry only** — not manufacturer-approved |
| Manufacturer / system | **Not established** from drawing metadata alone |
| Profile code | Filename suggests “MC 103”; **not** treated as OEM certification |
| Representative candidate (after override) | ~56 × 134 mm AABB, net area ≈ 1391 mm² (design/simulation) |

Annotations and dimensions are excluded from contour candidates. Largest candidate is **not** manufacturing truth.

---

## 5. Fixture provenance

### Fixture A — Analytical synthetic

| Field | Value |
| --- | --- |
| Generator | `python_backend/tests/fixtures/create_fp_dxf_001_fixtures.py` |
| Output | `python_backend/tests/fixtures/fp_dxf_001_synthetic.dxf` |
| SHA-256 (generated) | `cf4e99ea9e4a5422a371d31212c9fa7da43183a237c690e72e360ecf67d7d29f` |
| Units | `$INSUNITS=4` millimetres |
| Independent expectation | Outer 60×60 (3600 mm²) − cavity 10×10 (100 mm²) = **3500 mm²** net |
| Also contains | Second 40×40 candidate, duplicate LWPOLYLINE, reversed LINE chain 20×20, TEXT, construction LINE, reference ARC r=10 |

### Fixture B — Real drawing

Classified **source-file geometry only** (see §4). Do not claim manufacturer approval.

---

## 6. Extraction algorithm and tolerances

Pipeline: untrusted bytes → size/entity caps → ezdxf read → inventory → unit resolve → INSERT `virtual_entities` expand → closed LWPOLYLINE/POLYLINE rings + EdgeMiner loops → scale to mm → duplicate-ring skip → containment classify (outers + cavities) → candidates (operator must confirm).

| Tolerance | Value | Meaning |
| --- | --- | --- |
| `gap_tol_mm` | 0.05 | EdgeMiner endpoint join |
| `chord_dev_mm` | 0.05 | ARC/CIRCLE/bulge flattening chord deviation (**not** fabrication tol) |
| `dup_vertex_mm` | 1e-4 | Consecutive duplicate vertex collapse |
| `close_loop_mm` | 1e-3 | Treat near-closed open polyline as closed |
| `min_area_mm2` | 1.0 | Noise ring filter |
| Caps | 10 MiB / 50k entities / 64 candidates / insert depth 8 / 20k virtual ents | Untrusted input |

Normalizations affecting selected rings are recorded on each ring (`normalizations[]`).

---

## 7. Before / after contour evidence

| Stage | Evidence |
| --- | --- |
| Before (FP-3D) | Synthetic L-section / no DXF→contour path |
| After Fixture A extract | Primary `cand_*_3600`: 60×60 outer, 1 cavity, net 3500 mm² |
| After bridge | `Profile.contourGeometry` with `provenance.kind = source_file_geometry` |
| After extrusion | `generateProfileCrossSection` / sliding-2s → `representation = contour_derived` (DXF-T13) |

---

## 8. Independent area and dimension measurements

| Check | Independent expectation | Observed |
| --- | --- | --- |
| Fixture A outer | 60×60 → 3600 mm² | Pass (±1 mm²) |
| Fixture A cavity | 10×10 → 100 mm² | Pass |
| Fixture A net | 3500 mm² | Pass (extractor + `validateProfileContour`) |
| Fixture A second | 40×40 unique after duplicate skip | Pass |
| MC 103 | No OEM dimension certificate in-repo | Source-file AABB only; **not** manufacturer-qualified |

---

## 9. Arc approximation evidence

`measure_arc_chord_error(r=10, 0→90°, chord_dev=0.05)`:

| Metric | Value |
| --- | --- |
| Segment count | 10 (chord-bounded, not fixed arbitrary N) |
| Max radial error | ≈ 0.0026 mm |
| Within chord budget | **true** |

Source ARC entities remain identifiable via handles/kinds; tessellation is explicitly approximation.

---

## 10. Candidate ambiguity handling

- Multiple closed loops → multiple candidates (`selection_policy` requires operator confirm).
- Largest contour is **not** auto-selected as manufacturing truth.
- `RoleManager` attaches `contourGeometry` only when **exactly one** candidate and units resolved.
- Multi-candidate: toast + `dxfContourPendingSelection`; no silent overwrite of approved profiles.
- Open / ambiguous chains remain unresolved (DXF-T11).

---

## 11. Profile Studio integration

| Step | Implementation |
| --- | --- |
| Upload | Existing `DXFProfileImporter` + `/ingest` |
| Contour extract | Parallel `/extract-contours` → `metadata.contourExtract` |
| Single-candidate apply | `RoleManager.convertImportedToProfile` → `applyCandidateToProfile` |
| Fields recorded | source sha/filename, units, tolerances, candidate id, net area, validation status |
| Authority | `manufacturingAuthorityStatus: unavailable` |

---

## 12. Extrusion integration

Path: selected candidate → `validateProfileContour` → `Profile.contourGeometry` → `generateProfileCrossSection` → sliding-2s `generateModelGeometries` (`extrudeCandidateThroughProductionPath`).

DXF-T13: `representation === 'contour_derived'`. Commercial Fixture B remains design/simulation only.

No manufacturing deductions from extracted cross-section.

---

## 13. Performance measurements

| Workload | Representative time | Notes |
| --- | --- | --- |
| Fixture A (~synthetic) | ≈ 4 ms mean (n=5) | Local Windows Python 3.13 |
| MC 103 (169 entities) | ≈ 166–183 ms | Includes unit override path |

Caps prevent unbounded search; recursive INSERT depth limited.

---

## 14. Verification commands and results

```text
cd python_backend && python -m pytest tests/test_fp_dxf_001_extract.py -v
# 13 passed

npx vitest run src/tests/fabricator/fpDxf001 src/tests/fabricator/fp3d001 \
  src/tests/fabricator/fpQs001a src/tests/fabricator/fpStudio001 \
  src/tests/fabricator/fpStudio002 src/tests/fabricator/fpStudio003
# 105 passed (8 files) in DXF-T17 regression bundle

npm run type-check          # PASS
npm run lint                # 0 errors
npm run validate:constitutional  # PASS (98/100)
```

Logs: `.artifacts/fp-dxf-001/pytest-dxf.txt`, `vitest-regression.txt`, `type-check-baseline-delta.txt`, `constitutional.txt`, `extract-metrics.json`.

---

## 15. Changed-file inventory

| Path | Change |
| --- | --- |
| `python_backend/core/dxf_contour_extract.py` | **New** extractor |
| `python_backend/apis/v2/profile_import.py` | `/extract-contours` |
| `python_backend/tests/test_fp_dxf_001_extract.py` | DXF-T01–T11, T16 + Fixture B |
| `python_backend/tests/fixtures/create_fp_dxf_001_fixtures.py` | Fixture A generator |
| `python_backend/tests/fixtures/fp_dxf_001_synthetic.dxf` | Generated A |
| `src/lib/fabricator/dxf/dxfContourBridge.ts` | Candidate → Profile / extrusion |
| `src/tests/fabricator/fpDxf001/fpDxf001.bridge.test.ts` | DXF-T08/09/12–16 |
| `src/components/fabricator/smartscan/DXFProfileImporter.tsx` | Contour extract hook |
| `src/components/tuning/RoleManager.tsx` | Single-candidate contour apply |
| `src/lib/3d/profileContourGeometry.ts` | `source_file_geometry` provenance |
| `src/types/fabricator.ts` | Matching provenance union |
| `docs/engineering/FP-DXF-001-*.md` | This packet |

---

## 16. Remaining limitations

- Full multi-candidate UI picker (operator still warned; single-candidate auto-apply only).
- Clipped XREFs / complex nested blocks / SPLINE / ELLIPSE not reconstructed.
- Older ezdxf pins in some requirements files still declare 1.1.x (runtime used 1.4.3).
- Fixture B manufacturer identity and independent OEM dimensions **unverified**.
- Browser operator demonstration **UNVERIFIED**.
- No bulk catalogue onboarding; no DWG-native parser expansion; no manufacturing authority.

---

## 17. Evidence manifest and detached checksum

| Artifact | Path |
| --- | --- |
| Manifest body | `.artifacts/fp-dxf-001/evidence-manifest-body.txt` |
| Detached SHA-256 of body | `.artifacts/fp-dxf-001/evidence-manifest.CHECKSUM.txt` |

Regenerate the body and detached checksum after any amendment before independent review.

---

## 18. Rollback procedure

1. Discard uncommitted FP-DXF-001 files listed in §15 (or `git checkout --` / remove untracked extract modules).
2. Remain on `e099db01` for accepted FP-3D+CLOSE; Studio baseline remains `f9248267`.
3. Do not push/merge/deploy intermediate DXF work without owner authorization.
4. Workshop pack history is local — no server migration to reverse.

---

## Acceptance matrix (DXF-T01–T17)

| ID | Result |
| --- | --- |
| T01 Inventory | PASS |
| T02 Line/arc reconstruction | PASS |
| T03 Arc approximation bound | PASS |
| T04 Units / unknown confirmation | PASS |
| T05 Block INSERT transforms | PASS |
| T06 Duplicate normalization | PASS |
| T07 Shuffled/reversed chains | PASS |
| T08 Outer + cavity | PASS |
| T09 Multiple candidates | PASS |
| T10 Annotation exclusion | PASS |
| T11 Open chains unresolved | PASS |
| T12 Validator enforced | PASS |
| T13 Extrusion path | PASS |
| T14 Historical fingerprints | PASS |
| T15 Independent Fixture A area | PASS |
| T16 Authority unavailable | PASS |
| T17 FP-QS / Studio / FP-3D regressions | PASS (105 tests) |

STATUS: **PENDING INDEPENDENT VALIDATION.**
