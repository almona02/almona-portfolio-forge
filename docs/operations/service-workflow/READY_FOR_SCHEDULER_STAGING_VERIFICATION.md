# READY_FOR_SCHEDULER_STAGING_VERIFICATION

**Status:** Operator-triggered verification **PASS** @ `0486e6ea` · cleanup **COMPLETE** · **not** standing cron · clock-triggered thin host **implemented** / local PASS / Spark staging pending ([`SERVICE_COVERAGE_CLOCK_STAGING_APPLY_PACKET.md`](./SERVICE_COVERAGE_CLOCK_STAGING_APPLY_PACKET.md)) · **not** production · **not** merge  
**Closeout:** [`SCHEDULER_OPERATOR_TRIGGERED_STAGING_CLOSEOUT.md`](./SCHEDULER_OPERATOR_TRIGGERED_STAGING_CLOSEOUT.md)  
**Local PASS:** [`SERVICE_COVERAGE_AUTO_GENERATION_LOCAL_PASS.md`](./SERVICE_COVERAGE_AUTO_GENERATION_LOCAL_PASS.md)  
**Apply record:** [`SERVICE_COVERAGE_SCHEDULER_STAGING_APPLY_RECORD.md`](./SERVICE_COVERAGE_SCHEDULER_STAGING_APPLY_RECORD.md)  
**SP-29/SP-43 mapping:** [`SERVICE_COVERAGE_SCHEDULER_SP29_SP43_EVIDENCE_MAPPING.md`](./SERVICE_COVERAGE_SCHEDULER_SP29_SP43_EVIDENCE_MAPPING.md)  
**Correction:** `0486e6ea` · **Implementation:** `211e66f4`  
**Staging project:** `apnmoevmvihfzcnttctx` only · production `shfsebdncjnncqqnewfj` forbidden

## What is authorized

| Item | Bound |
|------|-------|
| Migration apply | Done (scheduler + continuation correction stamps on staging) |
| Persistent / standing scheduler | **Not authorized** — `enabled=false`; **no** pg_cron / Vercel cron |
| Verification wakes | **Operator-triggered only** inside the bounded window below |
| Durable verification runner | `scripts/service-workflow/coverage_generation_wake_runner.py` (per-slice commits). Staff UI may use `invoke_coverage_generation_wake` (single-txn). |
| Preview | `https://almona-portfolio-forge-j70ejmpu9.vercel.app` · `dpl_7DFW27Stx48Sa8u4x8osPayge5bj` @ `bf5fe0ad` (share secret in handoff only) |
| Fixtures | Fresh AG-SCHED-prefixed synthetic population only |
| Cleanup | Cursor operator owns cleanup after Spark finishes |

## Hard isolation gate (must pass before enable)

```
SELECT count(*) FROM public.service_machine_coverages WHERE status = 'active';
```

- Apply-time observation: **0** active coverages.  
- After seeding: active set must equal **only** approved AG-SCHED fixtures.  
- If unrelated actives appear → **STOP** (do not enable / wake).

## Bounded staging test window (operator-triggered)

Keep `enabled=false` except for the shortest enable periods needed. Prefer the durable Python runner against staging DB credentials held **out of git**.

| Step | Action | Expect |
|------|--------|--------|
| 1 | With `enabled=false`, operator wake (`scheduled` or `manual_resume`) | Ledger row `disabled_skipped`; **zero** new occurrences |
| 2 | Seed **only** AG-SCHED synthetic coverages; re-check isolation gate | Only fixture actives |
| 3 | Enable → wake generate | `complete`/`incomplete`; occurrences for fixtures only; audits → execution actor `b5000000-a611-4000-8000-00000000a611` |
| 4 | Force continuation (tiny batch) → resume → drain → next fresh/`manual_full` | Cursor resumes then clears; **CONT/SP-29/SP-43** sense: resumed-before-cursor + next-day/all-actives fresh scan |
| 5 | Repeat wake same `as_of` | `created=0` for already-generated sequences (no duplicates) |
| 6 | Optional crash/recovery (durable runner hooks) | Stale `running` → successor `recovered_stale_running` |
| 7 | Disable; confirm further wakes → `disabled_skipped` | Scheduler left **off** |

## Secure handoff (credentials outside git)

```
C:\projects\_almona_handoff\scheduler-staging-verification\
```

Populate before Spark starts: preview share, fixture credentials, fixture ID manifest, `CLEANUP_AFTER_RUN.md`, apply verify notes. Secrets must not enter the repo.

## Cleanup ownership

**Owner:** Cursor operator  
Inventory: AG-SCHED users/profiles, machines, coverages, occurrences, tickets/jobs/pins created in the window, ledger runs tied to the window, preview share revoke. Leave `enabled=false`. Do **not** delete unrelated staging data.

## Explicit non-authorization

Standing cron · production · merge · FR-1 · permanent `enabled=true` · processing non-fixture coverages.
