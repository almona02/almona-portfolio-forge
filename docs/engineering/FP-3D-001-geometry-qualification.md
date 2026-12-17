# FP-3D-001 — Accurate Industrial Profile Geometry Qualification

| Field | Value |
| --- | --- |
| Document ID | FP-3D-001 |
| Date (UTC) | 2026-12-15T10:25:00Z |
| Worktree | `C:\projects\almona-fp-qs-001a` |
| Branch | `engineering/fp-qs-001a` |
| Implementation baseline | `f9248267dbdf15521f4a79dc941d1f7329d9939f` |
| Prior Studio checkpoint message | `checkpoint: Studio 002/002R/CLOSE/003 engineering baseline` |
| FP-STUDIO-003-CLOSE checksum | `a08e0a1bdd3847b6e5cf590ed46268925dcb716a55320d1c3f4400dfb55d9699` |
| Evidence | `.artifacts/fp-3d-001/` |
| Detached checksum | `.artifacts/fp-3d-001/evidence-manifest.CHECKSUM.txt` |
| Model identifiers | **UNVERIFIED** |
| Browser / operator | **UNVERIFIED** |
| Commercial contour fixture | **BLOCKED** |
| Manufacturing authority | **unavailable** (unchanged) |
| Status | **SUPERSEDED FOR CONTAINMENT CLAIMS by FP-3D-001-CLOSE** — historical revision preserved |
| Closure | `docs/engineering/FP-3D-001-closure.md` |

**Software qualification only — not physical manufacturing certification.**

> **Documentation correction (FP-3D-001-CLOSE):** Earlier wording that cavity containment was verified must not be read as complete topology validation. The original milestone used centroid (and limited) checks. CLOSE extends production `validateProfileContour` to reject self-intersections, boundary contact, edge-escape on concave outers, cavity overlaps, nested cavities, and degenerate rings. See closure report for authoritative topology evidence.

---

## 1. Exact implementation baseline

| Item | Value |
| --- | --- |
| Branch | `engineering/fp-qs-001a` |
| Worktree | `C:\projects\almona-fp-qs-001a` |
| Local checkpoint (Studio closed) | `f9248267dbdf15521f4a79dc941d1f7329d9939f` |
| Parent | `99c510ad` (FP-QS + Studio 001/001R) |
| AES sibling | `../almona-aes-002` preserved |
| Push / merge / deploy | **None** |
| Historical workshop configs | **Not cleared** |

### Accepted Studio residual (not reopened)

- Cross-tab concurrency without `navigator.locks`: create-if-absent fail-closed (no-Web-Locks limitation).
- Deployed RLS / durable server persistence: **UNVERIFIED**.
- Authenticated browser operator release: **BLOCKED**.

---

## 2. Existing architecture reused

| Asset | Role |
| --- | --- |
| `windowGeometry.ts` / `generateModelGeometries` | Assembly generation; frame via `createGoldTierMiteredFrame` |
| `generateProfileCrossSection` | Contour path when `Profile.contourGeometry` valid |
| `profileExtrusion.ts` / `BAR_BASIS` / `orientExtrudedPart` | Local→bar basis (unchanged) |
| `Window3DGenerator` `MiteredFramePart` | ExtrudeContour (bevel off) for contour-derived |
| `ProfileCrossSection.shape` + `metadata.chambers` | Outer + cavities (existing holes contract) |
| `partRef` / `tagFrameParts` | Stable component identities |
| `CatalogResolver` / `resolvePackForBinding` / `StudioEngineeringBinding` | Historical resolution |
| `fingerprintPackProfileGeometry` | Contour digest **only when contour present** |
| Sliding-2s + track layout | Assembly integration control |

**Not replaced:** geometry engine, CAD kernel, dormant `geometryCache` write path (still dormant).

### Simplified vs contour paths

| Path | Before | After (this slice) |
| --- | --- | --- |
| Frame with `contourGeometry` | N/A | Contour-derived outer + cavities |
| Frame without contour | Gold-tier rectangle + procedural chambers | Unchanged simplified |
| Sash / mullion / bead / glass | Simplified / boxes | Unchanged (out of slice) |
| Commercial DXF-bound contour | None in catalog | **BLOCKED** |

**Assembly integration point:** outer frame only (`generateGenericGeometries` → `generateProfileCrossSection(frameProfile)` → `createGoldTierMiteredFrame`).

---

## 3. Specialist methodologies applied

| Decision | Methodology |
| --- | --- |
| Topology reject (missing, zero-area, cavity outside, dimension mismatch) | Computational geometry / property-based fail-closed |
| Net area & prismatic volume oracle | Shoelace area; volume = net area × length (exclude mitre/bevel) |
| Extrusion + holes | Three.js `Shape` + `Path` holes + `ExtrudeGeometry` (polyline only; no arc-exact claim) |
| Contour vs simplified comparison | Differential testing on same fixture envelope |
| Datum centering | Match existing gold-tier bbox-center convention for `BAR_BASIS` |
| Fingerprint extension | Contour digest only if present — legacy dimension-only bindings unchanged |
| Open Frame Studio / JSketcher references | Contour discipline & validation mindset — **no external code copied** |

Reviewed local ALMONA skills: evidence-release (baseline SHA, dirty-tree, no over-claim). No automatic Agent Skills activation claimed as qualified.

---

## 4. Fixture provenance

### Fixture A — Synthetic analytical L-section

| Field | Value |
| --- | --- |
| Label | **SYNTHETIC GEOMETRY QUALIFICATION ONLY** |
| Id | `synth_l_section_cavity_v1` |
| Outer | `(0,0)-(60,0)-(60,20)-(20,20)-(20,60)-(0,60)` mm CCW |
| Cavity | `(5,5)-(15,5)-(15,15)-(5,15)` mm |
| Outer area | 2000 mm² |
| Cavity area | 100 mm² |
| Net area | **1900 mm²** |
| Datum | Outer bottom-left `(0,0)`; extrusion centered on bbox mid |
| Units | mm → m (/1000) |
| Supplier accuracy | **Not claimed** |

### Fixture B — Commercial

| Status | **BLOCKED** |
| --- | --- |
| Reason | No trustworthy manufacturer outer/inner contour in catalog packs or parsed DXF. On-disk DXFs are simulated, unparsed sheets, or machine-manual text. |

### Assembly control

Existing **sliding-2s** + Kompen 60 eco retained as integration control.

---

## 5. Cross-section contract

`Profile.contourGeometry` / `ProfileContourGeometry`:

- Outer boundary, cavities, local coordinates, units (`mm`), datum, orientation (`local_xy_extrude_z`), revision, provenance, representation (`contour_derived` \| `simplified_rectangular`).
- Lines only (polyline). **No claim** of exact curved CAD reproduction; tessellation is ExtrudeGeometry default.
- Reuses `ProfileCrossSection.shape` + `metadata.chambers` — no parallel schema.

Studio adjustment semantics: declared width/depth vs contour-derived bbox — warning at >0.5 mm; hard fail when **both** disagree beyond tolerance (no silent commercial stretch).

---

## 6. Geometry validation & measurements

| Check | Behavior |
| --- | --- |
| Missing / non-finite / zero-area / cavity outside / cavity consumes outer | Reject → labeled `invalid_contour_simplified_fallback` |
| Dimension mismatch (both axes) | Reject |
| Single-axis mismatch | Warning on valid result |
| Unrelated profile substitution | **Forbidden** |

| Oracle | Expected | Evidence |
| --- | --- | --- |
| Net area | 1900 mm² | G3D-T02 PASS |
| Volume @ 1000 mm | 1.9×10⁻³ m³ | G3D-T03 PASS (≤8% tessellation tolerance) |
| Cavity unfilled | Point-in-section | G3D-T04 PASS |
| Units | 60 mm → 0.060 m | G3D-T05 PASS |
| Datum | Bbox mid at origin | G3D-T06 PASS |

---

## 7. Assembly / historical / authority

| ID | Result |
| --- | --- |
| G3D-T07 Frame assembly contour | `previewAuthority: resolved_contour_derived` |
| G3D-T08 Historical | Bound v1 contour retained after live advances |
| G3D-T09 Invalid | `cavity_outside` → simplified labeled fallback |
| G3D-T10 Tracks unaffected | Track `partRef` count stable |
| G3D-T12 Authority | Remains `unavailable` |

Mitres: existing butt-joint “45° labeled” path unchanged — **not** claimed as manufacturing-correct mitre geometry.

---

## 8. Performance comparison

Comparable single-bar extrusion (no dormant cache writes):

| Metric | Simplified | Contour-derived |
| --- | --- | --- |
| Representation | `simplified_rectangular` | `contour_derived` |
| Generation | Timed in G3D performance test | Timed in same test |
| Cache | Dormant (no write) | Dormant (no write) |
| Disposal | `geometry.dispose()` in test | Same |

Absolute timings are environment-relative; recorded as non-gating evidence in Vitest. Browser FPS: **UNVERIFIED**.

---

## 9. Customer-visible demonstration

| Item | Status |
| --- | --- |
| Browser close-up / cavities / provenance UI | **UNVERIFIED** (no authorized browser session) |
| Production geometry measurements | Provided via G3D-T01–T07 |
| Preview authority label | `resolved_contour_derived` when valid contour frame |

---

## 10. Changed-file inventory (this slice)

**New**

- `src/lib/3d/profileContourGeometry.ts`
- `src/tests/fabricator/fp3d001/fp3d001.geometry.test.ts`
- `docs/engineering/FP-3D-001-geometry-qualification.md`
- `docs/engineering/FP-3D-001-muse-spark-review-packet.md`

**Modified**

- `src/lib/3d/windowGeometry.ts`
- `src/components/fabricator/Window3DGenerator.tsx`
- `src/lib/fabricator/studio/studioEngineeringBinding.ts`
- `src/types/fabricator.ts`

---

## 11. Verification commands (actual)

| Gate | Result |
| --- | --- |
| `npx vitest run src/tests/fabricator/fp3d001` | **16 passed** |
| Studio/QS/fail-closed regression bundle | **106 passed** (incl. G3D in combined runs) |
| `npm run type-check` | **PASS** |
| ESLint (changed, `--quiet`) | **0 errors** |
| `npm run validate:constitutional` | **PASSED** |

---

## 12. Remaining limitations

- Commercial Fixture B **BLOCKED**.
- Browser operator demo **UNVERIFIED**.
- Sash / full-system contour migration **out of scope**.
- True 45° mitred end faces **not** newly qualified.
- Curve/arc exactness **not** claimed (polyline tessellation).
- Dormant geometry cache **not** activated.
- Manufacturing formulas / authority **unchanged**.
- No FP-DXF-001.

---

## 13. Rollback

1. Revert FP-3D-001 files listed in §10 to checkpoint `f9248267` (`git checkout f9248267 -- …` / reset slice).
2. Do not clear workshop history keys unless intentionally resetting local workshop data.
3. Studio baseline `f9248267` remains the last closed Studio program checkpoint.

---

## 14. Evidence classes (mandatory distinction)

| Class | Verdict |
| --- | --- |
| Synthetic mathematical qualification | **PASS** (Fixture A) |
| Commercial source qualification | **BLOCKED** |
| Browser verification | **UNVERIFIED** |
| Physical manufacturing certification | **NOT claimed** |

STATUS: **PENDING INDEPENDENT VALIDATION.**  
Stop after this contour-derived frame assembly slice. Do not begin FP-DXF-001.
