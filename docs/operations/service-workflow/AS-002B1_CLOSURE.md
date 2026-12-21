# AS-002B1 · Canonical ticket intake closure (R2)

Enforces the production-qualified `create_service_ticket` RPC as the sole
caller-reachable ticket-creation authority and removes legacy direct-INSERT and
direct-EXECUTE bypasses, while preserving scheduled coverage generation and
governed lifecycle.

**Status: CLOSURE COMPLETE (R2, F1 remediated — implemented + locally verified).**
Not merged, not deployed. No connected database was modified; no commit/push.

## Evidence record

| Field | Value |
| --- | --- |
| Classification | Verified (local disposable replay + pytest); implemented (files present in worktree) |
| Baseline SHA (current main, intake merged) | `5e9725147ed3443979afbf8d4a44690d3235dad6` |
| Worktree branch | `feat/as002b1-canonical-ticket-intake` (closure candidate sits on top of main) |
| Worktree path | `C:\projects\as002b1-canonical-ticket-intake` |
| Connected writes | none |
| Commands run | `python -m pytest -q -p no:cacheprovider tests/as001v_ticket_http.py tests/test_ticket_service.py tests/test_as002b1_create_ticket.py tests/test_ticket_assign_authorization.py tests/test_ticket_access_scope.py` → **51 passed**; `python scripts/service-workflow/as002b1-closure/run_closure_rehearsal.py` → **22/22 PASS**; `python scripts/service-workflow/run_disposable_coverage.py` → **22 CR + 10 CAP PASS, concurrency PASS**; `python scripts/service-workflow/run_disposable_coverage_scheduler.py` → **16/16 PASS** |

## Writer inventory (direct `service_tickets` INSERT paths)

| # | Writer | Location | Disposition |
|---|---|---|---|
| 1 | Browser direct INSERT authority (`service_tickets_insert_own` + `GRANT INSERT TO authenticated`) | DB | **Closed** by `20261221010000` |
| 2 | Frontend canonical intake | `src/lib/ticketApi.ts` | Already canonical (RPC) — unchanged |
| 3 | Frontend legacy direct insert | `src/lib/api.ts` | **Retired** |
| 4 | FastAPI repository direct insert | `repositories/tickets.py` `insert_ticket` | **Retired** |
| 5 | FastAPI unified service direct insert | `unified_ticket_service.py` `create_ticket` | **Retired** |
| 6 | FastAPI one-time migration script | `scripts/migrate_tickets.py` | Historical, out of scope |
| 7 | Scheduled coverage preventive generation | `admin_private.create_coverage_preventive_ticket` | **Preserved** (SECURITY DEFINER); EXECUTE revoked |
| 8 | Canonical intake RPC | `public.create_service_ticket` | **Preserved** (SECURITY DEFINER, 20-arg, authenticated-only) |

## Item 1 — FastAPI legacy creation method caller trace

Reachable callers (`/tickets/*`) migrated to the user-scoped `get_supabase_user`
client → `create_ticket_canonical` → `create_service_ticket` RPC (actor derived
from `auth.uid()`). Unreachable direct-INSERT methods (`TicketService.create_ticket`,
`UnifiedTicketService.create_ticket`, `TicketsRepository.insert_ticket`) retired.

## Item 2 — Direct INSERT privilege reconciliation

`PUBLIC`/`anon`/`authenticated` INSERT revoked (`20261221010000`); `service_role`
INSERT revoked (`20261221020000`). Column-level UPDATE remains qualified to
`customer_satisfaction_rating, customer_feedback`.

## Item 4 — Private scheduler-helper EXECUTE reconciliation (R2 F1)

`20261221020000` revokes direct EXECUTE (from `PUBLIC`, `anon`, `authenticated`,
`service_role`) on the guarded inventory, which now includes the composite-type
signature `admin_private.generate_one_coverage_occurrence(public.service_machine_coverages,
integer, date, uuid, text)`. This was the F1 finding: a SECURITY DEFINER helper
that accepts a caller-supplied `p_actor_role` retained default PUBLIC EXECUTE, so
a support caller could invoke it directly and spoof `actor_role='admin'`.

The authorized scheduler entry point `admin_private.coverage_scheduler_clock_wake(date)`
remains service_role-only. Nested SECURITY DEFINER execution is unaffected (these
functions run as their owner), so the governed scheduler chain still reaches them.

## Item 3 / Item 5

- The real eight-argument `create_coverage_preventive_ticket` is exercised and
  audited to `service_workflow_audit`.
- Lifecycle under the qualified privilege model: `customer_feedback` UPDATE allowed
  (column grant), direct `status` UPDATE denied, governed transitions are SECURITY
  DEFINER.

## Migrations (closure candidate, forward-only, not applied to any connected DB)

1. `supabase/migrations/20261221010000_as002b1_enforce_canonical_intake.sql`
2. `supabase/migrations/20261221020000_as002b1_closure_privilege_remediation.sql` (R2: + `generate_one_coverage_occurrence`, + `service_role` revoke)

## Disposable acceptance

- **Closure rehearsal (R2): 22/22 PASS** — direct customer/staff/service_role INSERT
  denied; scheduler-helper direct EXECUTE denied; canonical intake + on-behalf + audit;
  idempotency; cross-customer denial + rollback; real 8-arg preventive ticket + workflow
  audit; feedback UPDATE allowed; status UPDATE denied; **F1**: composite signature
  resolves, support `actor_role='admin'` spoof denied (permission denied for function),
  no records created, governed chain still creates occurrence + ticket + audit, actor
  role preserved, repeat idempotent.
- **Coverage/recurrence regression: 22 CR + 10 CAP PASS, 8-worker concurrency PASS** —
  real governed scheduler still creates ticket + job + routine pin + occurrence + audit.
- **Scheduler regression: 16/16 PASS** — disabled scheduler stays `disabled_skipped`,
  repeat generation idempotent, staff toggle/list RPCs and tech denial verified.

## Remaining out-of-scope (not a closure gap)

- `python_backend/scripts/migrate_tickets.py` is a one-time historical migration script.
- No connected apply, no commit, no push, no merge, no deploy.
