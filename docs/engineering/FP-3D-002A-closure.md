# FP-3D-002A-CLOSE — Assembly Geometry Closure

| Field | Value |
| --- | --- |
| Document ID | FP-3D-002A-CLOSE |
| Date (UTC) | 2026-12-15T14:15:00Z |
| Worktree | `C:\projects\almona-fp-qs-001a` |
| Branch | `engineering/fp-qs-001a` |
| Baseline HEAD | `059dab538108e3fdd2ca56733a30f0ceee86cc7e` |
| Muse prior verdict | **CONDITIONAL PASS** |
| Prior FP-3D-002A evidence | Preserved under `.artifacts/fp-3d-002a/revisions/r0-pre-close/` |
| Evidence | `.artifacts/fp-3d-002a/` |
| Detached checksum | `.artifacts/fp-3d-002a/evidence-manifest.CHECKSUM.txt` |
| Golden contourless fingerprint | `7a6d715e49edbc2636b0899a3b3fa325dca90cdfc46a452de1741edb76b880eb` (preserved) |
| Manufacturing authority | **unavailable** |
| Commercial source | **SOURCE DATA BLOCKED** (FP-ALU-001) |
| True mitres | **Deferred** (`butt_prismatic_with_miter_label`) |
| Local checkpoint | **Not created** — awaits independent confirmation + explicit owner authorization |
| Status | **CLOSURE COMPLETE — PENDING independent Muse Spark delta review** |

**Software qualification only — not physical manufacturing certification.**  
**SYNTHETIC GEOMETRY QUALIFICATION — NOT MANUFACTURER DATA.**

No new geometry features, supplier forks, commercial qualification, dependencies, formulas, authority changes, or deployment. FP-3D-002B not started. True mitred geometry remains deferred.

---

## 1. Exact corrections

### 1.1 Unused `Matrix4` import (TS6133 / ESLint)

`Matrix4` was imported in `fp3d002a.assembly.test.ts` without use, causing:

- Type-check baseline-delta regression: `TS6133` on the test file  
- ESLint `--quiet` error: `@typescript-eslint/no-unused-vars`

**Correction:** `Matrix4` is now used by the strengthened ASM-T11 movement measurement (`makeTranslation` / `multiplyMatrices` / `fromArray`).

### 1.2 Report honesty — original failed gates vs subsequent verified results

The original FP-3D-002A qualification narrative recorded type-check / lint as PASS while the first evidence logs showed **FAIL**:

| Gate (initial FP-3D-002A run) | Actual first result |
| --- | --- |
| `npm run type-check` | **FAIL** — +1 vs baseline (`TS6133` unused `Matrix4`) |
| `npm run lint -- --quiet` | **FAIL** — unused `Matrix4` |
| ASM Vitest (after implementation fixes) | **17 passed** |
| Core / studio regressions | Passed as logged under `.artifacts/fp-3d-002a/vitest-*.txt` |
| Constitutional | **PASS** (pre-existing Tier leakage warning unrelated) |

Those type-check/lint failures are **withdrawn as PASS claims** for the pre-close revision. Closure re-verification is recorded in §3.

### 1.3 ASM-T11 movement transform

Previously only compared an unused cloned Vector3 to lengths (no applied transform).

**Now:** applies the Window3DGenerator sliding pattern — update `openingPath.position` by `slideDistance` on +X and measure `groupDelta × part.matrix` world X. Asserts:

- Local sash partRef / length / shapeVerts / contourDerived / matrix unchanged  
- Frame snapshots unchanged  
- Measured world X delta ≈ `slideDistance` for sash bars  
- Frame world X unchanged  

### 1.4 Performance assertions

Replaced tautological `t >= 0` / weak comparisons with **descriptive measurements** (`simplifiedGenerationMs`, `contourFrameSashGenerationMs`, `contourRepeatGenerationMs`, shape-vertex proxies). Asserts only finite numbers and structural contour status — **no invented performance thresholds**.

### 1.5 Per-part geometry disposal limitation

Recorded for future CAD performance qualification:

`disposeGeometry` in `windowGeometry.ts` disposes sash glass/spacers, fixed glass/spacers, and muntins, but **does not dispose per-bar extruded `BufferGeometry`** for frame/sash parts (those are matrix+shape specs; GPU meshes are created in `MiteredFramePart` via React/`useMemo`). Incomplete per-part GPU disposal remains a known pre-existing limitation — **not fixed in this closure**.

### 1.6 Preserved

- Sash/frame extrusion path (`generateProfileCrossSection` → `createGoldTierMiteredFrame`)  
- Historical fingerprints / golden `7a6d715e…`  
- `componentGeometryStatus`  
- True mitres deferred  

---

## 2. Negative / movement evidence (closure)

| Case | Result |
| --- | --- |
| ASM-T11 applied slide | Local sash + frame snapshots equal; world X += 0.35 m |
| Invalid sash contour | Still explicit invalid fallback (ASM-T10) |
| Golden fingerprint | Unchanged |

---

## 3. Verification commands and results (closure)

| Command | Exit | Result |
| --- | --- | --- |
| `npx vitest run src/tests/fabricator/fp3d002a` | 0 | **17 passed** (`vitest-asm-close.txt`) |
| Regression: fp3d002a + fp3d001 + fpDxf002 + fpDxf001 + fpAlu001 + gate2 + fpQs001a + fpStudio001/002/003 | 0 | **181 passed / 14 files** (`vitest-regression-close.txt`) |
| `npm run type-check` | 0 | **PASS** — app + node type-clean; TS6133 gone (`type-check-close.txt`) |
| `npm run lint -- --quiet` | 0 | **0 errors** (`lint-quiet-close.txt`) |
| `npm run validate:constitutional` | 0 | **PASS** (`constitutional-close.txt`; Tier leakage warning pre-existing) |

---

## 4. Changed-file inventory (closure)

| Path | Role |
| --- | --- |
| `src/tests/fabricator/fp3d002a/fp3d002a.assembly.test.ts` | Matrix4 use; ASM-T11; performance measurements |
| `docs/engineering/FP-3D-002A-closure.md` | This document |
| `docs/engineering/FP-3D-002A-assembly-geometry-qualification.md` | Corrected gate honesty + disposal note |
| `docs/engineering/FP-3D-002A-muse-spark-review-packet.md` | Delta packet |

Implementation paths from FP-3D-002A (unchanged in intent this closure): `src/lib/3d/profileRoleContour.ts`, `src/lib/3d/windowGeometry.ts`.

---

## 5. Muse Spark delta packet (concise)

1. Confirm TS6133 / ESLint unused-import failure is gone.  
2. Confirm ASM-T11 applies and measures a real slide transform.  
3. Confirm performance section is descriptive only (no fake thresholds).  
4. Confirm disposal limitation is documented, not silently “fixed.”  
5. Confirm golden fingerprint / authority / commercial BLOCKED / mitres deferred.  
6. Confirm no checkpoint/push/deploy/FP-3D-002B under this closure alone.

Suggested verdict: **PASS (closure)** or **CONDITIONAL PASS** if only browser/OEM gaps remain explicit.

STATUS: **PENDING INDEPENDENT VALIDATION (delta).**
