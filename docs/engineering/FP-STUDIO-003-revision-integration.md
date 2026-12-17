# FP-STUDIO-003 — Durable Engineering Revision Integration

| Field | Value |
| --- | --- |
| Document ID | FP-STUDIO-003 |
| Date (UTC) | 2026-12-15T09:45:00Z |
| Worktree | `C:\projects\almona-fp-qs-001a` |
| Branch | `engineering/fp-qs-001a` |
| HEAD (dirty) | `99c510ad` + uncommitted Studio 002/002R/CLOSE/003 |
| Local checkpoint | `99c510ad` — FP-QS + Studio 001/001R only (002+ not assumed included) |
| Prior CLOSE checksum | `00b1956fce669946832d2320d1e2fc115e42355ccf03282197e94af50e014cdb` (preserved) |
| Detached checksum | `.artifacts/fp-studio-003/evidence-manifest.CHECKSUM.txt` |
| Model identifiers | **UNVERIFIED** |
| Browser / operator release | **OPERATOR RELEASE BLOCKED — BROWSER INTERACTION UNVERIFIED** |
| Durable server persistence | **NOT CLAIMED** (local history + mocks verified; deployed DDL **UNVERIFIED**) |
| Status | **PENDING INDEPENDENT VALIDATION** |

**Software qualification only — not physical manufacturing certification.**  
**Wave-1 manufacturing authority: unavailable.**

---

## 1. Checkpoint / dirty-tree

| Item | Observation |
| --- | --- |
| Branch | `engineering/fp-qs-001a` |
| Checkpoint `99c510ad` | Local only; contains FP-QS + Studio 001/001R |
| Dirty tree | Studio 002/002R/CLOSE + 003 sources/tests/docs uncommitted |
| AES sibling | `../almona-aes-002` preserved |
| Auto push/merge/deploy | **None** |
| Checkpoint of 002/002R/CLOSE | **Awaiting explicit owner authorization** (not created in this slice) |

Prior evidence manifests under `.artifacts/fp-studio-002*`, `.artifacts/fp-studio-002r*` retained.

---

## 2. Prior wording correction (002R-CLOSE delta)

Unresolved engineering banners now state:

> Engineering configuration unresolved. Do not use this estimate or quotation as verified engineering or manufacturing output.

They no longer claim quotation generation is blocked. Non-authoritative estimates remain permitted by existing QuoteBuilder workflows. Qualification / authority enforcement unchanged (`studioEngineeringUnresolved` → confidence 0, `isQualifiedBOM` false).

---

## 3. Existing infrastructure reused

| Asset | Role |
| --- | --- |
| `fabricator_system_pack_history` migration | `supabase/migrations/20261106000000_admin_catalog_versioning.sql` — append-only, UNIQUE `(pack_id, version)`, RLS tenant/global |
| `systemPackSupabase.ts` | Versioned save, `listPackVersionsFromSupabase`, rollback-as-new-version |
| `CatalogResolver` / `findSystemPack` | Live overlay resolution |
| `StudioEngineeringBinding` | Extended with `ownerUserId`; `packVersion` pins history |
| `resolvePackForBinding` | Historical snapshot resolve for custom+version |
| `customSystemStorage` | Live workshop pack; version stamp preserved |
| `useEngineeringSystemPacks` | Unchanged merge semantics |
| Position `positionMeta.studioEngineeringBinding` | JSON-safe hydration |

**Source migration exists. Deployed database capability: UNVERIFIED** (no production DB interaction).

---

## 4. Revision binding contract

Minimum reference on a saved design (`StudioEngineeringBinding`):

| Field | Meaning |
| --- | --- |
| `packId` | System-pack identity |
| `packSource` | `catalog` \| `custom` |
| `packVersion` | Historical revision (maps to history `version`) |
| `ownerUserId` | Tenant / workshop ownership (cross-tenant rejected) |
| `profileGeometryFingerprint` | Verifies reconstructed snapshot (not a substitute for storage) |
| `slidingTrackClearanceMm` | Assembly relationship pin |
| `synthetic` | Design/simulation classification |
| `manufacturingAuthorityStatus` | Always `unavailable` — client flags ignored |

Lifecycle:

```
Studio draft
  → commitWorkshopEngineeringRevision (immutable local history + live stamp)
  → [optional] saveSystemPackToSupabase when userId + DDL present
  → bindUnitToStudioEngineering (packVersion + ownerUserId + fingerprint)
  → resolvePackForBinding / resolveEngineeringPackForGeometry / BOM
```

Creating a newer revision does not mutate older history rows. Missing history → explicit unresolved. Fingerprint mismatch on pinned revision → fail closed (no silent substitute).

---

## 5. Implementation (smallest slice)

| Path | Change |
| --- | --- |
| `src/lib/fabricator/studio/workshopPackHistory.ts` | **New** — local append-only history mirror + commit helper |
| `src/lib/fabricator/studio/studioEngineeringBinding.ts` | History-aware `resolvePackForBinding`; authority non-elevation |
| `src/lib/fabricator/customSystemStorage.ts` | Preserve stamped `version` (was hardcoding `2`) |
| `SystemPackTuningStudio.tsx` | Track clearance save commits a revision |
| BOM banners | Quotation wording correction |

Local history mirrors the server contract for isolated tests. It is **not** a parallel catalog or new authority.

---

## 6. Persistence & security boundaries

| Topic | Finding |
| --- | --- |
| Immutability (migration) | No UPDATE/DELETE RLS on history — append-only by design |
| Revision uniqueness | UNIQUE `(pack_id, version)`; local duplicate append throws |
| Concurrent saves | Local: throw on duplicate; Server: unique constraint (deployed behavior UNVERIFIED) |
| Tenant isolation | RLS owner policies; local loader rejects cross-tenant |
| Snapshot sufficiency | `spec JSONB` holds full SystemPack including `studioAssemblyGeometry` |
| Deletion | Live pack delete does not define history CASCADE in app layer — document risk if pack_id orphaned |
| Deployed DDL | **UNVERIFIED** — do not claim durable server persistence |

### If deployed schema insufficient (proposal only — not applied)

No new migration proposed as source schema appears sufficient. Required for durable server evidence:

1. Confirm `20261106000000` applied in target env.
2. Confirm RLS with authenticated test tenant.
3. Run HS suite against isolated non-production DB.
4. Separate authorization for any policy/DDL correction.

**No production database changes or migration deployment in this slice.**

---

## 7. Qualification fixtures

- Primary: `sliding-2s` + `kompen_60_eco` UPVC, DESIGN/SIMULATION ONLY
- Two synthetic revisions (distinct clearance + frame width)
- Fixed-window / aluminium control family unchanged
- Wave-1 manufacturing authority unavailable

---

## 8. Acceptance tests (HS-T01–T12)

| ID | Result | Evidence class |
| --- | --- | --- |
| HS-T01 | PASS | Local history |
| HS-T02 | PASS | Local history |
| HS-T03 | PASS | Binding |
| HS-T04 | PASS | 3D + history |
| HS-T05 | PASS | BOM resolve |
| HS-T06 | PASS | Unresolved |
| HS-T07 | PASS | Fingerprint fail-closed |
| HS-T08 | PASS | Cross-tenant reject |
| HS-T09 | PASS | Duplicate revision throw |
| HS-T10 | PASS | JSON hydration |
| HS-T11 | PASS | Authority unavailable |
| HS-T12 | PASS | Prior suites green (71 tests in combined run) |

Suite: `src/tests/fabricator/fpStudio003/fpStudio003.revision.test.ts`.

---

## 9. Operator readiness

Authenticated browser qualification remains blocked (no `.env` / E2E credentials).  
Persistence engineering proceeded without bypassing auth.  
**Operator release remains blocked.**

---

## 10. Verification gates

| Gate | Result |
| --- | --- |
| Vitest HS + Studio 001/002/002R + FP-QS | See `.artifacts/fp-studio-003/` |
| Type-check baseline-delta | PASS |
| ESLint (changed) | 0 errors |
| Constitutional | PASS (98/100; pre-existing Tier-3 warning) |

---

## 11. Rollback

1. Discard 003 files (`workshopPackHistory.ts`, `fpStudio003/` tests, docs) and revert binding/storage/Studio/BOM wording edits.
2. Preserve `.artifacts/fp-studio-002r-close/` and earlier manifests.
3. No remote rollback (nothing pushed).

---

## 12. Stop condition

Smallest meaningful historical integration slice complete.  
**Do not begin FP-3D-001.**  
Checkpoint of accepted 002/002R/CLOSE still requires **explicit owner authorization**.

STATUS: **PENDING INDEPENDENT VALIDATION.**
