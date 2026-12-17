# FP-DXF-001-CLOSE — Extraction Foundation Closure

| Field | Value |
| --- | --- |
| Document ID | FP-DXF-001-CLOSE |
| Date (UTC) | 2026-12-15T11:32:00Z |
| Worktree | `C:\projects\almona-fp-qs-001a` |
| Branch | `engineering/fp-qs-001a` |
| FP-3D checkpoint | `e099db0187193994a36a201144c8ac7b9a55a198` |
| Studio checkpoint | `f9248267dbdf15521f4a79dc941d1f7329d9939f` |
| Prior FP-DXF-001 checksum | `9037b1e1daf43c6b8dcc77a8eee5772ed776e0ef39a80513d5156e994c3034b9` |
| Muse prior verdict | **CONDITIONAL PASS** |
| Evidence | `.artifacts/fp-dxf-001-close/` |
| Detached checksum | `.artifacts/fp-dxf-001-close/evidence-manifest.CHECKSUM.txt` |
| Commercial profile qualification | **BLOCKED** |
| Manufacturing authority | **unavailable** |
| Status | **CLOSURE COMPLETE — PENDING independent Muse Spark delta review** |

**Software qualification only — not physical manufacturing certification.**

No automatic commit, push, merge, or deployment. Tracked Python bytecode is excluded from the proposed checkpoint inventory.

---

## 1. Baseline preservation

| Item | Confirmed |
| --- | --- |
| HEAD / FP-3D checkpoint | `e099db01` |
| Branch / worktree | `engineering/fp-qs-001a` @ `C:\projects\almona-fp-qs-001a` |
| Dirty tree | FP-DXF-001 + CLOSE sources/docs/tests/artifacts (see `.artifacts/fp-dxf-001-close/dirty-tree.txt`); `__pycache__` / `.pyc` **excluded** |
| Prior FP-DXF-001 evidence | Preserved under `.artifacts/fp-dxf-001/` |
| FP-QS / Studio / FP-3D behavior | Regressions green (128 vitest incl. fail-closed manufacturing gate) |
| Push / merge / deploy | **None** |

---

## 2. Exact corrections

### 2.1 Unit override validation (API + extractor)

`parse_unit_override_mm_factor` rejects zero, negative, NaN, infinity, bool, empty string, non-numeric, unsupported types, and factors above `1e6`.

| Case | Result |
| --- | --- |
| Omitted (`None`) | Use drawing `$INSUNITS` / may return `needs_unit_confirmation` |
| Invalid supplied | `status=error` with `invalid_unit_override:*` — **never** treated as omitted |
| Valid finite `> 0` | Applied; scaled rings must remain finite |

API `/extract-contours` returns HTTP 400 on invalid Form override. Negative tests at extractor + `TestClient` API.

### 2.2 Meaningful candidates + containment

Shared `_ring_meaningful` across polyline, circle, and EdgeMiner paths: finite coords, area ≥ `MIN_AREA_MM2`, non-collapsed extent. Zero-area / invalid candidates are not emitted. `containment_ok` is computed from actual vertex containment; failed containment is not selectable.

FP-3D `validateProfileContour` unchanged / not weakened.

### 2.3 Profile Studio acceptance

`decideContourAcceptance` + `RoleManager.convertImportedToProfile`:

- `validationOk === false` ⇒ no `contourGeometry`
- Unresolved units ⇒ rejected
- Blocking transform/OCS diagnostics ⇒ rejected
- Discovery alone (even single candidate) ⇒ **pending operator review** (contour not attached)
- Explicit `operatorConfirmed` ⇒ source-file contour may attach; `dxfCommercialQualification` remains **blocked**
- No silent overwrite of approved/historical packs; no multi-candidate picker in this closure

Importer toasts surface blocking diagnostics and pending-review messaging.

### 2.4 MC 103 evidence correction

Reproduced extraction of `public/PROFILES/MC 103.dxf` (sha256 `72edd4d0…`), unit override `1.0` after unitless `$INSUNITS=0`.

| Candidate | AABB (mm) | Outer area | Net area | Cavities | Handles (observed) |
| --- | --- | --- | --- | --- | --- |
| `cand_0_46659` | ≈ 180.32 × 258.76 | ≈ 46659 | ≈ 42029 | 4 | includes `5BAC`/`5BAD`/`5BAF` (EdgeMiner may vary membership) |
| `cand_1_795` | ≈ 180.32 × 4.41 | ≈ 795 | ≈ 795 | 0 | `1BEE4` |

Layers: DIM 95, TEXT 8, 0 63, FRAME 025 1, 1 2. Unsupported: DIMENSION, HATCH, MTEXT, TEXT (aggregated warnings).

**Corrections vs prior report:** previous ≈56×134 / 1391 mm² claims are **withdrawn**. Largest loop is sheet-scale and is **not** classified as a verified industrial extrusion. Commercial qualification **BLOCKED**. Vacuous `sizes[0] > 20` assertion replaced with measured regression anchors + non-OEM policy asserts. Artifact: `.artifacts/fp-dxf-001-close/mc103-extract.json`.

### 2.5 Fixture reproducibility

| Policy | Choice |
| --- | --- |
| Mechanism | **Immutable checked-in** `python_backend/tests/fixtures/fp_dxf_001_synthetic.dxf` |
| Tests | `load_fixture_a()` / `fixture_a_bytes()` — **no** `saveas` during regression |
| Intentional rebuild | `python -m tests.fixtures.create_fp_dxf_001_fixtures --write` only |
| Raw-file SHA-256 | `e9d2d7386d512ae1aa875be626aca5657c3bdf66648b288d7967d75e20b62423` |
| Canonical geometry | Independent 60×60 − 10×10 = **3500 mm²** (not derived from volatile headers) |

Prior FP-DXF-001 evidence revision preserved under `.artifacts/fp-dxf-001/`.

### 2.6 Cross-language integration

Golden Python extract JSON (LF newlines) consumed by Vitest:

- `python_backend/tests/fixtures/golden/fp_dxf_001_fixture_a_extract.json`
- `src/tests/fabricator/fpDxf001/fixtures/fp_dxf_001_fixture_a_extract.json`

Covers contract, units, outer, cavity, net 3500, diagnostics, provenance, `validateProfileContour`, production extrusion. Invalid Python-shaped responses cannot become accepted contours.

### 2.7 Curve verification

`measure_arc_chord_error` now reports:

- `max_radial_error_at_vertices_mm`
- `max_sagitta_midsegment_mm` (budget vs `chord_dev_mm`)
- `polyline_length_mm` vs `true_arc_length_mm`

Exact CAD arc reproduction is **not** claimed. Tolerances remain millimetre-denominated after unit conversion.

### 2.8 Warning aggregation + ezdxf pin note

`warning_summary` / `blocking_diagnostics`: category, count, representative handles, blocking flag. Implementation qualified against **runtime ezdxf 1.4.3 only**. Declared older pins in some requirements files recorded; **no upgrade authorized**.

---

## 3. Independent geometry expectations

| Fixture | Expectation | Oracle |
| --- | --- | --- |
| A primary | net 3500 mm²; outer 3600; cavity 100; 60×60 | Analytical construction |
| A second | unique 40×40 after duplicate skip | Analytical |
| Arc r=10 0→90° | mid-segment sagitta ≤ 0.05 mm chord budget | Analytical circle |
| MC 103 | measured table above; not OEM | File bytes + extract |

---

## 4. Verification commands and results

```text
cd python_backend && python -m pytest tests/test_fp_dxf_001_extract.py -v
# 28 passed

npx vitest run src/tests/fabricator/fpDxf001 src/tests/fabricator/fp3d001 \
  src/tests/fabricator/fpQs001a src/tests/fabricator/fpStudio001 \
  src/tests/fabricator/fpStudio002 src/tests/fabricator/fpStudio003 \
  src/tests/fabricator/gate2ManufacturingTruth.test.ts
# 10 files, 128 passed

npm run type-check          # PASS
npm run lint                # 0 errors
npm run validate:constitutional  # PASS (98/100)
```

Logs under `.artifacts/fp-dxf-001-close/`.

---

## 5. Changed-file inventory (proposed checkpoint scope; no bytecode)

| Path | Role |
| --- | --- |
| `python_backend/core/dxf_contour_extract.py` | Overrides, rings, OCS/reflection, warnings, arc metrics |
| `python_backend/apis/v2/profile_import.py` | API override validation |
| `python_backend/tests/test_fp_dxf_001_extract.py` | CLOSE tests |
| `python_backend/tests/fixtures/create_fp_dxf_001_fixtures.py` | Read-only load policy |
| `python_backend/tests/fixtures/fp_dxf_001_synthetic.dxf` | Immutable Fixture A |
| `python_backend/tests/fixtures/golden/fp_dxf_001_fixture_a_extract.json` | Python→TS golden |
| `src/lib/fabricator/dxf/dxfContourBridge.ts` | Acceptance gate |
| `src/components/tuning/RoleManager.tsx` | Pending-review convert |
| `src/components/fabricator/smartscan/DXFProfileImporter.tsx` | Diagnostics / pending flags |
| `src/tests/fabricator/fpDxf001/*` | Bridge + CLOSE + golden |
| `docs/engineering/FP-DXF-001-closure.md` | This document |
| Prior docs | `FP-DXF-001-extraction-qualification.md`, muse packet (historical; MC 103 numbers superseded here) |

---

## 6. Manifest hashing conventions

| Rule | Value |
| --- | --- |
| Body encoding | UTF-8 |
| Newlines in manifest body | LF (`\n`) only |
| Detached checksum | SHA-256 hex of entire `evidence-manifest-body.txt` bytes |
| Path hashes | SHA-256 of file bytes as stored |
| Golden JSON | Written with LF newlines |

---

## 7. Rollback

1. Discard CLOSE/DXF uncommitted paths listed above (keep `e099db01` FP-3D baseline).
2. Do not include `__pycache__` / `.pyc` in any checkpoint.
3. Prior `.artifacts/fp-dxf-001/` remains the CONDITIONAL PASS evidence revision.

---

## 8. Muse Spark delta packet (concise)

1. Confirm invalid unit overrides fail closed at API + extractor and are distinct from omitted overrides.
2. Confirm discovery ≠ acceptance; operator confirmation required; commercial still BLOCKED; authority unavailable.
3. Confirm MC 103 measured candidates replace prior incorrect dimensions; largest loop not OEM extrusion.
4. Confirm Fixture A raw SHA pinned; tests do not regenerate DXF bytes.
5. Confirm cross-language golden extract reaches contour_derived extrusion with net 3500 mm².
6. Confirm arc sagitta/radial/length metrics are distinguished; no exact-arc claim.
7. Confirm no deps/formulas/authority/migrations/deploy/multi-candidate UI/commercial onboarding.

Suggested verdict: **PASS** (closure) or **CONDITIONAL PASS** if browser/OEM gaps remain explicit.

STATUS: **PENDING INDEPENDENT VALIDATION (delta).**
