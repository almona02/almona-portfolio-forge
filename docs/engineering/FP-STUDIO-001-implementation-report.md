# FP-STUDIO-001 — Unified Profile and System Studio Engineering (Slice 1)

| Field | Value |
| --- | --- |
| Document ID | FP-STUDIO-001 |
| Date (UTC) | 2026-12-14T23:20:00Z |
| Worktree | `C:\projects\almona-fp-qs-001a` |
| Branch | `engineering/fp-qs-001a` |
| Implementation baseline SHA | `3ba8055ffbde598bc06d0fe07f3cf5541fa15793` |
| Accepted FP-QS-001B-CLOSE checksum | `bbf03ffa0909bf7814f08a8d1d6ece8174d56a76d7c30de7f5cfc9cb09d20316` (verified OK) |
| Tree | Dirty — preserves uncommitted FP-QS + this slice (no auto-commit) |
| Model identifiers | **UNVERIFIED** |
| Status | **PENDING INDEPENDENT VALIDATION** |

**Software qualification only — not physical manufacturing certification.**  
**Wave-1 manufacturing authority: unavailable.**  
**AES research / FP-QS remediation phases: closed.**

---

## 1. Accepted implementation baseline

| Check | Result |
| --- | --- |
| Branch / HEAD | `engineering/fp-qs-001a` @ `3ba8055f…` |
| FP-QS-001B-CLOSE manifest | `sha256sum -c` **OK** |
| FP-QS suite re-run before Studio edits | **40 passed** (`.artifacts/fp-studio-001/fp-qs-baseline-rerun.txt`) |
| Sibling AES / OBS worktrees | Not modified |
| Version-controlled checkpoint | Recorded as baseline SHA + CLOSE checksum (commits forbidden by authorization) |

Uncommitted FP-QS corrections retained in-tree (not discarded).

---

## 2. Architecture reused (no parallel authority)

| Capability | Path / symbol |
| --- | --- |
| CatalogResolver | `src/lib/fabricator/catalog/CatalogResolver.ts` |
| loadCustomSystems / addCustomSystem | `src/lib/fabricator/customSystemStorage.ts` |
| useEngineeringSystemPacks | `src/hooks/fabricator/useEngineeringSystemPacks.ts` |
| resolveSystemPackProfiles | `src/lib/fabricator/engineering/resolveSystemPackProfiles.ts` |
| customProfileAdded / systemPackTuned | Studio UI dispatch sites (unchanged emitters) |
| ProfileStudioLite / SystemPackTuningStudio / ProfileTuningStudio | Existing components (not replaced) |
| BOM cache identity | `buildBomCacheIdentity` |
| 3D | `generateModelGeometries` (dormant cache **not** activated) |
| workflowStore invalidation | Extended with Studio event bridge |
| Wave-1 fixture | `WAVE1_UPVC` / `kompen_60_eco` / `sliding-2s` |

---

## 3. Exact implemented product capabilities

### Customer-visible objective
A Studio workshop draft that adjusts **profile frame width** (synthetic test value) and binds a supported **assembly clearance** (mm) is consumed through the **same** `CatalogResolver` path used by engineering, with open-pose BOM/quote invalidated on Studio save events, without granting manufacturing authority.

### Profile adjustment (demonstration)
- **Knob:** `Profile.width` / `height` on frame (`KOMPEN-60-FRAME`).
- **Catalog baseline:** 60 mm.
- **Synthetic Studio overlay:** 62 mm (`SYNTHETIC_FRAME_WIDTH_MM`) — labeled `studio_synthetic_adjustment` / `geometry_provenance: fp-studio-001-synthetic`.
- **Path:** `createSyntheticWorkshopOverlay` → `addCustomSystem` → `findSystemPack` (custom preferred) → `resolveCatalogProfiles`.

### System adjustment (demonstration)
- **Knob:** `CuttingCalibration.variations.assemblyClearance` contract value.
- **Synthetic:** 2 mm (`SYNTHETIC_ASSEMBLY_CLEARANCE_MM`), `synthetic: true` on binding.
- **Path:** `bindUnitToStudioEngineering` → `positionMeta.studioEngineeringBinding.assemblyClearanceMm`.
- Does **not** invent manufacturer kerf/trim or modify cutting formulas.
- **FP-STUDIO-001R clarification:** this clearance is **declared revision metadata only** — it is **not** yet consumed by production 3D/BOM/cut geometry. Future consumer: `EnhancedCalibrationManager` / `CuttingCalibration.variations.assemblyClearance`. Do not treat Slice-1 ST-T03 as operational geometry proof.

### Resolver correction
`findSystemPack` now prefers non-archived custom/workshop overlays over built-in catalog for the same `meta.id` (aligned with `useEngineeringSystemPacks`).  
`findCatalogSystemPack` + `resolvePackForBinding(..., packSource:'catalog')` preserve approved historical geometry.

### Workflow bridge
`customProfileAdded` / `systemPackTuned` → `invalidateWorkflowEngineeringFromStudioEvent()` clears BOM/opt/quote and bumps `editGeneration`.

### Version binding
`StudioEngineeringBinding` on `WindowUnit.positionMeta` (JSON-safe; no DB migration): packId, packSource, packVersion, profileGeometryFingerprint, assemblyClearanceMm, synthetic, manufacturingAuthorityStatus:`unavailable`.

---

## 4. Canonical consumer trace (fixture)

```
Profile/System Studio save
  → customSystemStorage (localStorage; Supabase when signed-in — existing)
  → customProfileAdded
  → useEngineeringSystemPacks invalidate + workflowStore engineering invalidate
  → CatalogResolver.findSystemPack (custom overlay preferred)
  → resolveSystemPackProfiles / resolveCatalogProfiles
  → WindowUnit + studioEngineeringBinding
  → 2D profiles (same resolve) / 3D generateModelGeometries (simplified R3F — not exact DXF section)
  → buildBomCacheIdentity (pack geometry + positionMeta binding)
  → Wave-1 cutting authority: BLOCKED / unavailable
  → Quotation: simulation only
```

| Hop | SOT | Persistence | Invalidation |
| --- | --- | --- | --- |
| Studio draft pack | custom local / owned Supabase row | localStorage (+ optional Supabase) | customProfileAdded |
| Approved catalog | `SYSTEM_PACKS` module | immutable in-repo | N/A |
| Open pose | `workflowStore.currentProject` | draft persist middleware | design edits + Studio events |
| Historical bind | `positionMeta.studioEngineeringBinding` | JSON on pose | resolvePackForBinding |

---

## 5. Persistence and revision limitations

| Capability | Status |
| --- | --- |
| localStorage workshop packs | Available (existing) |
| Supabase owned packs when signed in | Existing path; not newly migrated |
| Durable multi-tenant historical catalog revision ledger | **BLOCKED** — requires separately approved migrations/RLS (ST-T09 gate) |
| Claiming localStorage as complete server integration | **Forbidden** — not claimed |

Application improvements in this slice proceed without the blocked persistence change.

---

## 6. Authority restrictions

- Wave-1 UPVC `manufacturingAuthorityStatus: 'unavailable'` unchanged.
- Bindings always record `manufacturingAuthorityStatus: 'unavailable'`.
- Synthetic knobs never become manufacturing-approved geometry.
- Dormant 3D `geometryCache.set` not activated.
- No formula / CNC / deploy / commit / dependency / migration changes.

---

## 7. Changed-file inventory

| Path | Change |
| --- | --- |
| `src/lib/fabricator/studio/studioEngineeringBinding.ts` | **New** — binding, validation, synthetic overlay, historical resolve |
| `src/lib/fabricator/catalog/CatalogResolver.ts` | Prefer custom overlay; add `findCatalogSystemPack` |
| `src/lib/fabricator/catalog/CatalogResolver.test.ts` | Overlay preference test |
| `src/store/workflowStore.ts` | Studio event → engineering invalidation |
| `src/types/fabricator.ts` | `positionMeta.studioEngineeringBinding` typing |
| `src/tests/fabricator/fpStudio001/fpStudio001.integration.test.ts` | **New** ST-T01–T10 (+ fixture) |
| `docs/engineering/FP-STUDIO-001-*.md` | This report + Muse packet |
| `.artifacts/fp-studio-001/*` | Logs + evidence manifest |

Preserved prior FP-QS edits remain in the dirty tree.

---

## 8. Before / after test evidence

| Suite | Result |
| --- | --- |
| FP-QS baseline re-run | 40 passed |
| CatalogResolver + FP-STUDIO-001 | 19 passed |
| ST-T11 combined (FP-QS + Studio + workflow) | **74 passed** / 8 files |
| ESLint changed | **0 errors** (warnings only) |
| Constitutional | PASS (pre-existing TIER_LEAKAGE warning) |
| Type-check baseline-delta (win32) | **PASS** after TS2339/TS6133 fixes (not a Linux baseline type-clean claim) |

ST-T01–T10 covered in `fpStudio001.integration.test.ts`. ST-T11 = combined re-run above.

**3D note:** Preview uses existing simplified R3F geometry — **not** exact cross-section accuracy. Labeled as such in tests/report.

**Browser screenshots:** Not captured in this agent session (no interactive Studio UI drive). Vitest evidence is the primary artifact.

---

## 9. Remaining blockers / next minimal slice

1. **BLOCKED:** Durable server-side historical catalog revision storage (migrations/RLS) — propose separately.
2. Wire ProfileStudioLite/SystemPackTuningStudio UI save path to call `bindUnitToStudioEngineering` for the *open* pose (optional UX polish; resolver path already works).
3. Sash role naming (`sash_casement` vs `sash_sliding`) for sliding fixtures — deferred qualification.
4. Vendor catalogue ID mismatch (`K60-*` vs `KOMPEN-60-*`) — deferred.
5. Exact DXF cross-section 3D — future milestone (no new CAD kernel).

---

## 10. Rollback

1. Revert Studio slice files listed in §7 (keep FP-QS corrections unless rolling those separately).
2. Restore `findSystemPack` catalog-first order if needed for emergency compatibility.
3. Remove workflow Studio listeners via reverting `workflowStore.ts` bridge.
4. Do not touch OBS/AES worktrees.

---

## 11. Evidence manifest

Finalized after this report and logs. Detached checksum path:

`.artifacts/fp-studio-001/evidence-manifest.CHECKSUM.txt`

No circular self-hash of the checksum file inside the body.
