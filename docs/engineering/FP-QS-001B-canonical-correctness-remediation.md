# FP-QS-001B — Bounded Canonical Correctness Remediation

| Field | Value |
| --- | --- |
| Document ID | FP-QS-001B |
| Stage | **B complete** — authorized B1/B2 only; 3D cache not activated |
| Date (UTC) | 2026-12-14T22:43:45Z |
| Worktree | `C:\projects\almona-fp-qs-001a` |
| Branch | `engineering/fp-qs-001a` |
| Baseline SHA | `3ba8055ffbde598bc06d0fe07f3cf5541fa15793` |
| Detached manifest checksum | `7dafbd3777eb6bae55d5da51fa7b6cf4ec707c4c0f78a8ea8c7fec26b5bb3973` |

**Software qualification only — not physical manufacturing certification.**  
**STATUS: PENDING INDEPENDENT VALIDATION**

---

## 1. Evidence and baseline closure

### 1.1 Branch / worktree contradiction (resolved)

| Observation | Resolution |
| --- | --- |
| Path `almona-fp-qs-001a` was on `engineering/aes-002-native-foundation` at Stage B start (Muse-likely observation) | **Verified** |
| Ref `engineering/fp-qs-001a` existed at same SHA | **Verified** |
| Stage B action | `git checkout engineering/fp-qs-001a` — now active |
| HEAD vs assessed SHA | **Identical** — no intervening committed drift |

### 1.2 Preservation

| Tree | Status |
| --- | --- |
| OBS `almona-portfolio-forge` / `obs/02-backend-sentry-envelope` | Not modified by Stage B |
| AES `almona-aes-002` | Preserved |
| Stage A tests / evidence under `.artifacts/fp-qs-001a/` | Preserved |

### 1.3 Missing historical reviews (explicit)

| Artifact | Status |
| --- | --- |
| AES-005-V | **MISSING** — not in workspace; **not reconstructed** |
| AES-005 supplemental consolidated verdict | **MISSING** |
| FP-QS-001A-V | **MISSING** |
| AES-005R post-review edits | **None** in Stage B (file unchanged) |

Owner-supplied archive of those PDFs/docs remains required for complete historical chain.

### 1.4 Manifest

- Body: `.artifacts/fp-qs-001b/evidence-manifest-body.txt`
- Detached checksum: `.artifacts/fp-qs-001b/evidence-manifest.CHECKSUM.txt` → `7dafbd3777eb6bae55d5da51fa7b6cf4ec707c4c0f78a8ea8c7fec26b5bb3973`
- Model identifiers: **UNVERIFIED** beyond Cursor Composer + Vitest runner
- Runtime deps: `node_modules` junction → portfolio-forge (reuse; not a new install)

---

## 2. Authorized source and test modifications

| Path | Change |
| --- | --- |
| `src/lib/fabricator/bom/bomCacheIdentity.ts` | **B1** — `packContentSlice` includes BOM-affecting profile geometry/allowance/cost/weight/bar/innerGap |
| `src/lib/workflow/dataConverters.ts` | **B2** — `parseCanonicalDimension`, `isManufacturingEligibleCanonical`, fail-closed `cadToCanonical` |
| `src/pages/fabricator/workflow/UnifiedDesignPage.tsx` | Gate CAD complete: incomplete drafts do not `completeStep` / navigate |
| `src/tests/fabricator/fpQs001a/fpQs001a.regression.test.ts` | Rewritten QS-T07/T17/T18/B2 contracts |
| `src/pages/fabricator/workflow/OptimizationPage.failClosed.test.tsx` | Stage A QS-T08 retained |

**Not modified:** manufacturing formulas, Wave-1 authority flags, 3D cache write path, DB, skills.

---

## 3. B1 — BOM cache dependency matrix

| Profile / pack field | In cache identity? | Justification |
| --- | --- | --- |
| id / profileId | **IN** | Identity |
| role / profileRole | **IN** | Role-based BOM selection |
| width, height, thickness | **IN** | ProfileBOMCalculator deductions / cuts |
| cuttingAllowance | **IN** | Cut length accounting |
| weightPerMeter / unitWeight | **IN** | BOM weight rows |
| costPerMeter | **IN** | BOM cost rows |
| barLength / specifications.barLength / stockLengthMm | **IN** | Stock length defaults |
| innerGap | **IN** | Glazing/sash fit affecting cuts |
| material | **IN** | Material family semantics |
| meta.version | **IN** | Pack revision |
| name, color, thumbnailUrl | **OUT** | Presentation-only |

Pre-fix (Stage A QS-T17): same id/role different width → **same** hash.  
Post-fix: same case → **different** hash; identical semantics → **stable** hash.

---

## 4. B2 — CAD conversion caller / error-handling matrix

| Caller | Behavior after B2 |
| --- | --- |
| `UnifiedDesignPage.handleDraftingComplete` | Converts; if not `isManufacturingEligibleCanonical`, keeps model in local state, **does not** complete design or navigate |
| Incomplete / invalid dims | `validated:false` + `validationErrors`; geometry placeholders 0 only with invalid flag |
| Valid positive finite dims | `validated:true`; manufacturing-eligible |

| Input | Outcome |
| --- | --- |
| Missing windowUnit | Incomplete draft; not eligible |
| NaN / ±Infinity / ≤0 / non-numeric | `invalid_overall_*`; not eligible |
| Positive finite W/H | Eligible |

---

## 5. Pre-fix / post-fix executable evidence

### Pre-fix (Stage A)

- Command: Stage A vitest (29/29) with QS-T17 **characterizing collision** (`keyA === keyB`).
- Log: `.artifacts/fp-qs-001a/vitest-stage-a.txt`

### Post-fix (Stage B)

```text
npx vitest run \
  src/tests/fabricator/fpQs001a/fpQs001a.regression.test.ts \
  src/pages/fabricator/workflow/OptimizationPage.failClosed.test.tsx \
  src/lib/fabricator/bom/bomCacheIdentity.test.ts \
  src/lib/supabase/fabricatorClientV2.mapping.test.ts
# → 4 files, 38 passed

npx vitest run \
  src/store/workflowStore.identity.test.ts \
  src/store/workflowStore.failClosed.test.ts \
  src/hooks/useUpsertPose.integrity.test.tsx
# → 3 files, 25 passed

npx eslint <changed files>
# → 0 errors, 59 warnings (pre-existing style; no new errors)
```

Logs: `.artifacts/fp-qs-001a/vitest-stage-b.txt`, `vitest-stage-b-related.txt`, `eslint-changed.txt`.

| Suite count | Notes |
| --- | --- |
| Stage A baseline | 29 |
| Stage B FP-QS + related BOM/mapping | **38** (quality > preserving 29) |
| Related store/upsert | **25** preserved green |

---

## 6. 3D dormant-cache decision

| Check | Result |
| --- | --- |
| `geometryCache.get` | Present in `generateModelGeometries` |
| `geometryCache.set` | **Absent** anywhere in `windowGeometry.ts` |
| Runtime reuse | **Impossible** on current write path |
| Customer stale-render from this Map | **Dormant** — not an active stale-rendering defect |
| QS-T18 | Replaced mirror with `generateModelGeometries` reachability tests |

**Recommendation: DEFER redesign to FP-3D-001.**  
Temporary **KEEP** dead Map (no activation, no eviction expansion).  
**REMOVE** only with separate approval.

---

## 7. QS-T07 serialization round-trip

| Classification | **Serialization round-trip** via `positions_v2` row shape → `mapPositionRowToWindowUnit` |
| --- | --- |
| Not claimed | Live Supabase / local DB / mock persistence service |

Primary `sliding-2s` + UPVC kompen; control fixed + aluminium Wave-1 — both green.

---

## 8. Preserved manufacturing restrictions

- Fixture: `sliding-2s` + `kompen_60_eco` (**UPVC**) — **DESIGN / SIMULATION ONLY**
- Wave-1 `manufacturingAuthorityStatus: 'unavailable'` unchanged
- Simulation still cannot record production evidence (existing failClosed tests)
- No CNC / no authority elevation

---

## 9. Remaining risks

1. Historical AES-005-V / 001A-V artifacts still missing  
2. Live persistence not exercised  
3. Studio pack mutation without measuring/design setters still deferred  
4. Dormant 3D cache key still weak if someone later adds `.set` without fixing key  
5. `wizardToCanonical` still uses parseFloat without the new eligibility helper (out of B2 scope)

---

## 10. Deferred FP-STUDIO-001

CatalogResolver / loadCustomSystems / useEngineeringSystemPacks / customProfileAdded — **preserve findings; do not replace**. No global fingerprint invalidation, server custom-pack persistence, schema migrations, or mullion manufacturing semantics in this stage.

---

## 11. Rollback procedure

1. Revert the four application/test source files listed in §2 (or `git checkout --` those paths).  
2. Restore Stage A characterization expectations if needed.  
3. Re-run Stage A vitest command.  
4. Do **not** flip Wave-1 authority or formula files (unchanged).

---

## 12. Stage B outcome

| Item | Result |
| --- | --- |
| B1 BOM cache | **Done** |
| B2 CAD dimensions | **Done** |
| 3D cache activation | **Not authorized / not done** — DEFER |
| FP-STUDIO-001 | **Not started** |

**Stop.** No further expansion without owner authorization.
