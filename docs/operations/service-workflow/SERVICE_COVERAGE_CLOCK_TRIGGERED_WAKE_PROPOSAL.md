# Proposal — Cairo clock-triggered coverage generation wake (planning only)

**Status:** Thin host **implemented** · local CLK PASS recorded · staging apply packet ready · **Spark owns CLK-01…08** · **not** standing cron · **not** standing `enabled=true` · **not** merge · **not** production · **not** FR-1  
**Milestone name:** Cairo clock-triggered (unattended) coverage generation  
**Why this is the smallest unfinished customer-facing milestone:** DO-3 customer daily-ops workspace is **closed**; the bounded **operator-triggered** scheduler journey is **PASS** @ `0486e6ea` with cleanup complete. The only unfinished slice of the accepted auto-generation contract is the **daily clock wake** that creates preventive occurrences (and thus tickets customers see on `/portal`) **without** a staff Generate click. Scheduler UI remains Admin/Support-only; the customer-facing outcome is unattended population of owned-machine service work.

**Proposal tip (stamped):** `16e184968f5abf58b41f5807b4f18f852e7c2fe8`  
**Base tip (proposal body):** `cbab9274c7218860d260ec8120b4dffebce9a4bf`  
**Frozen implementation SHA:** `93790801306303d00cc3415a71bc816f6baf01d0`  
**Local PASS / apply / Spark handoff:** [`SERVICE_COVERAGE_CLOCK_LOCAL_PASS.md`](./SERVICE_COVERAGE_CLOCK_LOCAL_PASS.md) · [`SERVICE_COVERAGE_CLOCK_STAGING_APPLY_PACKET.md`](./SERVICE_COVERAGE_CLOCK_STAGING_APPLY_PACKET.md) · [`SPARK_CLOCK_TRIGGERED_WAKE_HANDOFF.md`](./SPARK_CLOCK_TRIGGERED_WAKE_HANDOFF.md)  
**Operator-triggered PASS:** correction `0486e6ea` · implementation `211e66f4` · staging `apnmoevmvihfzcnttctx` · Spark hosted verdict (operator-triggered only) · Cursor cleanup complete  
**Parent accepted proposal:** [`SERVICE_COVERAGE_AUTO_GENERATION_SCHEDULER_PROPOSAL.md`](./SERVICE_COVERAGE_AUTO_GENERATION_SCHEDULER_PROPOSAL.md) (B-SCHED-1 · B-SCHED-2)  
**Local / staging records:** [`SERVICE_COVERAGE_AUTO_GENERATION_LOCAL_PASS.md`](./SERVICE_COVERAGE_AUTO_GENERATION_LOCAL_PASS.md) · [`READY_FOR_SCHEDULER_STAGING_VERIFICATION.md`](./READY_FOR_SCHEDULER_STAGING_VERIFICATION.md) · [`SERVICE_COVERAGE_SCHEDULER_STAGING_APPLY_RECORD.md`](./SERVICE_COVERAGE_SCHEDULER_STAGING_APPLY_RECORD.md)  
**Customer workspace (reuse, do not reopen):** [`DO3_STAGING_CLOSEOUT.md`](./DO3_STAGING_CLOSEOUT.md)

**Does not begin:** customer scheduler UI · notification push/email/SMS · billing · squads · stock · FR-1 / #155 thaw · production standing enable · merge · reopening DO-1/2/3 predicates · changing recurrence arithmetic · broadening generate grants to customer/technician

---

## 1. Reconciliation — what is already closed

| Lane | Status | Bound |
|------|--------|-------|
| DO-3 customer portal chips (active / issued / awaiting ack / upcoming∪due schedule) | **CLOSED** | [`DO3_STAGING_CLOSEOUT.md`](./DO3_STAGING_CLOSEOUT.md) |
| Coverage generate RPC + F-COV-CAP-1 | **CLOSED** | Coverage staging closeout @ `b65c4cd4` |
| Scheduler lock / ledger / continuation / staff enable+wake | **Operator-triggered staging PASS** | Spark @ `0486e6ea`; `enabled` restored **false**; no cron |
| Automatic **clock-triggered** wake | **Unfinished / untested** | Explicit Spark gap; separate authorization required |

**Preserve:** Operator-triggered path is **not** reopened. This proposal only adds the missing **scheduled** trigger host + bounded verification of that host.

---

## 2. Customer-facing intent (outcome, not a new portal surface)

| Customer-visible effect | Mechanism (reuse) |
|-------------------------|-------------------|
| Owned-machine preventive work appears without waiting for staff “Generate” | Daily wake → `generate_machine_coverage_occurrences` → occurrence + ticket + job + pin (existing path) |
| DO-3 **active tickets** / ticket deep-links gain maintenance cases when due | Same generated tickets; no DO-3 predicate change |
| DO-3 **upcoming/due** schedule chip | Unchanged (`list_machine_coverage_schedule`); still must **not** call generate |

Staff continue to own enable/disable, run list, and manual resume/full. **No** customer execute on wake/generate.

---

## 3. Recommended shape (smallest unfinished package)

**Working name:** Clock-triggered wake (thin host).

1. **Reuse** existing durable runner `scripts/service-workflow/coverage_generation_wake_runner.py` (or equivalent lock-winning `scheduled` entry that shares B-SCHED-1/2 semantics).  
2. **Install** one platform schedule: **00:30 Africa/Cairo**, once daily — prefer Supabase `pg_cron` (Vercel Cron acceptable equivalent; Celery rejected for v1) per parent proposal §4.  
3. Cron invokes only the **reviewed** wake with `trigger=scheduled`, non-null batch limits (50×20 defaults), dedicated execution actor already bound.  
4. **Fail closed** if `enabled=false` → ledger `disabled_skipped` (already proven under operator wake).  
5. Bounded staging verification: fixture isolation → enable for one clock window **or** a single authorized simulated clock fire → prove ledger `trigger=scheduled` → disable → confirm no further automatic work.  
6. Default remain **`enabled=false`** outside the verification window; standing production enable is **out of scope** for this packet.

**Not in this package:** new SQL generate logic · continuation rewrites · DO-3 UI · notifications · FR-1.

---

## 4. Unresolved decisions (narrow)

| Topic | Options | Default if unset |
|-------|---------|------------------|
| Host platform | A: Supabase `pg_cron` · B: Vercel Cron hitting a gated operator endpoint | **A** (parent default) |
| Verification fire | Wait for real 00:30 Cairo vs one authorized one-shot `scheduled` invoke that mimics cron | Prefer **one-shot scheduled** with the **same** binary/path cron will call; still not a substitute for a later standing-cron soak if ops requires it |
| Standing staging enable after PASS | Leave false · leave true for soak | **Leave false** unless a separate soak packet says otherwise |

---

## 5. Dependencies

| Dependency | Role |
|------------|------|
| Operator-triggered PASS @ `0486e6ea` + cleanup | Proven lock, ledger, continuation, authz, execution actor |
| Parent scheduler proposal defaults | 00:30 Cairo, 50×20, Support toggle, dedicated actor |
| DO-3 closeout | Customer chips exist; this package must not reopen them |
| Staging project `apnmoevmvihfzcnttctx` only | Production `shfsebdncjnncqqnewfj` forbidden |

---

## 6. Acceptance scenarios (clock package only)

| ID | Scenario | Pass signal |
|----|----------|-------------|
| CLK-01 | Cron/host wiring inventory | Documented job calls the **same** durable `scheduled` path; no second generate implementation |
| CLK-02 | `enabled=false` at scheduled fire | Ledger `disabled_skipped`; **zero** new occurrences |
| CLK-03 | Enable + scheduled fire (or authorized one-shot `scheduled`) with only AG-CLK fixtures active | Run attributes to execution actor; occurrences **only** for fixtures; `trigger=scheduled` |
| CLK-04 | Continuation under tiny batch across scheduled wakes | Same CONT/SP-29/SP-43 sense as operator path; no cursor revive after `complete` |
| CLK-05 | Second scheduled fire same Cairo `as_of` after complete | `created=0` for already-generated sequences |
| CLK-06 | Disable after window | Further scheduled fires → `disabled_skipped`; settings `enabled=false` |
| CLK-07 | Customer/technician cannot enable or wake | 403 / authz deny (reuse proven checks; no grant broadening) |
| CLK-08 | Isolation | Non-fixture active coverages → **STOP** before enable |

**Non-scenarios:** customer portal redesign · push/email/SMS · billing · squads · stock · FR-1 · merge · production standing cron without a separate release decision · reopening operator-triggered PASS evidence.

---

## 7. Explicit non-claims

- This proposal alone does **not** authorize cron install, standing enable, merge, production, or FR-1.  
- Operator-triggered staging PASS remains valid and closed for its scope.  
- Clock-triggered thin host is implemented and locally evidenced; staging Spark CLK-01…08 remains required before any PASS claim. Standing cron / standing enable remain unauthorized.
