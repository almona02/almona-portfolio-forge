# FP-STUDIO-001R — Revision-Aware 3D Synchronization

| Field | Value |
| --- | --- |
| Document ID | FP-STUDIO-001R |
| Date (UTC) | 2026-12-14T23:35:00Z |
| Worktree | `C:\projects\almona-fp-qs-001a` |
| Branch | `engineering/fp-qs-001a` |
| Baseline SHA | `3ba8055ffbde598bc06d0fe07f3cf5541fa15793` |
| Prior FP-STUDIO-001 checksum | `e923c1dd001b523973e8568fd28a08a80a31f06e9488138732a5d73e6721aa57` (verified OK) |
| Detached checksum | `.artifacts/fp-studio-001r/evidence-manifest.CHECKSUM.txt` |
| Model identifiers | **UNVERIFIED** |
| Status | **PENDING INDEPENDENT VALIDATION** |

**Software qualification only — not physical manufacturing certification.**  
**Wave-1 manufacturing authority: unavailable.**

---

## 1. Exact reproduced defect

`resolveSystemProfiles` in `src/lib/3d/windowGeometry.ts` resolved packs via:

`SYSTEM_PACKS.find(pack => pack.meta.id === windowUnit.systemPackId)`

That bypassed `CatalogResolver.findSystemPack` (workshop overlay preference) and `resolvePackForBinding` (historical catalog/custom isolation).

**Fixture:** `sliding-2s` + `kompen_60_eco` (UPVC, DESIGN/SIMULATION ONLY).

| Configuration | Frame width (mm) | Pre-001R 3D `frame.profile.width` (m) |
| --- | --- | --- |
| Built-in catalog | 60 | 0.06 |
| Synthetic custom overlay | 62 | **0.06 (incorrect — catalog still used)** |

Slice-1 ST-T04 only asserted geometry truthiness, so the gate stayed unsatisfied.

---

## 2. Minimal source changes

| Path | Change |
| --- | --- |
| `src/lib/3d/windowGeometry.ts` | `resolveSystemProfiles` → `resolveEngineeringPackForGeometry` + `resolveSystemPackProfiles`; attach `engineeringPackResolution` on `FrameGeometry`; remove `SYSTEM_PACKS` import |
| `src/lib/fabricator/studio/studioEngineeringBinding.ts` | Add `resolveEngineeringPackForGeometry`; clarify assemblyClearance is non-operational metadata |
| `src/tests/fabricator/fpStudio001/fpStudio001.integration.test.ts` | Measurable ST-T04; historical 3D / missing-custom / fingerprint mismatch |
| `docs/engineering/FP-STUDIO-001-implementation-report.md` | Clearance documentation correction |
| `docs/engineering/FP-STUDIO-001R-3d-synchronization.md` | This record |

**Not changed:** manufacturing formulas, Wave-1 authority, geometry cache writes, DB, dependencies, bulk `SYSTEM_PACKS.find` migration.

---

## 3. Actual caller trace

```
Window3DGenerator / DualOutputGenerator
  → generateModelGeometries(windowUnit, pattern)
  → generatePresetAwareGeometries / generateGenericGeometries
  → resolveSystemProfiles
  → resolveEngineeringPackForGeometry(unit)
       unbound → findSystemPack (custom overlay preferred)
       catalog-bound → resolvePackForBinding → built-in catalog
       custom-bound → resolvePackForBinding → custom only (fail closed if missing)
  → resolveSystemPackProfiles(pack)
  → generateProfileCrossSection(frameProfile)  // width_mm / 1000 → meters
  → FrameGeometry.frame.profile.width (+ engineeringPackResolution)
```

**Browser Studio save → 3D UI:** **UNVERIFIED** in this session (no interactive browser drive).  
Production geometry function path above is covered by Vitest. Existing `customProfileAdded` → workflow invalidation remains from Slice 1; open-pose auto-rebind on Studio save is not newly claimed.

---

## 4. Before / after geometry measurements

Independent expected values: `width_mm / 1000` (not from `generateModelGeometries`).

| Case | Expected `frame.profile.width` (m) | After 001R |
| --- | --- | --- |
| Catalog-bound / catalog-only | 0.060 | **PASS** (`toBeCloseTo`) |
| Unbound + custom overlay 62 mm | 0.062 | **PASS** |
| Custom-bound + overlay present | 0.062 | **PASS** |
| Catalog-bound + conflicting overlay | 0.060 | **PASS** (does not adopt 0.062) |
| Custom-bound + custom removed | unresolved (`ok:false`) | **PASS** (no catalog substitute) |
| Fingerprint mismatch | catalog width 0.060 + `fingerprintMismatch:true` | **PASS** |

Simplified-geometry labeling preserved — **not** exact DXF cross-section accuracy.

---

## 5. Distinctions (explicit)

| Claim | Status |
| --- | --- |
| Correct catalog / workshop resolution for 3D | **Verified** (Vitest) |
| Correct measurable simplified profile width | **Verified** |
| Exact profile cross-section accuracy | **Not claimed** |
| Browser interaction / Studio UI usability | **UNVERIFIED** |
| Physical manufacturing certification | **Not claimed** |
| Wave-1 manufacturing authority | Still **unavailable** |

---

## 6. System Studio clearance boundary

`assemblyClearanceMm` on `studioEngineeringBinding` is **declared revision metadata only**.

| Item | Detail |
| --- | --- |
| Existing consumer (future) | `EnhancedCalibrationManager` applying `CuttingCalibration.variations.assemblyClearance` |
| Documented meaning | Length/assembly clearance variation (mm) on a cutting calibration row |
| Smallest future integration | Wire bound clearance into calibration context for the authorized fixture — **separate milestone**; not done here |
| Artificial 3D offset | **Not** introduced |

---

## 7. Authority protection

- Bindings retain `manufacturingAuthorityStatus: 'unavailable'`.
- Custom overlays do not inherit manufacturing approval by sharing a catalog ID.
- FP-QS fail-closed / Wave-1 tests re-run green.

---

## 8. Verification commands / results

```text
npx vitest run …fpStudio001 + CatalogResolver
→ 21 passed

npx vitest run FP-QS + Studio + workflow + windowGeometry.layoutAccuracy
→ 92 passed / 9 files

npx eslint (changed) → 0 errors
npm run validate:constitutional → PASS
npm run type-check → see artifact (win32 baseline-delta)
```

Raw logs: `.artifacts/fp-studio-001r/`.

---

## 9. Rollback

1. Restore `resolveSystemProfiles` to prior `SYSTEM_PACKS.find` behavior only if emergency (not recommended).
2. Prefer reverting the 001R file set listed in §2 while keeping FP-QS + Slice-1 CatalogResolver preference.
3. Do not touch unrelated worktrees.

---

## 10. Deferred (not authorized here)

- Assembly-clearance production consumption.
- Durable catalog persistence / migrations.
- Comprehensive 3D redesign / CAD kernels.
- Geometry cache activation.
- Browser E2E Studio→3D drive.

---

## 11. Independent Muse Spark delta packet

### Reproduce

```bash
cd /c/projects/almona-fp-qs-001a
git rev-parse HEAD   # 3ba8055ffbde598bc06d0fe07f3cf5541fa15793
sha256sum -c .artifacts/fp-studio-001/evidence-manifest.CHECKSUM.txt

npx vitest run src/tests/fabricator/fpStudio001/fpStudio001.integration.test.ts
# ST-T04: catalog 0.06 vs overlay 0.062 on geometry.frame.profile.width

rg "SYSTEM_PACKS\\.find" src/lib/3d/windowGeometry.ts
# expect no matches

rg "resolveEngineeringPackForGeometry" src/lib/3d/windowGeometry.ts
```

### Claims

| ID | Claim |
| --- | --- |
| R-001 | Pre-fix: SYSTEM_PACKS.find bypassed custom overlay in 3D |
| R-002 | Post-fix: unbound overlay yields frame.profile.width ≈ 0.062 |
| R-003 | Catalog-bound retains 0.060 with conflicting overlay |
| R-004 | Missing custom bind → unresolved, no catalog substitute |
| R-005 | Fingerprint mismatch flagged without adopting wrong pack |
| R-006 | assemblyClearance not claimed as operational 3D effect |
| R-007 | No formula/authority/cache/migration changes |
| R-008 | Browser Studio path UNVERIFIED |

Required Muse verdict: PASS | CONDITIONAL PASS | FAIL | BLOCKED. Owner acceptance required.
