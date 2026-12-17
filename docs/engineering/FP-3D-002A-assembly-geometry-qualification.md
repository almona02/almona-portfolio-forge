# FP-3D-002A — Generic Contour-Derived Fenestration Assembly Engine

| Field | Value |
| --- | --- |
| Document ID | FP-3D-002A |
| Date (UTC) | 2026-12-15T13:00:00Z |
| Worktree | `C:\projects\almona-fp-qs-001a` |
| Branch | `engineering/fp-qs-001a` |
| Baseline HEAD | `059dab538108e3fdd2ca56733a30f0ceee86cc7e` (FP-DXF-002/CLOSE checkpoint) |
| Prior checkpoints | FP-3D-001 `e099db01`; Studio `f9248267`; DXF-001 `a80f19d8` |
| Evidence | `.artifacts/fp-3d-002a/` |
| Manufacturing authority | **unavailable** |
| Commercial source (FP-ALU-001) | **SOURCE DATA BLOCKED** |
| Browser | **UNVERIFIED** |
| Closure | See `FP-3D-002A-closure.md` (Muse CONDITIONAL PASS → close) |
| Status | **CLOSURE COMPLETE — PENDING independent Muse Spark delta review** |

**Software qualification only — not physical manufacturing certification.**  
**SYNTHETIC GEOMETRY QUALIFICATION — NOT MANUFACTURER DATA.** Not associated with JUMBO 100 / ROCK 60 / Caluminium PS commercial qualification.

No automatic push, merge, or deployment. FP-3D-002B not started.

---

## 1. Exact implementation baseline

| Item | Confirmed |
| --- | --- |
| Branch | `engineering/fp-qs-001a` |
| HEAD at start | `059dab53…` |
| Dirty tree | FP-ALU-001 docs/tests (separate); this milestone’s geometry/docs/tests |
| Golden contourless fingerprint | `7a6d715e…` preserved |
| FP-ALU-001 | Remains SOURCE DATA BLOCKED; inventory docs/tests untouched in product paths |

---

## 2. Existing architecture reused

| Module | Role |
| --- | --- |
| `generateProfileCrossSection` | Shared contour→section entry (frame **and** sash) |
| `contourToProfileCrossSection` / `extrudeContourCrossSection` | Contour conversion + prismatic extrude |
| `createGoldTierMiteredFrame` | Four-bar prismatic assembly for frame and sliding sash |
| `generateModelGeometries` / `generateGenericGeometries` | Production sliding-2s path |
| `resolveSystemProfiles` | Profile-role resolution |
| `BAR_BASIS` / `orientExtrudedPart` | Longitudinal extrusion re-base |
| `CatalogResolver` / workshop history / Studio binding | Historical revision resolution |
| `openingPath` + Window3DGenerator | Sliding movement (group transform) |

**Not replaced:** geometry engine, CAD kernel, supplier-specific forks.

**Smallest integration:** attach validated `Profile.contourGeometry` on sash profiles; production already called `generateProfileCrossSection(sashProfile)` then `createGoldTierMiteredFrame` for sash bars. FP-3D-002A makes role fallback, component status, and synthetic sash fixtures explicit.

---

## 3. Actual frame and sash production paths

1. Resolve pack (bound custom revision or catalog).  
2. `frameProfile = generateProfileCrossSection(resolved.frame)`  
3. `sashProfile = generateProfileCrossSection(resolved.sash)`  
4. Frame: `createGoldTierMiteredFrame(W,H,frameProfile)`  
5. Per sliding cell: `createGoldTierMiteredFrame(sashW,sashH,sashProfile)` + track Z + `openingPath.position`  
6. Emit `componentGeometryStatus` + coarse `previewAuthority`

Sliding role resolution now prefers `sash_sliding` → `sash` → **`sash_casement`** (kompen) before unit fallback.

---

## 4. Profile-role resolution

Shared capable roles listed in `CONTOUR_CAPABLE_PROFILE_ROLES` (`profileRoleContour.ts`).  
**Qualified in this slice:** frame + sliding sash (via sash / sash_sliding / sash_casement).  
**Not separately qualified:** mullion, transom, interlock, bead, casement-only consumers — helper may accept contours later; no claim of qualification.

---

## 5. Independent measurements (synthetic)

| Fixture | Outer mm² | Cavity mm² | Net mm² |
| --- | --- | --- | --- |
| A frame | 2900 | 140 | 2760 |
| B sash | 1670 | 64 | 1606 |
| C sash (+10 mm X) | 2070 | 64 | 2006 |

Oracles: independent shoelace; prismatic volume = net_mm²/1e6 × length_m (raw extrude, pre–BAR_BASIS). Asymmetric foot/empty samples for orientation. Track Z separation measured on sliding-2s bars.

---

## 6. Component-level representation status

`FrameGeometry.componentGeometryStatus`:

- `frame` / per-sash `representation`: contour_derived | simplified_rectangular | invalid_contour_fallback  
- `joints`: `butt_prismatic_with_miter_label`  
- `glass`: `estimated_glazing_relationship`  
- `commercialSource`: `SOURCE_DATA_BLOCKED`

`previewAuthority` remains a coarse pack label; it must not be read as “fully accurate assembly.”

---

## 7. Historical revision evidence

Workshop commit + Studio bind retains v1 frame+sash contours after live pack advances to sash C (ASM-T09). Fingerprints include contour digests. Contourless golden `7a6d715e…` unchanged (ASM-T14).

---

## 8. Opening-movement evidence

ASM-T11 applies the Window3DGenerator sliding pattern: updates `openingPath.position` by a measured `slideDistance` on +X, builds a `Matrix4` group translation, and asserts:

- Local sash part identity (`partRef`), dimensions (`length` / shape verts), topology flags (`contourDerived` / representation), and local matrices unchanged  
- Frame snapshots unchanged (identity, dimensions, topology, local matrices)  
- Measured sash world-X delta ≈ `slideDistance`; frame world X unchanged  

Collision-free commercial operation **not** claimed.

---

## 9. Joint geometry status

**Deferred true mitres.** Bars are prismatic butt construction; `hasMiter` / `miterAngle: 45` are visual labels. Metadata `jointGeometryStatus = butt_prismatic_with_miter_label`. CSG true-miter helpers remain out of this slice’s claims.

---

## 10. Performance measurements

Vitest smoke records **descriptive** generation times (`simplifiedGenerationMs`, `contourFrameSashGenerationMs`, `contourRepeatGenerationMs`) and shape-vertex proxies. Assertions require only finite numbers and contour status — **no invented latency or triangle thresholds**. Dormant geometry cache **not** activated. Browser performance **UNVERIFIED**.

---

## 11. Verification commands and results

### 11.1 Original FP-3D-002A evidence (pre-close) — honesty correction

The first evidence logs under `.artifacts/fp-3d-002a/` (preserved also in `revisions/r0-pre-close/`) showed:

| Gate (initial FP-3D-002A run) | Actual first result |
| --- | --- |
| `npx vitest run src/tests/fabricator/fp3d002a` | **17 passed** |
| Core / studio regressions | Passed as logged (`vitest-regression.txt`, `vitest-studio-dxf.txt`) |
| `npm run type-check` | **FAIL** — +1 vs baseline (`TS6133` unused `Matrix4` in ASM test) |
| `npm run lint -- --quiet` | **FAIL** — unused `Matrix4` (`@typescript-eslint/no-unused-vars`) |
| `npm run validate:constitutional` | **PASS** (pre-existing Tier leakage warning unrelated) |

Earlier narrative that treated type-check/lint as PASS for that revision is **withdrawn**. Muse Spark issued **CONDITIONAL PASS** on that basis.

### 11.2 Closure re-verification (FP-3D-002A-CLOSE)

| Command | Result |
| --- | --- |
| `npx vitest run src/tests/fabricator/fp3d002a` | **17 passed** (`vitest-asm-close.txt`) |
| Regression suite (fp3d002a + fp3d001 + fpDxf* + fpAlu001 + gate2 + fpQs/Studio) | See `vitest-regression-close.txt` |
| `npm run type-check` | **PASS** — app + node type-clean; TS6133 gone (`type-check-close.txt`) |
| `npm run lint -- --quiet` | **0 errors** (`lint-quiet-close.txt`) |
| `npm run validate:constitutional` | **PASS** (`constitutional-close.txt`) |

---

## 12. Changed-file inventory

| Path | Role |
| --- | --- |
| `src/lib/3d/profileRoleContour.ts` | Fixtures A/B/C + status helpers |
| `src/lib/3d/windowGeometry.ts` | Sash role fallback; component status; joint label honesty |
| `src/tests/fabricator/fp3d002a/fp3d002a.assembly.test.ts` | ASM-T01…T15; Matrix4-used ASM-T11; descriptive perf |
| `docs/engineering/FP-3D-002A-*.md` | Qualification + Muse packet + closure |

---

## 13. Remaining limitations

- True mitred end faces deferred.  
- Mullion/transom/interlock/bead contour consumers not separately qualified.  
- Glass/bead relationships estimated.  
- Commercial supplier DXF still blocked (ALU-001).  
- Browser operator interaction unverified.  
- No dormant cache; no manufacturing authority.  
- **Per-part geometry disposal (pre-existing):** `disposeGeometry` disposes sash/fixed glass, spacers, and muntins, but does **not** dispose per-bar extruded `BufferGeometry` for frame/sash parts (those remain matrix+shape specs; GPU meshes are created in `MiteredFramePart` via React/`useMemo`). Incomplete per-part GPU disposal is recorded for future CAD performance qualification — **not fixed in FP-3D-002A or this closure**.

---

## 14. Finalized manifest and checksum

See `.artifacts/fp-3d-002a/evidence-manifest.CHECKSUM.txt` (detached; not embedded). Pre-close revision preserved under `.artifacts/fp-3d-002a/revisions/r0-pre-close/`.

---

## 15. Rollback

Revert the changed-file inventory above. Preserve `059dab53` DXF checkpoint and FP-ALU-001 docs/tests. Do not delete synthetic fixture constants without replacing tests.

---

## Specialist methodologies (practical)

- Three.js ExtrudeGeometry + BAR_BASIS transform discipline.  
- Computational geometry: shoelace area, containment samples, self-intersection reject.  
- Differential testing: simplified vs contour packs; sash B vs C.  
- Property checks: orientation samples, track Z separation, openingPath applied-transform measurement.  
- ALMONA evidence-release + deterministic skills: fail-closed invalid contours; no authority elevation.

STATUS: **CLOSURE COMPLETE — PENDING independent Muse Spark delta review.**
