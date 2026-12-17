# FP-STUDIO-002 — Operational System Studio Assembly Engineering

| Field | Value |
| --- | --- |
| Document ID | FP-STUDIO-002 |
| Date (UTC) | 2026-12-14T23:56:00Z |
| Worktree | `C:\projects\almona-fp-qs-001a` |
| Branch | `engineering/fp-qs-001a` |
| Validated checkpoint commit | `99c510adcadf138474182ac22f78af12c21225b7` (local only; not pushed) |
| Prior 001R checksum | `878c6c56d5b75ed1cfc3b9f62fb896920a95f17633151cf3bf252d91a572af5d` |
| Detached checksum | `.artifacts/fp-studio-002/evidence-manifest.CHECKSUM.txt` |
| Model identifiers | **UNVERIFIED** |
| Browser interaction | **UNVERIFIED** |
| Status | **PENDING INDEPENDENT VALIDATION** |

**Software qualification only — not physical manufacturing certification.**  
**Wave-1 manufacturing authority: unavailable.**

---

## 1. Checkpoint

Owner-authorized local Git checkpoint created before 002 implementation:

- Commit: `99c510ad` — FP-QS + Studio 001/001R validated sources and engineering docs.
- Not pushed, merged, or deployed.
- Sibling AES/OBS worktrees untouched.
- `.agents/` left untracked.

---

## 2. FP-STUDIO-001R closure

Additive addendum (original 001R report preserved):

`docs/engineering/FP-STUDIO-001R-addendum-preview-authority.md`

| Finding | Correction |
| --- | --- |
| Unresolved/mismatch fallback | Documented + `previewAuthority` + Window3DGenerator banner |
| FrameGeometry ≠ manufacturing | Documented in addendum + FrameGeometry comments |
| Fallback-profile comment | Corrected in `resolveSystemProfiles` |
| 3D vs BOM vs catalog cutting | Documented; BOM now uses `resolvePackForBomEstimate` |
| assemblyClearance “operational” | Corrected: cut-length only in `EnhancedCalibrationManager` |

---

## 3. Operational assembly relationship (exactly one)

**Selected:** geometric **sliding track Z clearance** inside frame depth.

| Item | Detail |
| --- | --- |
| Contract | `SystemPack.studioAssemblyGeometry.slidingTrackClearanceMm` |
| Helper | `applyStudioSlidingTrackClearance` |
| Consumer | `getSlidingTrackLayout(..., { trackClearanceM })` in `windowGeometry.ts` |
| Fixture | sliding-2s + kompen_60_eco UPVC |
| Synthetic demo | **4 mm** clearance (`SYNTHETIC_TRACK_CLEARANCE_MM`) — non-authoritative |
| Not used | `CuttingCalibration.variations.assemblyClearance` (adds to **cut length**, not track Z) |

### Measured improvement (runtime geometry)

Independent expected Z from clearance formula (not from `getSlidingTrackLayout`).

Default clearance ≈ `min(0.01, safeDepth*0.15)` m → two track Z positions.  
Synthetic 4 mm → tighter Z span; measured track centers change by **> 1e-4 m**.

### 2D limitation

2D drafting/smartDraw **does not** depict sliding track Z rails — documented; no artificial 2D offset invented.

### BOM / quote

Track clearance is placement geometry; BOM **quantities** need not change. Pack fingerprint includes `studioAssemblyGeometry` so identity invalidates when clearance changes. Binding-aware BOM pack resolution prevents catalog-bound estimates from silently using a newer overlay.

---

## 4. Consumer trace

```
applyStudioSlidingTrackClearance / createSyntheticWorkshopOverlay
  → addCustomSystem (workshop storage)
  → customProfileAdded → workflow invalidation
  → CatalogResolver.findSystemPack
  → bindUnitToStudioEngineering (slidingTrackClearanceMm on binding)
  → generateModelGeometries → getSlidingTrackLayout(trackClearanceM)
  → measurable track|* Z
  → PresetAwareBOMGenerator → resolvePackForBomEstimate (historical catalog preserved)
```

System Studio UI number field: contract + helpers are in place for workshop packs; **browser save→preview drive UNVERIFIED** this session.

---

## 5. Historical persistence (`fabricator_system_pack_history`)

| Question | Finding |
| --- | --- |
| Migration in source | Yes — `supabase/migrations/20261106000000_admin_catalog_versioning.sql` |
| Deployed in target env? | **UNVERIFIED** (no production DB interaction authorized) |
| Immutable | Yes — append-only; no UPDATE/DELETE RLS |
| Revision id | `(pack_id, version)` unique |
| Spec snapshot | `spec JSONB` |
| Tenant isolation | RLS owner/tenant + admin global policies |
| Studio binding → history row | **Not wired** — propose FP-STUDIO-003 contract |
| Deterministic reconstruct | Possible from history `spec` **if** deployed and populated |

**FP-STUDIO-003 proposal (smallest):** extend `StudioEngineeringBinding` with optional `packHistoryVersion` + loader `loadPackHistorySnapshot(packId, version)` — no new table.

---

## 6. Distinctions

| Claim | Status |
| --- | --- |
| Runtime track Z verification | **Verified** (Vitest SS-T03) |
| Browser System Studio interaction | **UNVERIFIED** |
| Local persistence (customSystemStorage) | Exercised in tests |
| Durable server history linkage | **Deferred** (FP-STUDIO-003) |
| Simplified profile geometry | Labeled |
| Exact DXF cross-section | **Not claimed** |
| Physical manufacturing certification | **Not claimed** |

---

## 7. Changed-file inventory (002)

| Path | Role |
| --- | --- |
| `src/types/fabricator.ts` | `studioAssemblyGeometry` + binding track field |
| `src/lib/fabricator/studio/studioEngineeringBinding.ts` | Track clearance helpers, BOM resolve, fingerprint |
| `src/lib/3d/windowGeometry.ts` | Track clearance consumer; previewAuthority |
| `src/lib/fabricator/bom/bomCacheIdentity.ts` | Hash studioAssemblyGeometry |
| `src/lib/fabricator/PresetAwareBOMGenerator.ts` | Binding-aware pack for estimates |
| `src/components/fabricator/Window3DGenerator.tsx` | Unresolved/mismatch banners |
| `src/tests/fabricator/fpStudio002/fpStudio002.assembly.test.ts` | SS-T01–T10 |
| `docs/engineering/FP-STUDIO-001R-addendum-preview-authority.md` | Additive 001R closure |
| `docs/engineering/FP-STUDIO-002-*.md` | This report + Muse packet |

---

## 8. Verification

| Gate | Result |
| --- | --- |
| Studio 001+002 | 25 passed |
| SS-T11 combined (+ FP-QS + layout) | **103 passed** / 10 files |
| ESLint changed | 0 errors |
| Constitutional | PASS |
| Type-check | See artifact |

---

## 9. Rollback

1. Revert 002 commit(s) after checkpoint `99c510ad` (or restore listed files).
2. Checkpoint `99c510ad` remains the validated 001R baseline.
3. Do not push or touch OBS/AES trees.

---

## 10. Stop

One operational assembly relationship delivered. No assemblyClearance→3D wiring, no migrations, no cache activation, no CAD kernel.
