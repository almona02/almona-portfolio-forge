# FP-STUDIO-002R-CLOSE — Operator Qualification Closure

| Field | Value |
| --- | --- |
| Document ID | FP-STUDIO-002R-CLOSE |
| Date (UTC) | 2026-12-15T09:25:00Z |
| Worktree | `C:\projects\almona-fp-qs-001a` |
| Branch | `engineering/fp-qs-001a` |
| HEAD (dirty) | `99c510adcadf138474182ac22f78af12c21225b7` + uncommitted 002 / 002R / 002R-CLOSE |
| Local checkpoint | `99c510ad` (FP-QS + Studio 001/001R; not pushed) |
| Prior 002R checksum | `42a57981f0fcc7b8c0f9d11cd28c0e6a07bd2dbab68fba23057b9455d8e8bd61` (preserved) |
| Closure evidence | `.artifacts/fp-studio-002r-close/` |
| Detached checksum | `.artifacts/fp-studio-002r-close/evidence-manifest.CHECKSUM.txt` |
| Model identifiers | **UNVERIFIED** |
| Status | **PENDING INDEPENDENT VALIDATION** (closure package) |

**Software qualification only — not physical manufacturing certification.**  
**Wave-1 manufacturing authority: unavailable (unchanged).**

---

## Separate verdicts

| Domain | Verdict |
| --- | --- |
| **Engineering correctness** | **PASS** (Muse Spark independent validation of 002R + this closure delta) |
| **Operator readiness** | **UNVERIFIED** — **OPERATOR RELEASE BLOCKED — BROWSER INTERACTION UNVERIFIED** |

---

## 1. Baseline preservation

| Item | Observation |
| --- | --- |
| Branch | `engineering/fp-qs-001a` |
| Checkpoint | `99c510adcadf138474182ac22f78af12c21225b7` |
| Sibling AES | `../almona-aes-002` preserved |
| Prior evidence | `.artifacts/fp-studio-002r/` retained; closure writes `.artifacts/fp-studio-002r-close/` |
| Push / merge / deploy | None |
| FP-STUDIO-003 | Not started |

---

## 2. Muse / independent validator delta (this closure)

| Topic | Delta |
| --- | --- |
| Functional vs ordering | Ordering max (coincident Z=0) = `(safeDepth − trackDepth)/2` → **24 mm** @ 60 mm frame. Functional max = `(safeDepth − 2·trackDepth)/2` → **18 mm**. Coincident tracks rejected for operator save/apply. |
| Default / synthetic | Default **9 mm → ±15 mm** and synthetic **4 mm → ±20 mm** preserved (both ≤ functional max). |
| Sash stacking | No manufacturer-certified sash nesting clearance in available inputs; operator release of unsupported configs remains blocked. Functional limit uses track envelope algebra only. |
| Invalid stored | Preview falls back to system-default tracks with `previewAuthority: invalid_track_clearance_defaulted` + `trackClearanceDiagnostic` (stored mm retained; storage not overwritten). |
| Save path | Real `saveSlidingTrackClearance` handler exercised; local workshop draft allowed without sign-in; Supabase sync still gated on `userId`. |
| BOM wording | Unresolved vs non-authoritative estimate vs qualified vs manufacturing-authorized distinguished; authority not strengthened/weakened. |
| Browser | Still blocked — no `.env` / E2E credentials in worktree. |
| UI test hygiene | Prior unhandled `matchMedia` / PerformanceMonitoring timers = test environment / async cleanup (mocked). CalibrationLearner noise = incomplete supabase mock when Studio tree loaded AI panel (mocked panel + chain). Not application defects in the authorized slice. |

---

## 3. Functional assembly boundary

For 2-track layout (contract algebra, mm):

- `zStart = −safe/2 + clearance + trackDepth/2`
- `zEnd = +safe/2 − clearance − trackDepth/2`
- At **ordering max** clearance, `zStart = zEnd = 0` (rails coincide) — **not** a valid functional sliding assembly.
- **Functional** requirement from available track geometry: center separation ≥ `trackDepth` ⇒ clearance ≤ `(safe − 2·trackDepth)/2`.

| Limit | 60 mm frame (trackDepth 12) | Operator contract |
| --- | --- | --- |
| `maxOrderingClearanceMm` | 24 mm | Rejected for save/apply (non-functional) |
| `maxFunctionalClearanceMm` | 18 mm | Inclusive operator maximum |
| Default | 9 mm | Unchanged |
| Synthetic demo | 4 mm | Unchanged |

Module: `src/lib/fabricator/studio/slidingTrackClearanceContract.ts`.

---

## 4. Operator save regression

Component test: `SystemPackTuningStudio.trackClearance.test.tsx` — invokes the **actual** UI save handler (not a test-local duplicate).

Verified:

- Valid entry (4 mm) → workshop `almona_custom_systems_v2` store
- Open-pose binding update (`packSource: custom`)
- `customProfileAdded` / `systemPackTuned` dispatch + BOM invalidation
- Regenerated track Z ≈ ±20 mm
- Reset draft to system default
- Catalog-bound historical pose unchanged
- 10 000 mm rejected; nothing written to store

---

## 5. Invalid stored configuration

| Behavior | Implementation |
| --- | --- |
| Detection | `validateSlidingTrackClearanceMm` on persisted pack value during geometry resolve |
| Preview | System-default track layout (not the invalid saved value) |
| Diagnostic | `FrameGeometry.trackClearanceDiagnostic` + `previewAuthority: invalid_track_clearance_defaulted` |
| UI | Window3DGenerator banner (`data-testid="track-clearance-invalid-diagnostic"`) |
| Storage | **Not** auto-overwritten or approved |

---

## 6. BOM / quotation wording

| State | Presentation | Enforcement (unchanged strength) |
| --- | --- | --- |
| Unresolved engineering | Destructive banner — blocked as current estimate/quotation; confidence 0 | `studioEngineeringUnresolved` + `isQualifiedBOM` false |
| Non-authoritative estimate | Amber banner when not unresolved and not qualified | Existing qualification reasons |
| Qualified BOM | Existing qualified badge / gates | `isQualifiedBOM` |
| Manufacturing-authorized | Not granted by this slice | Wave-1 authority remains **unavailable** |

---

## 7. Browser qualification

**OPERATOR RELEASE BLOCKED — BROWSER INTERACTION UNVERIFIED.**

No local `.env`, `E2E_USER_EMAIL` / `E2E_USER_PASSWORD`, or `tests/e2e/.auth/user.json`. Authenticated Playwright fabricator routes were not executable. Component save-path tests are **not** claimed as browser operator qualification. Arabic RTL: `dir="auto"` retained on Studio control and banners; live RTL browser pass not performed.

---

## 8. Test hygiene (reported UI errors)

| Observation | Classification | Action |
| --- | --- | --- |
| `window.matchMedia is not a function` after UI test | Test environment / async PerformanceMonitoring timers after unmount | Mock `@/lib/performance-monitoring`; `cleanup()` in `afterEach` |
| Uncaught timer exceptions (3) | Same root cause | Same mock — no production code change |
| `CalibrationLearner` / `supabase.from(...).not` | Incomplete test supabase mock when Studio imported AISuggestionPanel | Mock AISuggestionPanel + thenable query chain — **not** an app defect in this slice |

After hygiene: UI save suite runs **clean** (0 uncaught exceptions, 2/2 PASS).

---

## 9. Verification gates (closure session)

| Gate | Result |
| --- | --- |
| Vitest fpStudio002 + fpStudio002r | 25/25 PASS |
| Vitest FP-QS-001a + Studio 001 + bomQualification | 39/39 PASS |
| ESLint (changed scope) | 0 errors |
| Type-check baseline-delta | PASS |
| Constitutional | PASS (98/100; pre-existing Tier-3 warning) |

---

## 10. Changed-file inventory (closure delta atop 002R)

- `src/lib/fabricator/studio/slidingTrackClearanceContract.ts` — functional vs ordering limits
- `src/lib/3d/windowGeometry.ts` — invalid-stored diagnostic + preview authority
- `src/components/fabricator/Window3DGenerator.tsx` — diagnostic banner
- `src/components/fabricator/SystemPackTuningStudio.tsx` — functional range UI; local workshop draft save
- `src/pages/fabricator/workflow/BOMReviewPage.tsx` — wording
- `src/components/fabricator/workflow/BOMReviewPanel.tsx` — wording
- `src/tests/fabricator/fpStudio002r/*` — SR-T09b + real save-path tests
- `docs/engineering/FP-STUDIO-002R-closure.md` (this file)

Prior 002R docs/artifacts preserved under `docs/engineering/FP-STUDIO-002R-*.md` and `.artifacts/fp-studio-002r/`.

---

## 11. Remaining limitations

1. Browser operator qualification blocked (credentials / env unavailable).
2. Sash-stacking manufacturer clearances not in inputs — functional limit is track-envelope based only.
3. 2D does not depict depth-axis track spacing (unchanged).
4. `fabricator_system_pack_history` persistence deferred (FP-STUDIO-003 not authorized).
5. Manufacturing authority remains unavailable.

---

## 12. Rollback

1. Keep `.artifacts/fp-studio-002r/` as prior revision.
2. Discard closure+002R dirty tree relative to `99c510ad` if full rollback required.
3. No remote rollback (nothing pushed).

---

## 13. Stop condition

Bounded closure complete. **Do not begin FP-STUDIO-003.**

| Verdict | Value |
| --- | --- |
| Engineering correctness | **PASS** (pending reaffirmation of this delta by independent validator as needed) |
| Operator readiness | **UNVERIFIED / RELEASE BLOCKED** |

STATUS: **PENDING INDEPENDENT VALIDATION** of this closure package.  
Software qualification only — not physical manufacturing certification.
