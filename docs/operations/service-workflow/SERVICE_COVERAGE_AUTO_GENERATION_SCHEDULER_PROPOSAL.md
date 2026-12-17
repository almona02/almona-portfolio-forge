# Proposal — automatic coverage occurrence generation (planning only)

**Status:** Amended proposal (B-SCHED-1 · B-SCHED-2) **accepted** · local + **operator-triggered staging PASS** @ `0486e6ea` ([`SCHEDULER_OPERATOR_TRIGGERED_STAGING_CLOSEOUT.md`](./SCHEDULER_OPERATOR_TRIGGERED_STAGING_CLOSEOUT.md)) · **clock-triggered still open** ([`SERVICE_COVERAGE_CLOCK_TRIGGERED_WAKE_PROPOSAL.md`](./SERVICE_COVERAGE_CLOCK_TRIGGERED_WAKE_PROPOSAL.md)) · **not** merge · **not** standing cron / production enable · **not** FR-1  

**Frozen implementation SHA:** `211e66f4e8667449af816e80bffad735f2e37544`  
**Continuation selection correction:** see [`SERVICE_COVERAGE_SCHEDULER_CONTINUATION_CORRECTION.md`](./SERVICE_COVERAGE_SCHEDULER_CONTINUATION_CORRECTION.md)  
**Amended tip:** `c1cb0b62180f7b5cc0ff0c5989d94411907d0098`  
**Proposal stamp:** `64bcf94b3843254d46fac2074c2f4b3be60a5922`  
**Base tip:** `b33e6ca4185240a3482284e3208227337f88c4b8` (stamp of `45bc0ff5`)  
**DO-3 closeout tip:** `89d99f06edc5dff5bd85f41adfcc8fa496b4fccb`  
**Depends on (reuse, do not reopen):**  
Coverage/recurrence operational closeout COMPLETE @ `b65c4cd4` ([`COVERAGE_STAGING_CLOSEOUT.md`](./COVERAGE_STAGING_CLOSEOUT.md)) · binding choices ([`COVERAGE_RECURRENCE_BINDING_CHOICES.md`](./COVERAGE_RECURRENCE_BINDING_CHOICES.md)) · accepted generator `public.generate_machine_coverage_occurrences` (+ F-COV-CAP-1 continuation) · DO-1 overdue chip boundary (ungenenerated candidates excluded) · DO-1/DO-2/DO-3 staging closeouts  
**Does not begin:** external notifications · billing · squads · stock · production rollout · changing recurrence arithmetic · changing pause/end/adopt semantics · broadening customer/technician generate grants

**Rule:** Wrap the **accepted** generation path. Do not invent a second generator, calendar, or duplicate key.

**Amendments in this tip:**

| ID | Change |
|----|--------|
| **B-SCHED-1** | Truthful run lifecycle — non-blocking session advisory lock shared by scheduled + manual recovery; `overlap_skipped` losers never reap/modify the active run; abandon-reap only after lock; disabled always records `disabled_skipped`; commit boundaries so the ledger survives worker failure; acceptance covers overlap / crash / lock release / successor recovery |
| **B-SCHED-2** | Retry timing — failures behind the continuation cursor retry on the next **cursor-free** scan or manual **full** Generate; delay is relative to cursor-chain drain; **no** promise of retry on every wake |

---

## 0. Scheduler inventory (confirmed before this proposal)

| Check | Result |
|-------|--------|
| Who calls `generate_machine_coverage_occurrences` today? | **Operator-triggered only** — Admin/Support via `ServiceMachineCoveragePanel` (“Generate occurrences”) / `generateMachineCoverageOccurrences` → PostgREST RPC |
| Unattended scheduler in-repo? | **None** for coverage generation |
| `vercel.json` crons | **Absent** |
| Supabase `pg_cron` / Edge schedule targeting this RPC | **Not present** in applied coverage/daily-ops migrations |
| Celery `beat_schedule` | Unrelated `daily-industry-scan` only — **does not** invoke coverage generation |
| DO-1 / coverage closeout stance | Generation remains manual; unattended scheduler deferred to a **separate** proposal — this document |

**Conclusion:** No existing scheduler invokes the accepted coverage-generation path. Propose the smallest scheduled runner below.

---

## 1. Goal (bounded)

Once per Cairo day (and on explicit Admin/Support recovery), automatically generate preventive occurrences for **active** coverages by calling the **existing** RPC, so overdue/upcoming work appears without requiring an operator to press Generate — while preserving:

- Cairo `as_of` / 90-day ∩ `end_date` window  
- Skip of `paused` / `ended` coverages (RPC already filters `status = 'active'`)  
- Explicit adopt: future generations use coverage’s current `routine_version_id` only after Admin/Support adopt  
- Idempotent `(coverage_id, sequence)` uniqueness + per-sequence advisory lock inside generate  
- F-COV-CAP-1 batch/continuation (no silent truncation)  
- Admin/Support authorization model (no customer/technician generate)  
- **Truthful** run ledger under concurrent wakes and worker failure (B-SCHED-1)

---

## 2. Non-goals

- Email / push / SMS / WhatsApp notifications  
- Billing, contracts, squads, stock, telemetry  
- Production rollout authorization  
- Replacing or forking `admin_private.generate_one_coverage_occurrence`  
- Auto-adopting routine versions  
- Counting ungenerated candidates in DO-1 overdue (boundary unchanged)  
- Fixing unrelated UI backlog (workspace_snapshots 404, dns-prefetch)  
- Promising per-wake retry of every failed sequence while a continuation cursor is still draining (B-SCHED-2)

---

## 3. Recommended shape (smallest runner)

### 3.1 Invocation chain (B-SCHED-1)

```
wake (scheduled | manual_resume | manual_full)
  → if disabled:
        INSERT run status=disabled_skipped; return
        (always record; never silent no-op)
  → try pg_try_advisory_lock(session, <fixed coverage-scheduler key>)
        shared by scheduled wakes AND manual runner recovery
  → if lock not acquired:
        INSERT run status=overlap_skipped; return
        (losing caller MUST NOT reap, mutate, or continue the active run)
  → [lock held]
        COMMIT any bookkeeping so far if needed; then:
        1) mark abandoned status=running rows → failed
           with explicit recovery reason (e.g. recovered_stale_running)
           — only the lock holder may do this
        2) INSERT new run status=running (as_of = Cairo today)
        3) COMMIT run-open (ledger survives later worker death)
  → loop (bounded slices; lock still held):
        BEGIN slice work
        call public.generate_machine_coverage_occurrences(… continuation …)
        UPDATE run aggregates + continuation (COMMIT per slice or equivalent)
        stop when status=complete OR slice budget exhausted
              OR disable observed between slices
  → mark run complete | incomplete | failed; COMMIT
  → pg_advisory_unlock (or session end releases)
```

Manual Admin/Support **Generate** (direct RPC, no runner ledger) remains available and unchanged. **Manual runner recovery** (`manual_resume` / `manual_full`) enters the **same** lock + ledger path as the scheduler — it is not a side door around overlap.

### 3.2 Transaction boundaries (ledger survives worker failure)

| Boundary | What must be durable |
|----------|----------------------|
| Disable / overlap short-circuit | `disabled_skipped` / `overlap_skipped` row **committed** before return |
| After lock, before first generate slice | Abandoned `running` → `failed` (reason set) **and** new `running` row **committed** |
| After each slice | Aggregates + continuation cursor **committed** so a crash leaves an accurate incomplete/running picture for the **next lock holder** |
| Terminal status | `complete` / `incomplete` / `failed` **committed** before unlock |

A crash mid-slice may leave the latest uncommitted slice undurable; the prior committed continuation remains the resume point. The next successful lock holder reaps a stale `running` (if any) as `failed` with `recovered_stale_running`, then opens a **new** run that resumes from the last **committed** continuation (or cursor-free if none).

### 3.3 What is new vs reused

| Piece | Reuse / new |
|-------|-------------|
| Window, pause/end skip, due arithmetic, ticket+job+pin, duplicate protection | **Reuse** existing RPC + `generate_one_coverage_occurrence` |
| Authz for generate | **Reuse** admin/support actor resolution (`workflow_resolve_actor` + role check) |
| Continuation / batch | **Reuse** F-COV-CAP-1 fields |
| Session advisory lock + run ledger + disable flag + Admin/Support visibility | **New** (minimal) |
| Cron / wake host | **New** (platform choice — §4.7) |

---

## 4. Accepted defaults (locked for this amendment)

| Topic | Accepted default |
|-------|------------------|
| Schedule | **Once daily** at **00:30 Africa/Cairo** |
| Execution identity | Dedicated **non-human Support** actor (`p_actor_id`); audits attribute there; **no** generate-RPC grant broadening |
| Batch | **50** candidates/slice × **20** slices/wake; unattended wakes **must** pass non-null `p_batch_limit` |
| Disable toggle | **Support** (and Admin) may toggle `enabled` — Support toggle authority retained |
| Missed calendar days | Catch-up via existing Cairo window only (no multi-`as_of` loop) |
| Platform | Prefer Supabase-side `pg_cron` (Vercel Cron acceptable equivalent; Celery rejected for v1) |

**Material remaining:** hosting A vs B only if ops has a hard platform preference; behavior contract identical.

### 4.1 Continuation, pause, and cursor-free scans

| Case | Behavior |
|------|----------|
| Slice budget → `incomplete` | Persist F-COV-CAP-1 continuation; next **lock-winning** wake with `manual_resume` / scheduled continue uses that cursor |
| Continuation coverage later `paused` / `ended` / missing | **Discard cursor** and start a **cursor-free** active-coverage scan for the same `as_of` — do not stall the chain waiting on that coverage (paused coverages remain skipped by the RPC’s `status = 'active'` filter) |
| Disable mid-run | Finish or stop after current committed slice; run may end `incomplete`; on re-enable, resume from last committed continuation (or cursor-free if discarded per above) |

### 4.2 Retry timing (B-SCHED-2)

The generator advances a **continuation cursor** through active coverages. A per-sequence failure is recorded on the run and left ungenerated (RPC rolls back that occurrence), but the cursor **continues forward** within the wake.

| Retry path | When it happens |
|------------|-----------------|
| Behind the cursor (already passed in this chain) | **Not** on every subsequent wake while the chain still holds a continuation. Retry occurs on the next **cursor-free** scan (continuation drained to `complete`, or cursor discarded per §4.1), **or** on explicit Admin/Support **manual full Generate** (`manual_full` / direct Generate with no continuation). |
| At/after the cursor | Eligible on the next lock-winning resume that still carries that continuation |
| Delay | Equal to **time to drain the cursor chain** (possibly multiple daily wakes of 50×20), not “next Cairo day” by itself |

Do **not** promise that every failed sequence retries on every scheduled wake.

### 4.3 Run outcomes + Admin/Support exposure

| Field (logical) | Purpose |
|-----------------|---------|
| `id`, `started_at`, `finished_at` | Lifecycle |
| `as_of` | Cairo date used |
| `trigger` | `scheduled` \| `manual_resume` \| `manual_full` |
| `status` | `running` \| `complete` \| `incomplete` \| `failed` \| `disabled_skipped` \| `overlap_skipped` |
| Aggregates | `created`, `skipped`, `failed`, `processed`, slice counts |
| `continuation` | Last committed F-COV-CAP-1 cursor when incomplete |
| `error_summary` / `recovery_reason` | Top-level failure; abandon reap uses explicit reason (e.g. `recovered_stale_running`) |
| `actor_id` | Dedicated non-human Support execution identity |

**Exposure:** Admin/Support list on `/admin?tab=service-coverage` — highlight `failed` / `incomplete`; show `overlap_skipped` / `disabled_skipped` for truthfulness. No customer surface.

---

## 5. Authorization & safety invariants

1. Wrapper does **not** grant `anon` / `authenticated` customer / technician execute on generate.  
2. Scheduler path fails closed if the dedicated Support execution identity is missing or not `support`/`admin`.  
3. Disable checked at wake start (**always** → `disabled_skipped` row) **and** between slices.  
4. **One** session advisory lock key for scheduled + manual runner recovery; losers only insert `overlap_skipped`.  
5. Only the lock holder reaps abandoned `running` rows or opens/continues the active ledger run.  
6. Never delete or rewrite existing occurrences; uniqueness remains the duplicate guard.  
7. Adopt/pause/end/cadence remain explicit Admin/Support RPCs — scheduler never calls them.  
8. DO-1 overdue continues to count **generated** open-ticket occurrences only.

---

## 6. Acceptance scenarios (focused)

| ID | Scenario | Pass signal |
|----|----------|-------------|
| AG-01 | Scheduler inventory | Confirmed no prior unattended caller of `generate_machine_coverage_occurrences` |
| AG-02 | Enabled wake, one active coverage, first due in window | Run `complete`; exactly one new `(coverage_id, sequence)`; ticket+job+pin+audit via existing path |
| AG-03 | Second cursor-free wake same day | `created=0` for already-generated sequences; no duplicate tickets/jobs |
| AG-04 | `paused` coverage | No new occurrence; after `resume`, next **cursor-free** (or in-window) pass generates missed sequences once |
| AG-05 | `ended` coverage | No new occurrence; history retained |
| AG-06 | Adopt N+1 then wake | New sequences pin **N+1**; previously generated keep prior version |
| AG-07 | Batch limit → `incomplete` | Continuation committed; next lock-winning resume continues without skip/dup |
| AG-08 | Forced per-sequence failure behind cursor | Run records `failed≥1`; sequence ungenerated; **not** required to retry on next cursor-holding wake; retries on next **cursor-free** scan or manual **full** Generate — exactly once |
| AG-09 | Operator disable | Wake inserts `disabled_skipped`; no generate; never silent |
| AG-10 | Missed N calendar days | Single wake `as_of=cairo_today` backfills window once |
| AG-11 | Admin/Support UI | Failed/incomplete listed; Support can toggle enable + resume; customer/technician denied |
| AG-12 | Cairo `as_of` | Equals `(timezone('Africa/Cairo', now()))::date` at wake |
| AG-13 | Overlap (B-SCHED-1) | Second scheduled or manual recovery while lock held → `overlap_skipped` only; active run aggregates/continuation **unchanged** by loser |
| AG-14 | Crash after run-open commit (B-SCHED-1) | Stale `running` remains until successor; successor acquires lock, marks prior `failed` + `recovered_stale_running`, opens new run from last committed continuation |
| AG-15 | Lock release (B-SCHED-1) | After unlock / session end, a waiting caller can acquire lock and proceed (not permanent overlap) |
| AG-16 | Continuation coverage paused (cursor) | Resume discards cursor → cursor-free scan; no stall; paused coverage still generates nothing until resumed |

**Non-scenarios:** notification delivery · billing · squads · stock · production apply · merge · changing CR-09 monthly clamp · DO-3 portal chips · silent version adopt · per-wake retry of all historical failures while a cursor chain is still draining.

---

## 7. Explicit non-claims / backlog fence

- Local implementation + AG-01…AG-16 disposable evidence do **not** authorize staging or production apply, merge, FR-1, or cron activation.  
- Does **not** reopen coverage CR-01…16 acceptance, F-COV-CAP-1, or DO-1/2/3 closeouts beyond citing them.  
- Does **not** move generation into DO-1 overdue counting.  
- Celery industry scan and any future Vercel crons for other domains remain unrelated.

---

## 8. Next step (separately authorized)

Local acceptance is recorded. Staging verification (migration apply + optional cron host) requires a **separate** authorization packet. No production rollout in that packet.
