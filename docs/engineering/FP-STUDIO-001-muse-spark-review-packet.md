# FP-STUDIO-001 — Muse Spark Review Packet

| Field | Value |
| --- | --- |
| Packet | FP-STUDIO-001-MUSE |
| Prepared by | Cursor implementation agent — **not** the validator |
| Date (UTC) | 2026-12-14T23:20:00Z |
| Report | `docs/engineering/FP-STUDIO-001-implementation-report.md` |
| Worktree / branch / HEAD | `C:\projects\almona-fp-qs-001a` · `engineering/fp-qs-001a` · `3ba8055ffbde598bc06d0fe07f3cf5541fa15793` |
| Prior CLOSE checksum | `bbf03ffa0909bf7814f08a8d1d6ece8174d56a76d7c30de7f5cfc9cb09d20316` |

**Validator:** Prefer independent reproduction. Do not grant manufacturing certification.

---

## A. Scope executed

| Item | Done |
| --- | --- |
| CatalogResolver custom-overlay preference | Yes |
| Studio engineering binding + synthetic knobs | Yes |
| workflowStore Studio invalidation bridge | Yes |
| ST-T01–T11 tests | Yes |
| DB migrations / new CAD kernel / formula changes / 3D cache activation | **No** |
| Durable historical catalog ledger | **BLOCKED** (documented) |

---

## B. Reproduce

```bash
cd /c/projects/almona-fp-qs-001a
git rev-parse --abbrev-ref HEAD   # engineering/fp-qs-001a
git rev-parse HEAD                # 3ba8055ffbde598bc06d0fe07f3cf5541fa15793
sha256sum -c .artifacts/fp-qs-001b-close/evidence-manifest.CHECKSUM.txt

npx vitest run \
  src/tests/fabricator/fpStudio001/fpStudio001.integration.test.ts \
  src/lib/fabricator/catalog/CatalogResolver.test.ts \
  src/tests/fabricator/fpQs001a/fpQs001a.regression.test.ts \
  src/pages/fabricator/workflow/OptimizationPage.failClosed.test.tsx \
  src/lib/fabricator/bom/bomCacheIdentity.test.ts \
  src/lib/supabase/fabricatorClientV2.mapping.test.ts \
  src/store/workflowStore.identity.test.ts \
  src/store/workflowStore.failClosed.test.ts
# expect 74 passed

# Attack: custom overlay preference
rg -n "fromCustom|findCatalogSystemPack" src/lib/fabricator/catalog/CatalogResolver.ts

# Attack: no geometryCache.set
rg "geometryCache\\.set" src/lib/3d || echo NO_SET

# Attack: Wave-1 authority still unavailable
rg "manufacturingAuthorityStatus" src/lib/fabricator/catalogue/approvedWave1Systems.ts
```

---

## C. Claims to attack

| ID | Claim |
| --- | --- |
| S-001 | Custom workshop overlay with same `meta.id` wins in `findSystemPack` |
| S-002 | `findCatalogSystemPack` / catalog binding retains 60 mm frame when draft is 62 mm synthetic |
| S-003 | Synthetic assembly clearance binds on `positionMeta.studioEngineeringBinding` |
| S-004 | BOM cache identity changes when same-id frame geometry changes |
| S-005 | Studio events clear workflow BOM/quote and bump `editGeneration` |
| S-006 | Binding manufacturingAuthorityStatus remains `unavailable` |
| S-007 | Durable server historical revision storage gate is BLOCKED |
| S-008 | FP-QS regressions still pass (ST-T11) |
| S-009 | 3D uses simplified geometry — not exact DXF cross-section |
| S-010 | No manufacturing formula or authority flag changes |

---

## D. Required Muse output

PASS | CONDITIONAL PASS | FAIL | BLOCKED per gate.  
Owner acceptance required. Software qualification only.
