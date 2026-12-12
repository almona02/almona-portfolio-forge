# Coverage auto-generation scheduler — staging apply record

| Field | Value |
|-------|-------|
| **Status** | Applied on staging · **READY** for bounded verification · **not** standing cron · **not** production · **not** merge |
| **Frozen implementation SHA** | `211e66f4e8667449af816e80bffad735f2e37544` |
| **Continuation correction SHA** | `0486e6ea966b3a149f6be1a71c09a151b0085df4` |
| **Local PASS** | [`SERVICE_COVERAGE_AUTO_GENERATION_LOCAL_PASS.md`](./SERVICE_COVERAGE_AUTO_GENERATION_LOCAL_PASS.md) |
| **Target DB** | `apnmoevmvihfzcnttctx` (`almona02-staging`, eu-west-3). Production `shfsebdncjnncqqnewfj` was **not** used. |
| **Enabled after apply** | **`false`** (unchanged default) |
| **Standing cron** | **None** installed / activated |

## Reviewed source hashes (LF)

| Order | Source | LF sha256 |
|-------|--------|-----------|
| 1 | `supabase/migrations/20261121003000_service_coverage_auto_generation_scheduler.sql` | `aeedf9ce1be9fe36f713b766daa640622f1ce63958869260e14e1dde995d0e70` |
| 2 | `supabase/migrations/20261121003100_service_coverage_scheduler_continuation_selection.sql` | `37b92a58fc866aca07cb404f78521228d9f19bf487732f51ca0d82acc561faf6` |

Stripped MCP copies (outer `BEGIN`/`COMMIT`/`SET LOCAL` removed): `applied-sql/scheduler-staging/`  
Durable runner (verification): `scripts/service-workflow/coverage_generation_wake_runner.py` · LF `fcf659ad7d1ab61108756f8adb3f61563d3d66c38024cbe8b7624d2c3a237a41`

## Live stamps (applied order)

| `schema_migrations.version` | Name |
|-----------------------------|------|
| `20261121153448` | `service_coverage_scheduler_tables_settings_rpcs` |
| `20261121153542` | `service_coverage_scheduler_settings_list_continuation` |
| `20261121153553` | `service_coverage_scheduler_generate_slice` |
| `20261121153631` | `service_coverage_scheduler_procedure` |
| `20261121153655` | `service_coverage_scheduler_invoke_grants` |
| `20261121153703` | `service_coverage_scheduler_continuation_selection` |

## Settings + dedicated execution actor

| Field | Value |
|-------|-------|
| `enabled` | **`false`** |
| `batch_limit` × `max_slices_per_wake` | **50 × 20** |
| `schedule_timezone` / `schedule_local_time` | **Africa/Cairo** / **00:30:00** (intent only; no cron) |
| `execution_actor_id` | `b5000000-a611-4000-8000-00000000a611` |
| Actor role | **`support`** (dedicated non-human Support profile for wake attribution) |

## Grants (PostgREST)

| Object | anon EXECUTE | authenticated EXECUTE |
|--------|--------------|------------------------|
| `get_coverage_scheduler_settings()` | **false** | **true** |
| `set_coverage_scheduler_enabled(boolean,uuid)` | **false** | **true** (Admin/Support role-checked) |
| `list_coverage_generation_runs(integer)` | **false** | **true** |
| `invoke_coverage_generation_wake(...)` | **false** | **true** (Admin/Support role-checked) |
| Ledger / settings tables | client SELECT for Admin/Support via RLS; no client writes | |

## Definition fingerprints (`pg_get_functiondef` sha256)

| Object | sha256 |
|--------|--------|
| `admin_private.coverage_scheduler_last_continuation` | `1e667dc20dc356418a22c34b7eaf0154a759181c415691f19bfee33ee7866641` |
| `public.invoke_coverage_generation_wake` | `bac135bd290796b7ad2c7c095c47ffc67bb2dfc4a2d649da1e606434be589fbb` |
| `admin_private.coverage_scheduler_generate_slice` | `b61f0c1b74ec3a07b564052fff276e322c4f4f48fa785fdd0f5610b5d6a29657` |

## Isolation gate (hard stop)

At apply time: **`active` coverages on staging = 0**.

Before any enable / operator wake during verification:

1. Confirm `count(*) FROM service_machine_coverages WHERE status='active'` equals **only** the approved AG-SCHED synthetic set (or **0** before seed).  
2. If any **unrelated** active coverage exists → **STOP**. Do not enable. Do not wake. Pause or remove unrelated actives first.  
3. The durable runner / `invoke_*` processes **all** active coverages — there is no per-coverage safe mode on the wake path.

## Frontend preview (staff ledger / controls)

| Field | Value |
|-------|-------|
| Deployment id | `dpl_7DFW27Stx48Sa8u4x8osPayge5bj` |
| Source revision | `bf5fe0ad13c309c4c30a2edc4ab9b024861df7ff` (contains UI + READY docs; runtime `211e66f4` + correction `0486e6ea`) |
| Preview URL | `https://almona-portfolio-forge-j70ejmpu9.vercel.app` |
| Protection | SSO on; shareable `_vercel_share` TTL → **2026-11-28T15:42:08Z** (secret only in out-of-git handoff) |
| Staff surface | `/admin` service-coverage panel — enable/disable, refresh runs, resume/full wake |
| Env binding | Branch preview `VITE_SUPABASE_*` → staging `apnmoevmvihfzcnttctx` |

Secure handoff: `C:\projects\_almona_handoff\scheduler-staging-verification\`

## Explicit non-goals

No production apply. No merge. No standing pg_cron / Vercel cron. No FR-1. No machines grant broadening.
