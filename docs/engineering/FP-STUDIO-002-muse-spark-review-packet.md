# FP-STUDIO-002 — Muse Spark Review Packet

| Field | Value |
| --- | --- |
| Packet | FP-STUDIO-002-MUSE |
| Prepared by | Cursor implementation agent — **not** the validator |
| Date (UTC) | 2026-12-14T23:56:00Z |
| Report | `docs/engineering/FP-STUDIO-002-assembly-engineering.md` |
| Checkpoint | `99c510adcadf138474182ac22f78af12c21225b7` |
| Branch / prior HEAD base | `engineering/fp-qs-001a` / validated from `3ba8055f…` + checkpoint |

**Do not grant manufacturing certification.**

---

## A. Scope

| Item | Done |
| --- | --- |
| 001R addendum + previewAuthority UI | Yes |
| Sliding track Z clearance (geometric) | Yes |
| assemblyClearance → 3D | **No** (correctly refused) |
| BOM binding-aware pack resolve | Yes |
| DB migration / history bind | **No** — FP-STUDIO-003 proposal only |
| Browser Studio drive | **UNVERIFIED** |

---

## B. Reproduce

```bash
cd /c/projects/almona-fp-qs-001a
git rev-parse HEAD
git log -1 --oneline 99c510ad

npx vitest run \
  src/tests/fabricator/fpStudio002/fpStudio002.assembly.test.ts \
  src/tests/fabricator/fpStudio001/fpStudio001.integration.test.ts
# SS-T03: track Z changes for synthetic 4 mm clearance

rg "assemblyClearance" src/lib/3d/windowGeometry.ts
# must not wire cut-length clearance into track layout

rg "slidingTrackClearance|trackClearanceM" src/lib/3d/windowGeometry.ts
```

---

## C. Claims

| ID | Claim |
| --- | --- |
| SS-001 | Checkpoint `99c510ad` exists locally |
| SS-002 | Synthetic 4 mm track clearance changes measured track Z vs default |
| SS-003 | Expected Z from independent formula matches measured centers |
| SS-004 | Catalog-bound BOM/3D ignore newer overlay track clearance |
| SS-005 | Unresolved → `previewAuthority: unresolved_fallback` + UI banner path |
| SS-006 | EnhancedCalibrationManager.assemblyClearance remains cut-length only |
| SS-007 | Wave-1 authority unavailable |
| SS-008 | Browser path UNVERIFIED |
| SS-009 | History table exists in migration source; deploy/linkage UNVERIFIED / deferred |
| SS-010 | 103 combined regressions green |

Required Muse output: PASS | CONDITIONAL PASS | FAIL | BLOCKED.
