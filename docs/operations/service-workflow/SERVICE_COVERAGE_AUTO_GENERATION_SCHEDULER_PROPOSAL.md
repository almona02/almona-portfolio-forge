# Proposal — automatic coverage occurrence generation (planning only)

**Status:** Committed proposal · **not** authorized for implementation, migrations, staging/production apply, merge, or FR-1  
**Proposal tip:** `45bc0ff50f12d5fb100e0d4e24138fb75f9ebade`  
**DO-3 closeout tip:** `89d99f06edc5dff5bd85f41adfcc8fa496b4fccb`  
 
**Depends on (reuse, do not reopen):**  
Coverage/recurrence operational closeout COMPLETE @ `b65c4cd4` ([`COVERAGE_STAGING_CLOSEOUT.md`](./COVERAGE_STAGING_CLOSEOUT.md)) · binding choices ([`COVERAGE_RECURRENCE_BINDING_CHOICES.md`](./COVERAGE_RECURRENCE_BINDING_CHOICES.md)) · accepted generator `public.generate_machine_coverage_occurrences` (+ F-COV-CAP-1 continuation) · DO-1 overdue chip boundary (ungenenerated candidates excluded) · DO-1/DO-2/DO-3 staging closeouts  
**Does not begin:** external notifications · billing · squads · stock · production rollout · changing recurrence arithmetic · changing pause/end/adopt semantics · broadening customer/technician generate grants

**Rule:** Wrap the **accepted** generation path. Do not invent a second generator, calendar, or duplicate key.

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
- Idempotent `(coverage_id, sequence)` uniqueness + advisory lock  
- F-COV-CAP-1 batch/continuation (no silent truncation)  
- Admin/Support authorization model (no customer/technician generate)

---

## 2. Non-goals

- Email / push / SMS / WhatsApp notifications  
- Billing, contracts, squads, stock, telemetry  
- Production rollout authorization  
- Replacing or forking `admin_private.generate_one_coverage_occurrence`  
- Auto-adopting routine versions  
- Counting ungenerated candidates in DO-1 overdue (boundary unchanged)  
- Fixing unrelated UI backlog (workspace_snapshots 404, dns-prefetch)

---

## 3. Recommended shape (smallest runner)

### 3.1 Invocation chain

```
scheduler wake
  → gate: enabled?  (operator disable)
  → open/continue run row (as_of = Cairo today)
  → loop (bounded slices):
        public.generate_machine_coverage_occurrences(
          p_as_of := cairo_today,
          p_coverage_id := NULL,          -- all active
          p_actor_id := <execution identity>,
          p_batch_limit := <default>,
          p_continue_coverage_id / p_continue_sequence := last continuation
        )
  → persist slice outcome on run row
  → stop when status=complete OR slice budget exhausted OR disable mid-run
  → mark run complete | incomplete | failed
```

Manual Admin/Support **Generate** remains available and uses the same RPC (unchanged). Recovery reuses the same runner entry with optional continuation cursor from the last incomplete/failed run.

### 3.2 What is new vs reused

| Piece | Reuse / new |
|-------|-------------|
| Window, pause/end skip, due arithmetic, ticket+job+pin, duplicate protection | **Reuse** existing RPC + `generate_one_coverage_occurrence` |
| Authz for generate | **Reuse** admin/support actor resolution (`workflow_resolve_actor` + role check) |
| Continuation / batch | **Reuse** F-COV-CAP-1 fields |
| Run ledger + disable flag + Admin/Support visibility | **New** (minimal) |
| Cron / wake host | **New** (platform choice — §5) |

---

## 4. Defaults (recommend) and material policy flags

### 4.1 Schedule frequency — **recommend daily**

| Setting | Recommended default | Notes |
|---------|---------------------|-------|
| Cadence | **Once per Cairo calendar day** | Matches `as_of = cairo_today()`; horizon advances daily |
| Local time | **00:30 Africa/Cairo** | After civil-date rollover; avoids midnight edge races |
| Mid-day re-run | **Not** by default | Resume incomplete from ledger instead of a second daily wake |

**Material?** Only if ops requires sub-daily wakes (not recommended for v1).

### 4.2 Execution identity — **recommend dedicated support actor**

| Option | Recommendation |
|--------|----------------|
| **A (default)** | Provision one **staging/ops-owned** profile with role `support` (or `admin`); scheduler passes that UUID as `p_actor_id`. Audits attribute to that actor; **no** grant broadening on the generate RPC. |
| B | New `system_scheduler` authz path inside generate | Reject for v1 — reopens coverage authz |

**Material:** Confirm the dedicated actor’s role (`support` vs `admin`) and that it is not a personal human login.

### 4.3 Batch limits — **recommend bounded slices**

| Setting | Recommended default |
|---------|---------------------|
| `p_batch_limit` per RPC slice | **50** eligible candidates |
| Max slices per scheduled wake | **20** (≤ 1000 candidates/wake) |
| On slice budget exhaust with `status=incomplete` | Persist continuation; run status **`incomplete`**; next wake **continues** (does not restart from seq 1 without cursor) |
| `p_batch_limit` NULL on scheduler | **Forbidden** for unattended wakes (unbounded work) — keep NULL only for explicit Admin “generate all” if still desired |

**Material?** Batch size / max slices only if expected active coverage volume exceeds ~1000 candidates/day.

### 4.4 Missed-run recovery — **recommend catch-up via existing window**

| Case | Behavior |
|------|----------|
| Scheduler down for N Cairo days | Next successful wake uses `as_of = cairo_today()`. Existing window `[start_date, least(as_of+90d, end_date)]` already includes past-due ungenerated sequences → they generate **once** as overdue. **Do not** invent a multi-`as_of` catch-up loop. |
| Incomplete prior run | Resume with stored `continuation.coverage_id` + `next_sequence` before scanning earlier coverages (same as F-COV-CAP-1). |
| Failed candidate (`failed > 0`) | Do **not** skip ahead permanently: record failures on the run; leave sequence ungenerated (RPC already rolls back that one occurrence); **retry** on next wake / manual recovery. Unique skip remains the only durable no-op. |
| Disable during incomplete | Leave run `incomplete`; on re-enable, resume cursor (do not drop work). |

**Material?** None if “window catch-up” is accepted; flag only if ops wants explicit backfill of historical `as_of` dates (out of scope / unnecessary).

### 4.5 Operator disable + manual recovery

| Control | Recommended default |
|---------|---------------------|
| Global enable flag | `enabled=true` initially only after staging verification of the runner; Admin/Support toggle |
| Disable semantics | Scheduler wake no-ops immediately; in-flight wake finishes current slice then stops; manual Generate still allowed |
| Manual recovery | Admin/Support: (1) existing Generate button; (2) “Resume last incomplete/failed run” using stored continuation; (3) optional single-coverage Generate (existing `p_coverage_id`) |

### 4.6 Run outcomes + Admin/Support exposure

Persist one **run** row per wake (and per manual recovery invocation):

| Field (logical) | Purpose |
|-----------------|---------|
| `id`, `started_at`, `finished_at` | Lifecycle |
| `as_of` | Cairo date used |
| `trigger` | `scheduled` \| `manual_resume` \| `manual_full` |
| `status` | `running` \| `complete` \| `incomplete` \| `failed` \| `disabled_skipped` |
| Aggregates | `created`, `skipped`, `failed`, `processed`, slice counts |
| `continuation` | Last F-COV-CAP-1 cursor when incomplete |
| `error_summary` | Top-level wake failure (auth, panic, disable mid-flight) |
| `actor_id` | Execution identity |

**Exposure:** read-only list on `/admin?tab=service-coverage` (extend `ServiceMachineCoveragePanel` or adjacent strip) for Admin/Support — highlight `failed` / `incomplete`. Support desk may deep-link the same panel; no new customer surface.

**Material?** Whether Support (not only Admin) may toggle `enabled` — **recommend both Admin and Support** (matches generate authz).

### 4.7 Platform for the wake — **recommend Supabase-side cron**

| Option | Recommendation |
|--------|----------------|
| **A (default)** | `pg_cron` (or Supabase scheduled function) invoking a **SECURITY DEFINER** wrapper that performs §3.1 with service_role / database cron role |
| B | Vercel Cron → API route with service role | Acceptable alternative; not present today |
| C | Celery beat | Reject for v1 — unrelated stack; coverage lives in Supabase |

**Material:** Hosting choice (A vs B) if platform ops has a hard preference; behavior contract is identical.

---

## 5. Authorization & safety invariants

1. Wrapper does **not** grant `anon` / `authenticated` customer / technician execute on generate.  
2. Scheduler path must still fail closed if execution identity is missing or not admin/support.  
3. Disable flag checked at wake start **and** between slices.  
4. Never delete or rewrite existing occurrences; uniqueness remains the duplicate guard.  
5. Adopt/pause/end/cadence remain explicit Admin/Support RPCs — scheduler never calls them.  
6. DO-1 overdue continues to count **generated** open-ticket occurrences only.

---

## 6. Acceptance scenarios (focused)

| ID | Scenario | Pass signal |
|----|----------|-------------|
| AG-01 | Scheduler inventory | Confirmed no prior unattended caller of `generate_machine_coverage_occurrences` |
| AG-02 | Enabled wake, one active coverage, first due in window | Run `complete`; exactly one new `(coverage_id, sequence)`; ticket+job+pin+audit via existing path; aggregates match RPC |
| AG-03 | Second wake same Cairo day / re-invoke | `created=0` for already-generated sequences; no duplicate tickets/jobs |
| AG-04 | `paused` coverage | No new occurrence; after `resume`, next wake generates missed in-window sequences once |
| AG-05 | `ended` coverage | No new occurrence; history retained |
| AG-06 | Adopt N+1 then wake | New sequences pin **N+1**; previously generated keep prior version |
| AG-07 | Batch limit forces `incomplete` mid-coverage | Run status `incomplete` + continuation stored; next wake/resume continues without skipping or duplicating |
| AG-08 | Forced per-sequence failure (disposable inject) | Run records `failed≥1`; sequence remains ungenerated; retry later creates exactly once |
| AG-09 | Operator disable | Wake → `disabled_skipped` (or no-op); no RPC generation; re-enable resumes incomplete cursor |
| AG-10 | Missed N calendar days | Single wake with `as_of=cairo_today` backfills ungenerated in window once; no multi-day `as_of` invention |
| AG-11 | Admin/Support UI | Failed/incomplete runs listed; Support/Admin can resume; customer/technician cannot enable or generate |
| AG-12 | Cairo `as_of` | Run `as_of` equals `(timezone('Africa/Cairo', now()))::date` at wake; classification consistent with schedule list |

**Non-scenarios:** notification delivery · billing · squads · stock · production apply · merge · changing CR-09 monthly clamp · DO-3 portal chips · silent version adopt.

---

## 7. Explicit non-claims / backlog fence

- Does **not** authorize implementation, migrations, staging or production apply, merge, or FR-1.  
- Does **not** reopen coverage CR-01…16 acceptance, F-COV-CAP-1, or DO-1/2/3 closeouts beyond citing them.  
- Does **not** move generation into DO-1 overdue counting.  
- Celery industry scan and any future Vercel crons for other domains remain unrelated.

---

## 8. Suggested next step (not authorized by this doc)

If accepted: implement the minimal run ledger + disable flag + SECURITY DEFINER wrapper + one scheduled wake on **staging only**, with disposable AG-02…AG-12 evidence — then separately authorize staging verification. No production rollout in that packet.
