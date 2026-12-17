# FP-3D-001-CLOSE — Contour Validation Foundation Closure

| Field | Value |
| --- | --- |
| Document ID | FP-3D-001-CLOSE |
| Date (UTC) | 2026-12-15T10:45:00Z |
| Worktree | `C:\projects\almona-fp-qs-001a` |
| Branch | `engineering/fp-qs-001a` |
| Studio checkpoint | `f9248267dbdf15521f4a79dc941d1f7329d9939f` |
| Prior FP-3D-001 checksum | `82003fbc92015b5859e41056c2703f493750d83bf6cdd21815cc3171afda2a36` |
| Muse prior verdict | **CONDITIONAL PASS** |
| Evidence | `.artifacts/fp-3d-001-close/` |
| Detached checksum | `.artifacts/fp-3d-001-close/evidence-manifest.CHECKSUM.txt` |
| Commercial fixture B | **BLOCKED** |
| Browser | **UNVERIFIED** |
| Manufacturing authority | **unavailable** |
| Status | **CLOSURE COMPLETE — PENDING any further owner checkpoint of dirty 3D tree** |

**Software qualification only — not physical manufacturing certification.**

---

## 1. Baseline preservation

| Item | Confirmed |
| --- | --- |
| Studio checkpoint | `f9248267dbdf15521f4a79dc941d1f7329d9939f` |
| Branch / worktree | `engineering/fp-qs-001a` @ `C:\projects\almona-fp-qs-001a` |
| Dirty tree | FP-3D-001 + CLOSE sources/docs/tests uncommitted on top of Studio checkpoint |
| Prior 3D manifest | `.artifacts/fp-3d-001/evidence-manifest.CHECKSUM.txt` |
| AES sibling | `../almona-aes-002` preserved |
| Push / merge / deploy | **None** |
| Workshop history | **Not cleared** |

---

## 2. Exact corrections

### 2.1 Contour topology validation (`profileContourGeometry.ts`)

Extended production `validateProfileContour` (no new geometry library):

| Check | Code / behavior |
| --- | --- |
| Outer / cavity self-intersection | `self_intersection` (proper cross + touch) |
| Complete cavity containment | Vertices **and** edge samples strictly interior |
| Cavity edge escape (concave) | `cavity_edge_outside` |
| Boundary contact | `cavity_boundary_contact` (`BOUNDARY_EPS_MM = 1e-3`) |
| Cavity–cavity overlap | `cavity_overlap` |
| Nested cavities | `unsupported_nested_cavities` |
| Zero-area / degenerate | `zero_area` / `unclosed_or_degenerate` |
| Non-finite coords | `invalid_numeric` |
| Consecutive duplicate vertices | `duplicate_vertices` (rejected — not silently collapsed) |

**Tolerance justification:** `GEOM_EPS` for orientation signs; `CLOSE_EPS_MM` for ring closure only; `BOUNDARY_EPS_MM` treats near-edge contact as on-boundary. Cavities must be **strictly interior** — contact is rejected, not repaired.

**Before:** centroid-oriented containment (overstated in original report).  
**After:** edge-sampled strict containment + intersection suite (negative tests below).

### 2.2 Volume oracle

| Item | Value |
| --- | --- |
| Relative tolerance | **≤ 1%** (`PRISMATIC_VOLUME_REL_TOLERANCE = 0.01`) |
| Outer / cavity / net | 2000 / 100 / 1900 mm² |
| Negative control | Solid (cavity removed) matches outer×length; **fails** holed net expectation by >2% |

Mitred / bevelled geometry excluded from this oracle.

### 2.3 Datum frames

Explicitly distinguished via `describeContourCoordinateFrames`:

| Frame | Synthetic L fixture |
| --- | --- |
| Declared datum | `(0,0)` bottom-left |
| BBox center | `(30,30)` |
| Rendering origin | bbox mid → `(0,0)` m |
| Declared datum in render | `(-0.03, -0.03)` m |
| `BAR_BASIS` | Z→X, X→Y, Y→Z |

Engineering datum is **not** redefined to bbox center. Future mating surfaces must reference `declaredDatumMm`.

### 2.4 Golden fingerprint

| Pack | Golden (frozen pre-3D slice, no `contourDigest`) |
| --- | --- |
| `kompen_60_eco` contourless | `7a6d715e49edbc2636b0899a3b3fa325dca90cdfc46a452de1741edb76b880eb` |

Computed independently via `.artifacts/fp-3d-001/compute-golden-fingerprint.mts`. Current `fingerprintPackProfileGeometry` matches for contourless packs. Contour-bearing revisions diverge and carry provenance/`revision`.

### 2.5 Documentation

- Historical `FP-3D-001-geometry-qualification.md` retained with correction banner (containment claims superseded by CLOSE).
- Geometry classes distinguished: valid contour-derived frame / simplified fallback / estimated glass-pocket / unqualified sash·mullion / unqualified true mitre / commercial blocked.

---

## 3. Topology rejection evidence (production validator)

| Case | Expected code | Result |
| --- | --- | --- |
| Asymmetric bowtie outer | `self_intersection` | PASS |
| Interior centroid, exterior corner | `cavity_outside` or `cavity_edge_outside` | PASS |
| Concave U + edge through gap | `cavity_edge_outside` | PASS |
| Cavity on outer boundary | `cavity_boundary_contact` | PASS |
| Overlapping cavities | `cavity_overlap` | PASS |
| Nested cavities | `unsupported_nested_cavities` | PASS |
| Duplicate / degenerate rings | `duplicate_vertices` / `zero_area` | PASS |

Invalid topology → `contourValidationFailure` + `simplified_rectangular` preview — **not** `contour_derived`.

---

## 4. Verification (actual)

| Gate | Result |
| --- | --- |
| `npx vitest run src/tests/fabricator/fp3d001` | **24 passed** |
| Studio/QS/fail-closed + assembly regression | **116 passed** |
| `npm run type-check` | **PASS** |
| ESLint `--quiet` (changed) | **0 errors** |
| `npm run validate:constitutional` | **PASSED** |

---

## 5. Changed-file inventory (CLOSE delta on FP-3D-001)

**Modified**

- `src/lib/3d/profileContourGeometry.ts` — topology suite, tolerances, datum frames, 1% volume constant
- `src/tests/fabricator/fp3d001/fp3d001.geometry.test.ts` — negatives, volume control, golden FP, datum
- `docs/engineering/FP-3D-001-geometry-qualification.md` — containment correction banner

**New**

- `docs/engineering/FP-3D-001-closure.md` (this file)

(FP-3D-001 implementation files from the prior slice remain dirty on the Studio checkpoint.)

---

## 6. Muse Spark delta packet

1. Confirm containment is no longer centroid-only; edge-escape / boundary / overlap / nest negatives fail closed.
2. Confirm prismatic volume ≤1% with solid negative control.
3. Confirm golden contourless fingerprint `7a6d715e…` and contour revisions diverge without reinterpreting history.
4. Confirm datum vs bbox center distinction; mating surfaces deferred.
5. Confirm commercial B still BLOCKED; browser UNVERIFIED; authority unavailable.
6. Confirm no new deps/kernels/cache/formulas/deploy; no FP-DXF-001.

---

## 7. Rollback

1. Revert CLOSE + FP-3D-001 dirty files to Studio checkpoint `f9248267`.
2. Prior manifests under `.artifacts/fp-3d-001/` retained for audit.
3. Do not clear workshop history unless intentionally resetting local workshop data.

---

## 8. Restrictions observed

No CAD kernels, dependencies, manufacturing formula/authority changes, migrations, Tier-3 AI, dormant cache activation, invented supplier contours, sash/mullion migration, CNC, or deployment.

STATUS: **CLOSURE COMPLETE.** Stop. Do not begin FP-DXF-001 without separate owner authorization.
