# FP-STUDIO-002R — Operator-Facing Assembly Configuration Qualification

| Field | Value |
| --- | --- |
| Document ID | FP-STUDIO-002R |
| Date (UTC) | 2026-12-15T00:20:00Z |
| Worktree | `C:\projects\almona-fp-qs-001a` |
| Branch | `engineering/fp-qs-001a` |
| HEAD (dirty tree) | `99c510adcadf138474182ac22f78af12c21225b7` + uncommitted 002/002R |
| Local checkpoint | `99c510ad` — FP-QS + Studio 001/001R validated baseline (not pushed) |
| Prior 002 checksum | `4e704528797cc42ea7999c8ba4d86b180d868cd64d38ba7e7088a1ea083ea08c` |
| Detached checksum | `.artifacts/fp-studio-002r/evidence-manifest.CHECKSUM.txt` |
| Model identifiers | **UNVERIFIED** |
| Browser interaction | **OPERATOR RELEASE BLOCKED — BROWSER INTERACTION UNVERIFIED** |
| Status | **PENDING INDEPENDENT VALIDATION** |

**Software qualification only — not physical manufacturing certification.**  
**Wave-1 manufacturing authority: unavailable.**

---

## 1. Baseline preservation

| Item | Observation |
| --- | --- |
| Branch | `engineering/fp-qs-001a` |
| Checkpoint | `99c510adcadf138474182ac22f78af12c21225b7` (local only) |
| Dirty tree | 002 + 002R sources/tests/docs uncommitted; `.agents/` untracked |
| Sibling AES/OBS | Untouched (`../almona-aes-002` and other sibling worktrees preserved) |
| Auto push/merge/deploy | **None** |

Checkpoint `99c510ad` contains FP-QS and Studio 001/001R only — **not** subsequent Studio 002 assembly sources. Those remain worktree-dirty relative to the checkpoint.

Accepted corrections preserved: FP-QS-001A/B, FP-STUDIO-001, FP-STUDIO-001R (incl. preview-authority addendum), FP-STUDIO-002 assembly contract.

---

## 2. Exact parameter semantics

| Item | Value |
| --- | --- |
| Parameter name | `slidingTrackClearanceMm` (`SystemPack.studioAssemblyGeometry.slidingTrackClearanceMm`) |
| Units | millimetres |
| Geometric meaning | Inward clearance from each face of the (safe) frame depth envelope before placing sliding-track rail centers on the depth (Z) axis |
| Reference datum | Frame cross-section depth centerline (Three.js Z). Overall window width/height unaffected |
| Default (unset) | `min(10, safeDepthMm * 0.15)` mm. For kompen_60_eco frame depth 60 mm → safeDepth 60 → **9 mm** → track centers **±15 mm** (Muse-verified) |
| Synthetic 4 mm | Track centers **±20 mm** (Muse-verified) |
| Effect on sashes/tracks | Two-track layout: outer/inner rail centers move symmetrically on Z; sash leaves follow assigned track indices |
| Relation to frame/sash dims | Uses frame depth (profile height→depth); does not alter cut lengths or sash XY envelope |
| Valid geometric range | `[0, (safeDepth − trackDepth) / 2]` inclusive. For 60 mm frame: trackDepth 12 mm → **max 24 mm** |
| Limit class | **Geometric feasibility** derived from envelope algebra — **not** a manufacturer-certified operating limit |
| Explicitly not | `CuttingCalibration.variations.assemblyClearance` (cut-length only) |

Contract module: `src/lib/fabricator/studio/slidingTrackClearanceContract.ts`.

### 2D limitation

2D drafting / smartDraw does **not** depict depth-axis track spacing. No artificial 2D change was invented.

---

## 3. Bounded validation

`validateSlidingTrackClearanceMm` / `applyStudioSlidingTrackClearance`:

- Reject missing, malformed, non-finite, boolean, and unsupported values.
- Reject negatives (min = 0).
- Reject values above geometry-derived max (including reproduced **10 000 mm**).
- **No silent clamp** — invalid input throws / returns errors; not written as authoritative pack geometry.
- Default configuration preserved when parameter unset on catalog packs.
- UI surfaces actionable messages via `formatSlidingTrackClearanceError`.

---

## 4. System Studio operator control

Reuse of existing `SystemPackTuningStudio` (`/fabricator/studio/data/tuning?systemPackId=…`):

| Exposure | Implementation |
| --- | --- |
| Name + units | “Track clearance (mm)” + help text |
| Current value | Draft input (`data-testid="studio-sliding-track-clearance-input"`) |
| Baseline | System default from `computeSlidingTrackClearanceLimits` |
| Permitted range | Displayed feasibility min–max |
| Validation feedback | Destructive alert on reject |
| Save/apply | Workshop draft via `addCustomSystemAsync` / `addCustomSystem` + `applyStudioSlidingTrackClearance` |
| Reset | Sets draft to system default |
| RTL | `dir="auto"` on card; i18n keys under `fabricator` with English fallbacks |
| Events | `customProfileAdded`, `systemPackTuned`; open pose re-bound only when pack source is not catalog |

Does **not** create a new Studio page, parallel system model, or configuration database. Synthetic values are labeled design/simulation — not supplier specifications.

---

## 5. Operator workflow (engine path)

```
System Studio save
  → applyStudioSlidingTrackClearance (validated)
  → workshop custom system storage
  → customProfileAdded / systemPackTuned
  → bindUnitToStudioEngineering (non-catalog open pose only)
  → invalidateWorkflowEngineeringFromStudioEvent
  → CatalogResolver / resolveEngineeringPackForGeometry
  → getSlidingTrackLayout({ trackClearanceM })
  → regenerate 3D track|* Z
```

Historical catalog-bound designs do **not** automatically adopt workshop overlays. Intentional change requires existing draft/revision / re-bind semantics.

---

## 6. Canonical synchronization

| Path | Status |
| --- | --- |
| Binding-aware 3D | Preserved (`resolveEngineeringPackForGeometry`) |
| Binding-aware BOM | Preserved (`resolvePackForBomEstimate`) |
| Quotation invalidation | BOM cleared on Studio invalidation; unresolved → confidence 0 + `STUDIO_ENGINEERING_UNRESOLVED` |
| Stale-result protections | Existing editGeneration / BOM nulling retained |
| Stable component identities | Frame `partRef`s invariant (SR-T05) |
| Manufacturing authority | Remains unavailable (SR-T11) |

---

## 7. Unresolved engineering (`studioBomUnresolved`)

| Surface | Behavior |
| --- | --- |
| `CompleteBOM.studioEngineeringUnresolved` | Set when pack resolution unresolved |
| Qualification | Forced estimate + reason `STUDIO_ENGINEERING_UNRESOLVED` |
| Confidence | Forced `0` |
| `isQualifiedBOM` | Returns **false** if unresolved (cannot masquerade as qualified) |
| BOMReviewPage / BOMReviewPanel | Explicit unresolved banner (`data-testid="bom-studio-engineering-unresolved"`) |
| 3D preview | Existing non-authoritative `previewAuthority` banners preserved |

No fabricated replacement profile geometry or manufacturing quantities.

---

## 8. Acceptance tests (SR-T01–T11)

| ID | Result |
| --- | --- |
| SR-T01 | PASS — semantics ±15 / ±20 mm contract |
| SR-T02 | PASS — 0 and max accepted |
| SR-T03 | PASS — NaN / Inf / negative / **10000 mm** rejected |
| SR-T04 | PASS — measured track Z vs contract |
| SR-T05 | PASS — frame invariant |
| SR-T06 | PASS — default unchanged |
| SR-T07 | PASS — save→bind→invalidate→3D path |
| SR-T08 | PASS — historical isolation |
| SR-T09 | PASS — unresolved cannot qualify |
| SR-T10 | PASS — fpQs001a + fpStudio001 + fpStudio002 green in verification |
| SR-T11 | PASS — authority unavailable |

Suite: `src/tests/fabricator/fpStudio002r/`.  
Component control test exercises reject/reset UI (not a substitute for browser qualification).

---

## 9. Browser qualification

**OPERATOR RELEASE BLOCKED — BROWSER INTERACTION UNVERIFIED.**

Local worktree has no `.env`, no `E2E_USER_EMAIL` / `E2E_USER_PASSWORD`, and no `tests/e2e/.auth/user.json`. Playwright fabricator routes require authenticated acceptance. Helper/component tests are **not** claimed as completed operator qualification.

---

## 10. Verification gates (this session)

| Gate | Result |
| --- | --- |
| Vitest SR + UI | 12/12 PASS |
| Vitest SS-002 | 11/11 PASS |
| Vitest FP-QS-001a | 20/20 PASS |
| Vitest FP-STUDIO-001 | 14/14 PASS |
| bomQualification | 5/5 PASS |
| ESLint (core 002R) | 0 errors |
| Type-check baseline-delta | PASS |
| Constitutional | PASS (health 98/100; pre-existing Tier-3 warning) |

---

## 11. Changed-file inventory (002R slice + carried 002)

- `src/lib/fabricator/studio/slidingTrackClearanceContract.ts` (**new**)
- `src/lib/fabricator/studio/studioEngineeringBinding.ts`
- `src/lib/3d/windowGeometry.ts`
- `src/lib/fabricator/PresetAwareBOMGenerator.ts`
- `src/lib/fabricator/bom/bomCacheIdentity.ts`
- `src/lib/fabricator/bom/bomQualification.ts`
- `src/types/fabricator.ts`
- `src/components/fabricator/SystemPackTuningStudio.tsx`
- `src/components/fabricator/Window3DGenerator.tsx`
- `src/components/fabricator/workflow/BOMReviewPanel.tsx`
- `src/pages/fabricator/workflow/BOMReviewPage.tsx`
- `src/tests/fabricator/fpStudio002/` (002)
- `src/tests/fabricator/fpStudio002r/` (**new**)
- `docs/engineering/FP-STUDIO-002*.md`, `FP-STUDIO-002R*.md`, `FP-STUDIO-001R-addendum-preview-authority.md`

---

## 12. Rollback

1. Discard uncommitted 002/002R changes relative to `99c510ad` (`git checkout -- …` / `git clean` only for known untracked Studio docs/tests — do **not** wipe `.agents/` or sibling worktrees).
2. Or revert only 002R UI/validation files while keeping validated 002 geometry if an interim tree is intentionally retained.
3. No remote rollback required (nothing pushed).

---

## 13. Stop condition

Bounded customer-facing slice complete for independent validation.  
**Do not begin FP-STUDIO-003** (historical persistence) under this authorization.

STATUS: **PENDING INDEPENDENT VALIDATION.**
