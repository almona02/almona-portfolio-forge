# FP-029 production vs staging schema diff (read-only)

Recorded 2026-12-13 against live projects (no DDL issued).

| Role | Project | Ref |
|------|---------|-----|
| Production | almona02 | `shfsebdncjnncqqnewfj` |
| Staging | almona02-staging | `apnmoevmvihfzcnttctx` |

Source of truth for the frontend: `supabase/migrations/20261212140000` → `20261212170100`.

## Tables / columns missing on production

Present on staging, **absent** on production:

- `fabricator_catalogue_source_documents` (entire table)
- `fabricator_system_compatibility` (entire table)
- `fabricator_price_revisions` (entire table)
- `execution_transition_receipts` (entire table)
- `fabricator_work_calendars` (entire table)
- `fabricator_machine_downtime` (entire table)
- `fabricator_job_dependencies` (entire table)
- `fabricator_material_readiness` (entire table)
- `fabricator_schedule_runs` (entire table)
- `fabricator_material_reservations` (entire table)
- `fabricator_pose_quotes` extra columns: `catalogue_version`, `rule_version`, `source_bom_hash`, `source_optimization_hash`, `price_revision`, `price_as_of`
- `inventory_consumption` extra columns: `profile_id`, `scan_code`
- `fabricator_position_releases` extra columns: `bom_hash`, `piece_ledger_hash`, `catalogue_version`, `rule_version`, `settings_provenance`, `price_revision`, `price_as_of`, `price_snapshot_hash`, `controller_version`, `postprocessor_version`, `validation_evidence`, `approved_by`, `superseded_at`, `supersede_reason`

Production-only on `fabricator_position_releases` (legacy invalidation, not the FP-029 supersede contract): `invalidated_at`, `invalidated_by`, `invalidation_reason`.

## Function signatures

| Function | Production | Staging (required) |
|----------|------------|--------------------|
| `release_fabricator_position` | 7-arg `TABLE(release_id, released_at, reused)` | 20-arg returns `uuid` |
| `supersede_fabricator_position_release` | **missing** | `(uuid, text, bigint, text) → integer` |
| `transition_execution_stage` | **missing** | `(uuid, text, jsonb, text) → jsonb` |
| `reserve_fabricator_material` | **missing** | `(text, numeric, text, text) → uuid` |

Frontend callers that require the staging contract:

- `src/lib/fabricator/positionRelease.ts` `rpc('release_fabricator_position', {…20 args})`, `rpc('supersede_fabricator_position_release', …)`, `select()` includes `superseded_at`
- `src/services/executionService.ts` `rpc('transition_execution_stage', …)`
- `src/lib/fabricator/scheduling/schedulingPersistence.ts` `rpc('reserve_fabricator_material', …)`

## Applied migration versions

Production history ends at `20261211221333` (`p1_derive_required_cuts_physical_contract`). None of the 20261212 FP-029 versions are present.

Staging has the FP-029 objects under different version timestamps (dashboard apply names) plus later rework (`20261212142244`, `20261212165804`, `20261212165916`).

## Production apply status

**Not applied.** DDL is idempotent (`IF NOT EXISTS` / `ADD COLUMN IF NOT EXISTS` / `CREATE OR REPLACE FUNCTION`). Destructive statements are limited to stale unique **indexes/constraints** and function replacements — no `DROP TABLE`, no user-data `DELETE`.

Apply is blocked until an operator-confirmed backup (dashboard PITR or `pg_dump`) of `almona02` exists. Manual command after backup (credentials stay in the local CLI, not CI):

```
supabase link --project-ref shfsebdncjnncqqnewfj
supabase db push
```

Apply order if pushing files individually: `40000 → 40100 → 50000 → 50100 → 50200 → 50300 → 60000 → 70000 → 70100`.
