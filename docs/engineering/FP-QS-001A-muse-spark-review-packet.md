# FP-QS-001A — Muse Spark Review Packet

| Field | Value |
| --- | --- |
| Packet | FP-QS-001A-MUSE |
| Prepared by | Cursor Stage A agent — **not** the validator |
| Date (UTC) | 2026-12-14T22:28:16Z |
| Report | `docs/engineering/FP-QS-001A-regression-qualification.md` |
| Baseline SHA | `3ba8055ffbde598bc06d0fe07f3cf5541fa15793` |
| Worktree | `C:\projects\almona-fp-qs-001a` · `engineering/fp-qs-001a` |
| Detached manifest checksum | `f7997b663d74e63a550f0f6e9ce03589e836a5c48a4323d448b6d3c6f6bcd4e2` |

**Validator:** Challenge Cursor. Prefer independent reproduction. Do not grant production or manufacturing certification.

---

## A. Scope of Stage A

Regression-test additions + non-destructive validation only. **No** Stage B application fixes. **No** formula / Wave-1 authority / DB / deploy / skill expansion.

AES-005-V file: **MISSING** in workspace — treat owner brief findings as claims under test.

---

## B. Reproduce commands

```bash
cd /c/projects/almona-fp-qs-001a
# Requires node_modules (junction to portfolio-forge used in Stage A)
npx vitest run \
  src/tests/fabricator/fpQs001a/fpQs001a.regression.test.ts \
  src/pages/fabricator/workflow/OptimizationPage.failClosed.test.tsx
# Expect: 29 passed
```

---

## C. Claims for review

| ID | Cursor claim | Suggested attack |
| --- | --- | --- |
| Q-001 | HEAD equals assessed SHA | `git rev-parse HEAD` |
| Q-002 | 29/29 Stage A tests pass | Re-run vitest |
| Q-003 | QS-T17 reproduces pack profile geometry omission in BOM cache | Read `packContentSlice` + test |
| Q-004 | QS-T18 reproduces 3D key collision on component dims | Read `windowGeometry.getCacheKey` |
| Q-005 | QS-T01/T06 invalidate BOM/opt/quote on design/system change | workflowStore tests |
| Q-006 | QS-T08 blocks production when authority unavailable | failClosed new test |
| Q-007 | QS-T07 is mocked hydrate only | Report language |
| Q-008 | Stage B CONDITIONAL GO limited to cache/fail-closed | Reject scope creep |
| Q-009 | kompen_60_eco is UPVC not aluminium | `WAVE1_UPVC.materialFamily` |
| Q-010 | No Stage B code landed | `git diff` / status |

---

## D. Unresolved blockers

1. AES-005-V / consolidated verdict artifacts absent from workspace  
2. Live persistence integration for QS-T07  
3. Stage B not authorized  
4. Wave-1 manufacturing authority unavailable (expected)  
5. Complete 3D assembly qualification out of scope  

---

## E. Required Muse output

Per claim: VERIFIED / PARTIALLY VERIFIED / UNVERIFIED / CONTRADICTED / BLOCKED.  
Overall: PASS | CONDITIONAL PASS | FAIL | BLOCKED.  
Final acceptance: ALMONA owner only.
