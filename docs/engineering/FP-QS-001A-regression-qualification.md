# FP-QS-001A — Canonical Synchronization and Industrial Regression Qualification

| Field | Value |
| --- | --- |
| Document ID | FP-QS-001A |
| Stage | **A complete** — regression tests + non-destructive validation only |
| Date (UTC) | 2026-12-14T22:28:16Z |
| Worktree | `C:\projects\almona-fp-qs-001a` |
| Branch | `engineering/fp-qs-001a` |
| Baseline SHA | `3ba8055ffbde598bc06d0fe07f3cf5541fa15793` |
| Assessed SHA match | **YES** (identical) |
| Parent AES worktree | `C:\projects\almona-aes-002` (preserved; OBS preserved) |

**Software qualification only — not physical manufacturing certification.**

**STATUS: PENDING INDEPENDENT VALIDATION**

---

## 1. Executive result

| Gate | Result |
| --- | --- |
| Stage A regression corpus | **29/29 passed** |
| Stage B application fixes | **Not implemented** — awaiting separate approval |
| Stage B recommendation | **CONDITIONAL GO** (cache-identity / stale-key only) |
| AES-005-V document in workspace | **MISSING** — findings treated as owner-accepted claims subject to runtime reproduction herein |
| Native skill activation effectiveness | **Not claimed** |

---

## 2. Baseline and worktree

| Item | Evidence |
| --- | --- |
| HEAD | `3ba8055ffbde598bc06d0fe07f3cf5541fa15793` |
| Diff vs assessed SHA | None at commit level |
| Isolation | New branch/worktree from assessed SHA; OBS `almona-portfolio-forge` untouched |
| Untracked / Stage A adds | `.agents/`, `docs/engineering/` (AES copy), `src/tests/fabricator/fpQs001a/`, `OptimizationPage.failClosed.test.tsx` (+1 test), `.artifacts/fp-qs-001a/` |
| Test runtime | `node_modules` **junction** → `almona-portfolio-forge` (reuse existing install; **not** a new dependency) |

Intervening committed drift: **none**. AES untracked docs copied into this worktree for evidence closure.

---

## 3. Finalized evidence manifest

| Artifact | Path |
| --- | --- |
| Manifest body (hashes of AES + FP-QS files) | `.artifacts/fp-qs-001a/evidence-manifest-body.txt` |
| **Detached** checksum (of body only; not circular) | `f7997b663d74e63a550f0f6e9ce03589e836a5c48a4323d448b6d3c6f6bcd4e2` in `.artifacts/fp-qs-001a/evidence-manifest.CHECKSUM.txt` |
| Vitest raw log | `.artifacts/fp-qs-001a/vitest-stage-a.txt` |

Historical claim sets preserved by reference: AES-005 **C-001–C-015**; AES-005R **R-001–R-010**.

**Models:** Cursor Composer (parent); explore / generalPurpose `fast` subagents for SOT/cache probes. Exact vendor model build IDs beyond that: **UNVERIFIED**.

AES-005 / AES-005R / Muse packet / roadmap: present under `docs/engineering/`. **AES-005-V + supplemental consolidated verdict files: not present in repo or worktree** — recorded as **UNVERIFIED** access; Stage A still executed Muse findings enumerated in the owner brief.

---

## 4. Fixture identities (DESIGN / SIMULATION ONLY)

| Role | Identity | Notes |
| --- | --- | --- |
| Primary pattern | `sliding-2s` | Certified for `kompen_60_eco` via `compatibleSystems` |
| Primary pack | `kompen_60_eco` | **UPVC** Wave-1 (`WAVE1_UPVC`); **not aluminium** |
| Control | Fixed / aluminium Wave-1 pack `caluminium-ps` used only where needed for invalidation contrast | — |
| Manufacturing authority | `manufacturingAuthorityStatus: 'unavailable'` | Preserved; cuttingEvidence `pending_external_fixture` |
| Label | **DESIGN/SIMULATION ONLY** for production cuts/export | Production path fail-closed |

---

## 5. Existing audit / FUA remediation state (re-probe, not new program)

| Finding area | State at HEAD |
| --- | --- |
| Wave-1 authority unavailable by design | **Surviving** (intentional) — `approvedWave1Systems.ts` |
| ROCK60 authority seed / live Measure→QC | **Surviving open** per FP-028 docs; out of Wave-1 |
| Workflow store downstream invalidation | **Partially remediated / working** for design/measuring setters — QS-T01/T06 green |
| FUA catalog divergence / tuning readiness | **Not re-fixed** under Stage A; Studio milestone deferred |
| ROCK60 substitution / tuning-readiness fixes | **Not reimplemented** — no Stage A regression proved them defective |

---

## 6. New / extended test files

| File | Action |
| --- | --- |
| `src/tests/fabricator/fpQs001a/fpQs001a.regression.test.ts` | **Added** — QS-T01, T06, T07 (mocked), T08 (catalogue), T17, T18, Muse probes |
| `src/pages/fabricator/workflow/OptimizationPage.failClosed.test.tsx` | **Extended** — QS-T08 authority-unavailable production block |

### Commands and results

```text
npx vitest run \
  src/tests/fabricator/fpQs001a/fpQs001a.regression.test.ts \
  src/pages/fabricator/workflow/OptimizationPage.failClosed.test.tsx
```

**Raw result:** Test Files **2 passed** · Tests **29 passed** (0 failed). Log: `.artifacts/fp-qs-001a/vitest-stage-a.txt`.

| Test | Status |
| --- | --- |
| QS-T01 revision propagation | **PASS** |
| QS-T06 stale-output prevention | **PASS** |
| QS-T07 save/reopen | **PASS** (in-memory hydrate stand-in — **mocked**, not live Supabase) |
| QS-T08 authority protection | **PASS** (catalogue assert + OptimizationPage block) |
| QS-T17 BOM cache pack geometry | **PASS** — defect **REPRODUCED** |
| QS-T18 3D cache key collision | **PASS** — defect **REPRODUCED** (mirrored private key) |

**Blocked / unverified:** live Supabase persistence integration; physical CNC; AES-005-V file contents; skill activation effectiveness; complete 3D assembly qualification.

---

## 7. Muse Spark findings — reproduced / refuted

| # | Claim | Verdict | Evidence | Severity | Minimum Stage B correction |
| --- | --- | --- | --- | --- | --- |
| 1 | BOM cache omits geometry-affecting **pack profile** info | **REPRODUCED** | `packContentSlice` hashes `{id,role}` only; QS-T17 same key for width 60 vs 70 | P1 | Include profile width/height (and other BOM-affecting profile fields) in `packContentSlice` |
| 2 | 3D cache omits revision / component geometry | **REPRODUCED** (key construction) | `getCacheKey` uses `componentsCount` not content; revision **OUT**; QS-T18 collision. Note: `geometryCache.set` absent at HEAD — write path incomplete | P1–P2 | Add revision + component geometry fingerprint to key; wire set/get consistently |
| 3 | Studio-adjusted profiles not consumed by resolver | **PARTIALLY REFUTED** | `resolveSystemPackProfiles` returns `pack.profiles` when present; CatalogResolver loads custom packs. Residual risk: stale `useEngineeringSystemPacks` owner-id cache / UI not selecting custom pack | P2 residual | Ensure studio save → pack selection → resolver path integration tests |
| 4 | CAD-to-canonical silent invalid dimensions | **REPRODUCED** | Missing unit → 0×0; non-numeric → NaN | P1 | Fail closed on missing/NaN geometry; no silent 0 defaults for manufacturable paths |
| 5 | Profile/system changes fail to invalidate dependents | **PARTIALLY REFUTED** for measuring/design setters | QS-T06: `setMeasurementData` / `setDesignData` clear BOM/quote. Gap: no dedicated profile-only event if pack mutated in place without those setters | P2 residual | Invalidate on pack content fingerprint change |
| 6 | Manual mullion overrides diverge | **REPRODUCED (static)** | 3D honors `widthMm`; BOM estimate rejects manual mullions; ProfileBOMCalculator uses pack mullion | P1 (consistency) | Document + align manufacturing vs preview paths; do not invent BOM from manual dividers |

---

## 8. Proposed minimal Stage B scope (approval required)

1. Extend `packContentSlice` with geometry-affecting profile fields (QS-T17).  
2. Harden `windowGeometry.getCacheKey` (+ revision / component fingerprint); verify cache write path.  
3. `cadToCanonical` fail-closed on missing/NaN dimensions for manufacturable conversions.  
4. Optional: pack-content fingerprint invalidation when studio mutates profiles without going through measuring/design setters.

**Out of Stage B:** server catalog redesign, formula changes, Wave-1 authority flips, OpenCascade, new engines, skill expansion, live CNC.

---

## 9. FP-STUDIO-001 dependency (inspect only)

| Studio | Existing reuse | Next dependency |
| --- | --- | --- |
| Profile Studio | `ProfileStudioLite`, `customSystemStorage`, profile geometry fields | Versioned profile revision + geometry evidence schema; no parallel catalog |
| System Studio | `SystemPack` roles, `resolveSystemPackProfiles`, Wave-1 catalogue contracts | Role/joining/glazing/hardware rules with approval; invalidate outputs on pack revision |

Do **not** implement server persistence under FP-QS-001A.

---

## 10. Exact changed-file inventory (Stage A)

```text
src/tests/fabricator/fpQs001a/fpQs001a.regression.test.ts          (new)
src/pages/fabricator/workflow/OptimizationPage.failClosed.test.tsx (extended)
docs/engineering/FP-QS-001A-regression-qualification.md            (new)
docs/engineering/FP-QS-001A-muse-spark-review-packet.md            (new)
.artifacts/fp-qs-001a/*                                            (evidence)
docs/engineering/* + .agents/*                                     (copied AES evidence; untracked)
```

No manufacturing formula files modified. No Wave-1 authority flags changed.

---

## 11. Remaining manufacturing limitations

- Wave-1 `kompen_60_eco` / `caluminium-ps` manufacturing authority **unavailable**.  
- Fixture is **DESIGN/SIMULATION ONLY** for production optimization/export.  
- QS-T07 is not a live DB integration proof.  
- 3D QS-T18 diagnoses cache **key** identity; does not certify visual assembly correctness.  
- AES-005-V source document unavailable for static cross-check in this workspace.

---

## 12. Stage B GO / CONDITIONAL GO / NO-GO

### **CONDITIONAL GO**

Proceed to Stage B **only** after owner approval, limited to §8 items, with regression suite kept green and no weakening of authority gates.

---

## 13. Muse review packet

See `docs/engineering/FP-QS-001A-muse-spark-review-packet.md`.

**STATUS: PENDING INDEPENDENT VALIDATION**
