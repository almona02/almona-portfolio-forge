# FP-QS-001B-CLOSE — Final Determinism and Evidence Closure

| Field | Value |
| --- | --- |
| Document ID | FP-QS-001B-CLOSE |
| Date (UTC) | 2026-12-14T23:00:00Z |
| Worktree | `C:\projects\almona-fp-qs-001a` |
| Branch | `engineering/fp-qs-001a` |
| Baseline SHA | `3ba8055ffbde598bc06d0fe07f3cf5541fa15793` |
| Tree | Dirty (Stage B + CLOSE uncommitted) |
| Detached manifest checksum | File `.artifacts/fp-qs-001b-close/evidence-manifest.CHECKSUM.txt` (not inlined — avoids circular self-hash) |
| Document revision | **r2** — checksum location clarified; regenerates affected manifest |
| Model identifiers | **UNVERIFIED** (Cursor Composer agent; Vitest 4.1.12) |

**Software qualification only — not physical manufacturing certification.**  
**STATUS: PENDING INDEPENDENT VALIDATION**  
**Wave-1 manufacturing authority: unavailable**

Prior Stage A/B evidence under `.artifacts/fp-qs-001a/` and `.artifacts/fp-qs-001b/` is preserved.

---

## 1. Exact corrections

### C1 — Deterministic BOM cache profile ordering

- Replaced `localeCompare` in `packContentSlice` profile sort with UTF-16 code-unit comparison (`compareUtf16`, same convention as `compareCanonicalUtf16` in `positionRelease.ts`).
- Tie-break on `role` for same-id distinct roles.
- BOM dependency field matrix from Stage B **unchanged**.
- **Deferred (not changed):** `componentDataSlice` still uses `localeCompare` on component ids.
- **One-time cache cold start:** identity bytes change for packs whose prior locale-ordered profile sequence differs under UTF-16 (e.g. case-sensitive id pairs). Existing cache entries miss once; no formula change.

### Invalid numeric normalization investigation (record only)

`packProfileBomSlice` uses `Number(x) \|\| 0`. Result:

| Input | Normalized slice value | Shares identity with valid width 60? |
| --- | --- | --- |
| `NaN` / `undefined` / `null` / `''` / missing | `0` | **No** |
| explicit `0` | `0` | **No** |
| valid `60` | `60` | (self) |

Invalid inputs can collide **with each other** (missing ≡ NaN ≡ 0 in the slice). That is deferred hygiene, **not** an active authority violation of valid manufacturing inputs. **No escalation; scope not expanded.**

### C2 — CAD conversion regression completion

- Extended invalid-dimension matrix: `null`, `''`, whitespace-only, `true`, `false` (plus prior NaN/±Inf/0/negative/non-numeric).
- `parseCanonicalDimension` now rejects booleans before coercion (`Number(true)===1` was previously a silent acceptance path).
- Eligibility predicate docs clarified: scoped to CAD→canonical validated geometry — **not** a global manufacturing authority.
- **Grid passthrough disclosed:** `cadToCanonical` copies `windowUnit.grid` into `geometry.grid` (aligned with `wizardToCanonical`). Intentional design-grid fidelity; grid shape not revalidated in this converter.
- **`wizardToCanonical` not modified.** Its `parseFloat` overall dimension path is a **deferred qualification finding**.

### C3 — QS-T07 JSON wire-format hop

- Sliding-2s UPVC primary + fixed-window aluminium control now run `PositionV2Row → JSON.stringify/parse → mapPositionRowToWindowUnit`.
- **Classification:** JSON wire-format + production mapping regression. **Not** live DB persistence or complete save/reopen qualification.

### C4 — Dormant 3D cache

- Reconfirmed: no `geometryCache.set` under `src/lib/3d`. Decision unchanged: **KEEP / DEFER to FP-3D-001**. No writes, architecture changes, or CI grep rules added.

---

## 2. Changed-file inventory

| Path | Role |
| --- | --- |
| `src/lib/fabricator/bom/bomCacheIdentity.ts` | C1 UTF-16 pack profile sort |
| `src/lib/workflow/dataConverters.ts` | C2 boolean/whitespace parse + docs; grid disclosure comment |
| `src/tests/fabricator/fpQs001a/fpQs001a.regression.test.ts` | QS-T07 JSON hop; QS-T17 order-independence; B2 null/empty/ws/bool; TS2352 cast fix |
| `src/pages/fabricator/workflow/UnifiedDesignPage.tsx` | Unchanged in CLOSE (Stage B eligibility gate retained) |
| `src/pages/fabricator/workflow/OptimizationPage.failClosed.test.tsx` | Unchanged in CLOSE (Stage A/B QS-T08 retained) |
| `docs/engineering/FP-QS-001B-closure.md` | This record |
| `.artifacts/fp-qs-001b-close/*` | Verification logs + evidence manifest |

Untracked tree still includes `.agents/`, `docs/engineering/` (AES + FP-QS docs), and `src/tests/fabricator/fpQs001a/`. Sibling AES/OBS worktrees not modified.

---

## 3. BOM cache dependency matrix (preserved)

id, role, width, height, thickness, cuttingAllowance, weightPerMeter/unitWeight, costPerMeter, barLength, innerGap, material — presentation name/color/thumbnail omitted.

---

## 4. CAD caller / error-handling (unchanged topology)

| Caller | Behavior |
| --- | --- |
| `UnifiedDesignPage` CAD complete | Blocks `completeStep`/navigate when `!isManufacturingEligibleCanonical` |
| `cadToCanonical` | `validated:false` + `validationErrors` for bad/missing dims |
| `wizardToCanonical` | **Deferred** — still `parseFloat`; out of CLOSE scope |

---

## 5. Verification evidence

### Commands and results

| Gate | Command | Result |
| --- | --- | --- |
| Main suite | `npx vitest run` fpQs001a + OptimizationPage.failClosed + bomCacheIdentity + fabricatorClientV2.mapping | **40 passed** / 4 files |
| Related | workflowStore.identity + failClosed + useUpsertPose.integrity | **25 passed** / 3 files |
| ESLint changed | `npx eslint` on 5 paths | **0 errors**, 63 warnings (pre-existing `any`/unsafe; 2 unnecessary-assertion warnings in test) |
| Type-check | `npm run type-check` (win32 baseline-delta) | **PASS** after TS2352 fix (`as unknown as WindowUnit`). Interim FAIL logged then corrected. **Not** a claim of repo-wide type-clean vs Linux baseline. |
| Constitutional | `npm run validate:constitutional` | **PASS** (pre-existing TIER_LEAKAGE warning on AlgorithmSelector) |

Raw logs: `.artifacts/fp-qs-001b-close/vitest-main.txt`, `vitest-related.txt`, `eslint-changed.txt`, `type-check-baseline-delta.txt`, `constitutional.txt`.

### Test identity notes

- Main corpus unique tests in `fpQs001a.regression.test.ts`: **20** (includes CLOSE additions).
- Overlap: `bomCacheIdentity.test.ts` and mapping tests remain separate suites in the combined 40.
- Added vs Stage B: QS-T17 order-independence; B2 null/empty/ws/bool; QS-T07 JSON hop (rewritten, not removed).

### Runtime / dependency identities

- Node `v22.17.0`, npm `10.9.2`
- `node_modules` → junction to `C:\projects\almona-portfolio-forge\node_modules`
- Vitest `v4.1.12`

---

## 6. Serialization round-trip results

Sliding-2s: id, revision 3, 1800×1500, `kompen_60_eco`, preset `sliding-2s`, component `frame-1`, grid cols=2 preserved after JSON hop.  
Fixed control: aluminium Wave-1 pack, 1200×1400, revision 1 preserved.  
**Not claimed:** Supabase persistence, migrations, or live save/reopen.

---

## 7. 3D dormant-cache decision

**KEEP temporarily / DEFER redesign to FP-3D-001.** No activation under this authorization.

---

## 8. Preserved manufacturing restrictions

- Primary fixture: `sliding-2s` + `kompen_60_eco`, UPVC, **DESIGN / SIMULATION ONLY**.
- Fixed-window aluminium retains its own material/authority classification.
- Wave-1 manufacturing authority remains **unavailable**.
- No production cutting, manufacturing approval, or CNC execution authorized by these regressions.

---

## 9. Remaining risks / deferred findings

1. `componentDataSlice` locale-sensitive id sort.
2. `Number(x)\|\|0` collapses distinct invalids onto `0` (not valid↔invalid collision).
3. `wizardToCanonical` `parseFloat` path unqualified.
4. FP-STUDIO-001 items deferred (CatalogResolver / custom packs / mullion / 2D↔3D sync).
5. AES-005-V / FP-QS-001A-V still **MISSING** (not reconstructed).
6. Constitutional script banner text mentions deployment readiness — ignored; this CLOSE does not authorize deploy.

---

## 10. Rollback

1. Revert CLOSE edits to `bomCacheIdentity.ts`, `dataConverters.ts`, and `fpQs001a.regression.test.ts` (or restore prior Stage B tip).
2. Expect one-time BOM cache cold start again if identity format reverts.
3. Do not roll back Stage A evidence or unrelated worktrees.

---

## 11. Independent validation packet (Muse Spark)

Reproduce:

```bash
cd /c/projects/almona-fp-qs-001a
git rev-parse --abbrev-ref HEAD   # engineering/fp-qs-001a
git rev-parse HEAD                # 3ba8055ffbde598bc06d0fe07f3cf5541fa15793

npx vitest run \
  src/tests/fabricator/fpQs001a/fpQs001a.regression.test.ts \
  src/pages/fabricator/workflow/OptimizationPage.failClosed.test.tsx \
  src/lib/fabricator/bom/bomCacheIdentity.test.ts \
  src/lib/supabase/fabricatorClientV2.mapping.test.ts
# expect 40 passed

rg "localeCompare" src/lib/fabricator/bom/bomCacheIdentity.ts
# packContentSlice must NOT use localeCompare; componentDataSlice may still

rg "geometryCache\\.set" src/lib/3d
# expect no matches
```

Attack claims: UTF-16 order independence; boolean dims rejected; JSON hop classification honesty; no 3D cache writes; no formula/authority changes.

Owner acceptance required. Final status remains software qualification only.

---

## 12. Evidence manifest procedure

Artifacts hashed **after** this document and logs were written. Detached checksum excludes the checksum file itself (no circular self-hash). Verify with:

`sha256sum -c .artifacts/fp-qs-001b-close/evidence-manifest.CHECKSUM.txt`  
(or re-hash body listed in `evidence-manifest-body.txt`).
