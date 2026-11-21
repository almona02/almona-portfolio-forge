# Coverage auto-generation scheduler — local implementation acceptance

**Status:** **LOCAL PASS** · **not** staging/production apply · **not** merge · **not** pg_cron / scheduler activation · **not** production · **not** FR-1  
**Accepted proposal tip:** `c1cb0b62180f7b5cc0ff0c5989d94411907d0098` (stamp `64bcf94b3843254d46fac2074c2f4b3be60a5922`)  
**Frozen implementation SHA:** `211e66f4e8667449af816e80bffad735f2e37544`  
**Continuation selection correction:** [`SERVICE_COVERAGE_SCHEDULER_CONTINUATION_CORRECTION.md`](./SERVICE_COVERAGE_SCHEDULER_CONTINUATION_CORRECTION.md) (on top of this freeze)  
**Migration:** `supabase/migrations/20261121003000_service_coverage_auto_generation_scheduler.sql`  
**Migration sha256 (LF-normalized):** `aeedf9ce1be9fe36f713b766daa640622f1ce63958869260e14e1dde995d0e70`

## Configuration hashes (LF-normalized)

| Artifact | Path | SHA-256 (LF) |
|----------|------|--------------|
| Scheduler migration | `supabase/migrations/20261121003000_service_coverage_auto_generation_scheduler.sql` | `aeedf9ce1be9fe36f713b766daa640622f1ce63958869260e14e1dde995d0e70` |
| Durable wake runner | `scripts/service-workflow/coverage_generation_wake_runner.py` | `b63026c4e8e3cfa8ca2567e48b2d9f6979c79deef0a4f5b032ca5cc43617f550` |
| Staff API client | `src/lib/coverageGenerationSchedulerApi.ts` | `1b2e9debd8f7cd8462ae52cd828a92d8ca2c963fa54bc851c3c491603f63e9f8` |
| Coverage base (reuse) | `supabase/migrations/20261118210000_service_coverage_recurrence.sql` | `226d4245ca806cc1cfa8e501c37881a7409fa8c1b07c43e9122ffe030239220d` |
| F-COV-CAP-1 (reuse) | `supabase/migrations/20261118220000_service_coverage_f_cov_cap_1.sql` | `7f463441037eb83f3e6125870dd0d5849c8db47c59ef6dfe4c8bc06b2ad8e336` |

### Settings defaults (local; cron not activated)

| Setting | Value |
|---------|-------|
| `enabled` | **`false`** (default; stays false until Admin/Support toggle) |
| `batch_limit` × `max_slices_per_wake` | **50 × 20** |
| `schedule_local_time` | **00:30** |
| `schedule_timezone` | **Africa/Cairo** |
| `execution_actor_id` | unset until operator sets a dedicated Support profile via `set_coverage_scheduler_execution_actor` |
| pg_cron / Vercel cron | **not created** by this migration |

## Mechanism

| Piece | Behavior |
|-------|----------|
| Generate path | Reuses `public.generate_machine_coverage_occurrences` (+ F-COV-CAP-1) via `admin_private.coverage_scheduler_generate_slice` |
| Execution identity | Dedicated non-human Support `execution_actor_id`; binds `app.b1_uid` for nested generate authz |
| Durable wake | Python `coverage_generation_wake_runner.py` — autocommit session lock, run-open / per-slice / terminal commits |
| Single-txn UI wake | `invoke_coverage_generation_wake` (SECURITY DEFINER; no COMMIT — for staff recovery when a durable host is unavailable) |
| Lock | Session `pg_try_advisory_lock(872014031, 20261121)` shared by scheduled + manual recovery |
| Outcomes | `disabled_skipped` / `overlap_skipped` / `running` / `complete` / `incomplete` / `failed` (+ `recovered_stale_running`) |
| Staff UI | `ServiceMachineCoveragePanel` enable/disable, refresh runs, resume / full wake |

## Cairo schedule timezone / DST

| Concern | Handling |
|---------|----------|
| Civil `as_of` | `admin_private.cairo_today()` = `(timezone('Africa/Cairo', now()))::date` — calendar date in Cairo, **not** a fixed UTC offset |
| Planned wake | Documented intent **00:30 Africa/Cairo** (`schedule_local_time` + `schedule_timezone`); migration does **not** install cron |
| DST / offset changes | Egypt’s UTC offset historically changes; wall-clock **00:30 Cairo** must be expressed in the IANA zone (or an equivalent cron that re-resolves the zone), **not** a hard-coded UTC hour |
| Catch-up | One wake uses one Cairo `as_of`; missed days backfill only via the existing 90-day ∩ `end_date` window (no multi-`as_of` loop) |
| AG-12 | Disposable battery confirms omitted `p_as_of` resolves to Cairo today independently of fixture `as_of` overrides |

## Evidence layers (keep distinct)

| Layer | Label | How | Result | Qualification |
|-------|-------|-----|--------|---------------|
| Database (Cursor disposable) | **database-only** | `python scripts/service-workflow/run_disposable_coverage_scheduler.py` | **16/16 PASS** → `.artifacts/slice0/service-workflow/disposable_coverage_scheduler_results.json` | Isolated Postgres on port **55461**; real process crash (`os._exit`) for AG-14; cluster **stopped** after run |
| Component (Vitest) | component | `npx vitest run src/components/admin/panels/ServiceMachineCoveragePanel.test.tsx` | **3/3 PASS** | jsdom + mocked scheduler API |
| Staging / cron | **not run** | — | — | Local only; no staging apply; no scheduler activation |

### Explicit qualifications

1. Disposable AG battery is **Cursor supporting** evidence — not a Spark substitute.  
2. **No staging apply**, no remote migration, no pg_cron/Vercel cron activation in this packet.  
3. UI Vitest covers panel load + existing coverage flows with scheduler mocks; staff enable/list/wake authz is covered in disposable **AG-11** / **AG-11b**.  
4. Automatic execution remains **disabled by default** after migration apply.

## Acceptance coverage map (AG-01…AG-16)

| ID | Layer | Notes |
|----|-------|-------|
| AG-01 | Disposable | No prior unattended caller; migration defaults disabled |
| AG-02 | Disposable | Enabled scheduled wake creates occurrences |
| AG-03 | Disposable | Second wake same day: `created=0` for already-generated |
| AG-04 | Disposable | Paused skipped; resume generates |
| AG-05 | Disposable | Ended skipped |
| AG-06 | Disposable | Adopt N+1: seq1 keeps v1; later seq pin v2 |
| AG-07 | Disposable | Batch → `incomplete` + continuation; resume continues |
| AG-08 | Disposable | Behind-cursor failure not forced on cursor-holding resume; full/cursor-free path recovers (B-SCHED-2) |
| AG-09 | Disposable | `disabled_skipped` recorded |
| AG-10 | Disposable | Window catch-up via first_due ≪ as_of |
| AG-11 | Disposable (+ Vitest host) | Tech denied settings; Admin/Support toggle+list |
| AG-12 | Disposable | Cairo `as_of` / `cairo_today` |
| AG-13 | Disposable | Real overlap while lock held → `overlap_skipped`; active run untouched |
| AG-14 | Disposable | **Real** process crash after run-open; successor `recovered_stale_running` |
| AG-15 | Disposable | Lock released; later wake proceeds |
| AG-16 | Disposable | Continuation coverage paused → cursor discarded → cursor-free scan |

## Out of scope (unchanged)

Staging apply · merge · production · pg_cron activation · notifications · billing · squads · stock · FR-1 · reopen of CR-01…16 / DO-1/2/3 closeouts · generate-RPC grant broadening.
