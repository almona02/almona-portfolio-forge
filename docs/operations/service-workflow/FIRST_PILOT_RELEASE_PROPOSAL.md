# First pilot release proposal — service workflow, routines, coverage, daily ops

**Status:** PROPOSAL · planning only · **not approved**
**Date:** 2026-12-02
**Authorizes nothing:** no merge, no production apply, no deployment-setting change, no credential rotation, no new implementation, no scheduler activation.
**Supersedes for planning purposes:** the FR-1 / FR-2 split in [`B7_RELEASE_READINESS_PACKET.md`](./B7_RELEASE_READINESS_PACKET.md). That packet's mechanics (apply order, T0–T6, backup gate, rollback table) are reused, not restated in full.

Everything below cites existing evidence. Where this proposal could not verify a fact today, it says so and turns it into a gate.

---

## 0. Clock-test closeout

Clock-test closeout is **COMPLETE**: Spark hosted verdict **PASS** (`SPARK_CLOCK_WINDOW_VERDICT_20261201.md`, sha256 `cde711e1…`), operator cleanup receipt, and Spark closeout confirmation `SPARK_CLOCK_CLOSEOUT_CONFIRM_20261202.json` (`cleanup: COMPLETE`, sha256 `a56f1aec…`). The operator record `CLOCK_CLOSEOUT_COMPLETE.md` was **added** to the secure handoff folder; no Spark file was changed. Operator-attested vs Spark-observed items stay separated there.

Consequence for this proposal: the clock/wake path is **proven on staging in a bounded window and then removed**. It ships as dormant code only (§6).

---

## 1. Release candidate

### 1.1 Candidate identity

| Item | Value |
|------|-------|
| Candidate content tip | `afe45cfaebcb0181b2133de2be7e571f2ba96ab1` (`fix(service): bind clock wake execution actor without JWT spoof`) on `feat/service-routines-authoring` |
| Candidate tree | `a448306522be9f55c61925e127c1f045d653662b` |
| Pushed state | **Not pushed.** Remote `origin/feat/service-routines-authoring` is `3c066b68`; 6 local commits (`cbab9274` … `afe45cfa`) are unpushed. |
| `origin/main` | `e7a960f393ae8511c5d9409e737458cbb4b5981f` (PR #157 only: `vercel.json`, `vite.publicResources.ts`, `tests/catalogue-rewrites.test.ts`; **no migrations**) |
| Merge-base with `main` | `13faec9861b1a7969fab917b9f9b024b6ba513eb` |
| Integration with `main` | `git merge-tree` of candidate + `origin/main`: **clean, no conflicts**; result tree `f2f9d87b247f3c7b9bced0eb09e6a3cdd055bc93` |
| This proposal's commit | docs-only, on top of `afe45cfa`; it changes no runtime path, so it does not change the candidate content tip's behavior. |

**The release candidate (RC)** is `afe45cfa` integrated with `main` at the approved reconciliation point. The integration commit does not exist yet. Its SHA is minted at approval and recorded in the release ticket. The tree above lets reviewers check that the minted commit is byte-identical to what was evaluated here, as long as `main` has not moved.

### 1.2 Why one RC, and what "consolidated" means

The accepted functionality already lives in one linear lineage. This RC adds **no feature**:

1. Slice 0 security boundary and machine identity (migrations A, C, D, E).
2. Workflow B1–B7 (assignment, visit execution, reports, manager review, acknowledgment/closure, share audit).
3. Routines Lane A (authoring), Lane B (job pins), Lane C (checklist execution and history).
4. Coverage recurrence and generation (operator-triggered).
5. Daily operations workspaces DO-1/2/3 (staff, technician, customer).
6. Scheduler and clock-wake **code and schema only**, `enabled=false`.

Last-change SHAs per layer on the lineage, which shows no application code has moved since the accepted staging revisions:

| Layer | Last change | Note |
|-------|-------------|------|
| `src/` (frontend) | `211e66f4` (scheduler UI) | No `src/` change since scheduler operator-triggered PASS (`0486e6ea`) |
| `python_backend/` | `96f1d833` (F-B7-01/02) | Unchanged since B7 staging acceptance |
| Edge `ticket-share-attachment` | `b974ab0f` (F-B7-03, v2) | Unchanged since B7 |
| Migrations | `afe45cfa` | Newest are the clock-wake migrations (dormant) |

Since `0486e6ea` the lineage has gained **only** SQL, scripts, and docs (checked with `git diff --name-only 0486e6ea HEAD -- . ':!docs'`).

### 1.3 PR and dependency order

| Order | Ref | State (read 2026-12-02) | Role |
|------:|-----|--------------------------|------|
| 1 | PR #155 `feat/service-slice0-security` · `ca9f5067` | mergeable, `BEHIND` main | Slice 0 + machine identity. **Must not ship bare**: it lacks F-B7-01/02/03/04. |
| 2 | PR #156 `feat/service-workflow-b1-planning` · `1cd5e094` | draft, base = #155 branch | B1–B7 workflow and the B7 security corrections. |
| 3 | `feat/service-routines-authoring` · `afe45cfa` (local) | **no PR exists** | Routines A/B/C, coverage, DO-1/2/3, scheduler, clock-wake. |
| — | PR #158 `release/fr1-slice0-share-privacy` · `a0002d09` | draft, mergeable, rollup green on its own head | Thin FR-1 package (Slice 0 + MI + F-B7 backports, no workflow). |

Proposed handling:

- **One new RC PR**, base `main`, head = RC (§1.1). It is the **only** production candidate. #155/#156 are not merged separately.
- **#158 is left untouched** and is **not** the first-pilot candidate. It is a fallback only if the approver rejects the consolidated scope. Its green rollup does **not** transfer to the RC (`B7_RELEASE_READINESS_PACKET.md` §6).
- No intermediate merges. Intermediate states (bare #155, or workflow without B7 corrections) are known-vulnerable or incompatible and are never deployed.

---

## 2. Migration inventory

Production `shfsebdncjnncqqnewfj` has **80** applied versions, ending at `20261106000000`, read via Supabase MCP today. The repo has **123** migration files. **43** are not in production and **none** are production-only. Production has no Slice 0, MI, workflow, routines, coverage, daily-ops, or scheduler objects.

Hashes are SHA-256 of the LF-normalized file, first 12 hex characters (`applied-sql/README.md` method). Staging uses chunked or differently stamped versions for some of these, so **do not re-apply staging stamps**. Production records the repo versions below.

| # | Version | Name | lf_sha256[:12] |
|--:|---------|------|----------------|
| 1 | 20261111010000 | service_slice0_security_boundary (**A**) | b49a439bff6c |
| — | *(ops, not in migrations dir)* | `docs/operations/slice0/staging_service_tickets_rls.sql` (**B**) | see runbook §1 |
| 2 | 20261111180000 | machine_identity_pr1 (**C**) | c66362e49eb4 |
| 3 | 20261111190000 | machine_identity_missing_serial_plate_evidence (**D**) | 878561f05a81 |
| 4 | 20261111200000 | staging_machine_photos_and_ticket_number (**E**) | 0c240878845b |
| 5 | 20261111210000 | service_workflow_b1_data_contract | 5629fa455fac |
| 6 | 20261111220000 | service_workflow_b2_assignment | 5cc58fce6cd1 |
| 7 | 20261112150000 | service_workflow_security_remediation | 23384c52bc1b |
| 8 | 20261112170000 | service_tickets_staff_select_via_caller_role | b3e56fe558db |
| 9 | 20261112171000 | profiles_select_own_for_role_routing | 3abc821ab39c |
| 10 | 20261112171100 | profiles_select_staff_directory_for_assignment | e74b5d0566b3 |
| 11 | 20261112180000 | service_workflow_b3_visit_execution | 3248d40a9d1c |
| 12 | 20261112190000 | service_workflow_b3_visit_corrections | ea8100304af2 |
| 13 | 20261112194500 | service_workflow_b3_safety_path_final | 227840626ef2 |
| 14 | 20261112200000 | service_workflow_b3_f_b3_02_ack_binding | 55e704410dd3 |
| 15 | 20261112201500 | service_workflow_b3_f_b3_03_lock_order | 49304afcf469 |
| 16 | 20261112210000 | service_workflow_b4_report_submission | 4f04d4da09f5 |
| 17 | 20261113013000 | service_workflow_b4_attachment_insert_definer | 6ddbf845f717 |
| 18 | 20261115120000 | service_workflow_b5_manager_review | 1417c23a0f8a |
| 19 | 20261115140000 | service_workflow_b5_f_b5_01_02_correction | 544dd5c8cca2 |
| 20 | 20261115150000 | service_workflow_b5_staging_b5_01_review_select | 18d75014c8ad |
| 21 | 20261115160000 | service_workflow_b6_acknowledgment_closure | 48c8b2f34adc |
| 22 | 20261115170000 | service_workflow_b6_f_b6_03_05_correction | 7aec3d939647 |
| 23 | 20261115171000 | service_workflow_b6_integrity_targeting | 8c0ac6f6730e |
| 24 | 20261115171100 | service_workflow_b6_f_b6_08_reclose_auth | 97933727cbaf |
| 25 | 20261115171200 | service_workflow_b6_f_b6_09_event_seq_order | c099f51ee612 |
| 26 | 20261115180000 | service_workflow_b7_share_audit | 5bd815922d1e |
| 27 | 20261115181000 | service_workflow_b7_f_b7_04_null_auth | 21c7352cbbe0 |
| 28 | 20261116180000 | service_routines_lane_a_authoring | 62255ac23298 |
| 29 | 20261116213000 | service_routines_lane_a_stg01_stale_conflict | 9ac82cd81a81 |
| 30 | 20261117190000 | service_routines_lane_b_job_pins | 3d39d6a2741a |
| 31 | 20261118120000 | service_tickets_rls_enable_and_tech_header | aaa139b25849 |
| 32 | 20261118130000 | service_routines_lane_c_checklist_execution | f478689fc326 |
| 33 | 20261118140000 | service_routines_lane_c_checklist_history_reader | 00e28a9145d2 |
| 34 | 20261118210000 | service_coverage_recurrence | 226d4245ca80 |
| 35 | 20261118220000 | service_coverage_f_cov_cap_1 | 7f463441037e |
| 36 | 20261118230000 | service_daily_ops_do1_staff_workspace | cbb48f7a91ea |
| 37 | 20261119190000 | service_daily_ops_do2_technician_workspace | fa9db26a4b3a |
| 38 | 20261119200000 | service_daily_ops_do3_customer_workspace | 55b02c37e82a |
| 39 | 20261121003000 | service_coverage_auto_generation_scheduler | aeedf9ce1be9 |
| 40 | 20261121003100 | service_coverage_scheduler_continuation_selection | 37b92a58fc86 |
| 41 | 20261121220000 | service_coverage_clock_triggered_wake_host | dc6681a3454e |
| 42 | 20261121223000 | service_coverage_clock_wake_service_actor | b8038880d741 |
| 43 | 20261121224000 | service_coverage_clock_wake_actor_binding | aac9492646b3 |

Apply order is **version order**, with the ops package **B** inserted immediately after A. That matches `B7_RELEASE_READINESS_PACKET.md` §4.1 and the production runbook. Migrations 8 and 31 `DROP POLICY IF EXISTS` and recreate ticket policies that B creates.

Notes:

- `docs/operations/service-workflow/applied-sql/01…05` is an **archive of transcript-recovered staging payloads**. Migrations 7, 9 and 10 are their reviewed repo form. The archive is **not applied** to production.
- Package B is the only SQL outside `supabase/migrations/`. Before approval it needs a pinned hash and a review that it still matches the policies migrations 8 and 31 expect (gate G-4).
- Each of the 43 files was applied on staging and accepted by Spark across the lane closeouts. **No single fresh-database replay of all 43 in this order against a production-shaped schema is recorded in the existing evidence.** That is gate G-3.

---

## 3. Existing production drift

Read-only observations; the runbook snapshot is dated 2026-11-11 (`PRODUCTION_RELEASE_RUNBOOK.md` §2). The migration catalogue was re-read today and is unchanged in shape. **Volumes and policy text must be re-measured at T1.**

| Area | Production today | Effect of the RC |
|------|------------------|------------------|
| Migrations | 80 versions, last `20261106000000`; none of the 43 present | Full ordered apply |
| `machines.serial_number` | UNIQUE present; 0 NULL serials across ~12 machines (11-11 snapshot) | Migration C drops UNIQUE/NOT NULL. **Irreversible without a remediation plan.** Safe at current data; re-check at T1. |
| Storage buckets `ticket-attachments`, `machine-photos`, `profile-thumbnails` | **`public = true`** | A and E flip them private and add scoped policies. Staging is already private. Signed-URL and edge secrets must work first (runbook checklist). |
| Ticket / message RLS | Not proven to match staging | B plus migrations 8 and 31 define the target. A read-only policy-text comparison is gate G-4. |
| Volume | ~14 tickets, ~12 machines, 0 shares (11-11 snapshot) | Small blast radius; backup still mandatory. |
| Legacy tickets | Created before the workflow | They keep their legacy behavior. Workflow is per ticket (immutable activation timestamp; migrations 5–6, tests W1–W4 in the B1 report), so existing tickets are not forced into it. |
| Railway start command | `uvicorn apis.main:app … --port $PORT` | The RC changes `python_backend/railway.json` (`7f59871f`): shell-wrapped, `${PORT:-8080}`. This is a **production deploy-descriptor change**, shipped as part of the RC. Gate G-6. |
| `main` | +PR #157 (frontend routing/catalogue files) | No overlap with the RC. Clean merge. |

---

## 4. Coordinated cutover

Merging to `main` auto-deploys Vercel (frontend) and Railway (backend). Old and new writers cannot coexist on the new schema, so the database, edge function, backend and frontend move **together** in one maintenance window. This reuses T0–T6 from `B7_RELEASE_READINESS_PACKET.md` §5.2, extended to the whole RC.

| Step | Action | Abort / note |
|------|--------|--------------|
| **T-1** (before window) | Pin the RC SHA and tree. Record current Vercel and Railway production deployment IDs (rollback targets). Re-run read-only drift checks (G-4). Confirm the pilot roster (§7). Confirm edge/Railway secrets (runbook §3). | Any mismatch → do not start. |
| **T0** | Announce and start the write-pause (§4.1). Confirm quiescence. | Writes still arriving → hold. |
| **T1** | **Backup/PITR gate (§5).** Re-measure counts: tickets, machines, shares, bucket object counts, NULL serials. | No verified restore point → **abort**. |
| **T2** | DB apply: A → B → migrations 2–43 in version order. Record production `schema_migrations` versions and `lf_sha256` for every file. | Any failure → restore to the T1 point; abort the app merge. Never leave half-applied Slice 0 triggers. |
| **T3** | Deploy edge `ticket-share-attachment` (v2 access-event semantics). | Fix secrets or signing; never re-open a public bucket. |
| **T4** | Merge the RC PR to `main`. Vercel and Railway auto-deploy. Confirm Railway `/health` 200 on the new start command. | Bad deploy → roll back both **and** apply the DB rule in §5. |
| **T5** | Release smoke test (§6). | Any FAIL → §5 rollback table. |
| **T6** | Lift the write-pause. Monitor 30–60 min, then the pilot starts per §7. | — |

Order is deliberate: DB before app, so no new app sees an old schema. New code is also not live during T2, so no new writer touches half-migrated state.

### 4.1 Write-pause mechanism

The existing packet says "feature flag or banner, preferring an app flag". **No app flag for this exists in the evidence, and this proposal adds none.** At ~14 tickets and a handful of staff the proposal is an **announced maintenance window** with named staff stopping work. Quiescence is confirmed by reading `max(updated_at)` on `service_tickets`, `ticket_messages` and the share tables twice, a few minutes apart, at T0 and again before T2. The approver may choose a stronger mechanism (gate G-5).

---

## 5. Backup and rollback

### 5.1 Backup (hard gate, **unverified today**)

Supabase MCP `get_project` returns only `ACTIVE_HEALTHY`: no PITR or backup inventory. "PITR required" in the docs is not proof a restore point exists. Before T2 the release owner records, in the release ticket, one of:

- PITR enabled, with the restore-to timestamp chosen and recorded, **or**
- a fresh backup ID plus timestamp from the dashboard/CLI.

Neither → **do not apply**. Additionally export logical counts (T1) so a restore can be compared.

### 5.2 Rollback

| Failure | Action | Forbidden |
|---------|--------|-----------|
| Pre-flight / gate failure | Stop; nothing applied | Starting T2 without §5.1 |
| DB apply fails mid-way (T2) | Restore to the T1 point; do not merge | Leaving half-applied Slice 0 triggers |
| Edge/signing defect (T3) | Fix secrets/policies/signing path | Setting any bucket `public = true` |
| App bad after DB (T4–T5) | Roll back Vercel **and** Railway to the T-1 deployment IDs **and** restore the DB (the old app cannot run on the new schema) | Old writers on the new DB |
| Share/privacy defect | Forward-repair SQL/app; keep buckets private | Reopening public reads or direct share INSERT |
| Pilot-time functional defect, no data corruption | Stop the pilot (§7.3), forward-repair, no schema rollback | Dropping the protected-column trigger to "unblock" staff |
| Need to undo A or C | **DB restore is the only full undo** | Inventing serials, silently re-adding UNIQUE with duplicates |

Restoring loses every write after the restore point. In the pause window that is accepted. After T6 it is not free, which is why the smoke test (§6) runs **before** the pause lifts.

---

## 6. Release smoke test (inside the window, before T6)

Short and role-based, using clearly labeled pilot tickets, not production customer data being altered beyond what the pilot creates. Production fixtures use the `SLICE0-*` convention from the runbook §5 with a `PILOT-` prefix. Spark independently observes it, and the release owner records results. Roughly 30–40 minutes.

| # | Check | Pass |
|--:|-------|------|
| S1 | **S1a:** frontend loads. **S1b:** Railway `/health` returns 200 on the new start command, with the per-check table recorded and each non-healthy check dispositioned (Decision Sheet Amendment D-1, pending Spark review: S1b runs at the reopening point RO-3, after GO-5, because Railway stays stopped through the Storage smoke) | 200 / app renders |
| S2 | `schema_migrations` lists all 43 versions; none staged-only or missing | exact match |
| S3 | Buckets `ticket-attachments`, `machine-photos`, `profile-thumbnails` are `public = false`; an unauthenticated object URL fails | private |
| S4 | Customer creates a ticket and adds a message; sees only their own ticket; cannot read internal notes (F-B7-01/02 probes) | scoped |
| S5 | Share create → signed attachment access → revoke, with access events audited; revoke is null-safe (F-B7-03/04) | audited |
| S6 | Admin activates the workflow on a `PILOT-` ticket; support assigns a technician | state advances |
| S7 | Technician opens the job/ticket page (renders, not "Ticket not found") and a visit | page renders via the ticket-header RPC (migration 31) |
| S8 | Technician submits a report; manager reviews; acknowledgment and closure work | closure completes |
| S9 | Admin authors a routine; pin to a job; technician runs the checklist; history readable | pin and history persist |
| S10 | Coverage: operator-triggered generation creates occurrences for the pilot machine only | created > 0, failed 0 |
| S11 | Staff workspace (DO-1), technician workspace (DO-2), customer workspace (DO-3) each load for their role | role-correct data only |
| S12 | **Scheduler:** `service_coverage_scheduler_settings.enabled = false`; no `cron` schema; no wake host running | all true |

A failure of S2–S5 or S12 is a **stop**. A failure of S6–S11 is stop-or-forward-repair, decided by the release owner under §5.2.

---

## 7. Pilot population and operator responsibilities

### 7.1 Population

The evidence names **no real people**. This proposal does not invent any. The approver supplies names in the release ticket before T-1. The slots are:

| Slot | Count | Name (approver fills) | Pilot scope |
|------|------:|-----------------------|-------------|
| Release owner / admin | 1 | *TBD by approver* | Runs the cutover; authors routines; activates workflow; toggles nothing on the scheduler |
| Support / manager | 1 | *TBD by approver* | Assigns, reviews reports, closes jobs |
| Technicians | 2 | *TBD by approver* | Execute visits, submit reports, use checklists |
| Customers | 2–3 existing, consenting accounts | *TBD by approver* | Create and follow pilot tickets; use share |
| Independent observer | 1 | Spark (or approver's designee) | Runs the smoke observation; verdict is independent of the operator |

**Pilot data scope:** no more than ~10 workflow-activated tickets and 1–3 machines carrying coverage, all chosen by the admin. This works because workflow activation, routine pinning and coverage are each created by an admin, per ticket or machine. Everything else in production behaves as before. Everyone, including non-pilot users, receives the new frontend and the stricter privacy and security boundary (that part is not opt-in).

### 7.2 Responsibilities

| Role | Responsibility |
|------|----------------|
| Release owner | Owns go/no-go; records backup proof, deployment IDs, migration versions and hashes; owns T-1…T6; may stop the pilot at any time |
| Support / manager | Daily review of pilot tickets; reports anomalies the same day with ticket number; no workaround via direct DB writes |
| Technicians | Use only the app flows; report UI failures with a screenshot and ticket number |
| Customers | Normal use; report anything unexpected; no testing of other customers' data |
| Observer | Independent smoke observation and a written verdict; cleanup confirmation if fixtures are removed |
| Everyone | No secrets in tickets, chat or repo; production credentials are never shared with the observer |

### 7.3 Duration and stop criteria

Proposed: **14 days**, reviewed at day 3 and day 14. **Stop immediately** on: any cross-customer data exposure, a bucket becoming public, a backup-requiring data loss, a scheduler run appearing in `service_coverage_generation_runs`, or the observer's FAIL. Minor UI defects go to the deferred list (§9).

---

## 8. Scheduler posture

- **Default and shipped state: disabled.** `service_coverage_scheduler_settings.enabled` is `false` by default (migration 39, `DEFAULT false`, seeded `VALUES (true, false)`). Migration 41 leaves `enabled` untouched and migration 43 does not set it. The settings row is seeded with `execution_actor_id` NULL, so even an accidental enable **fails closed** (the wake function requires a configured actor; migration 43).
- **No cron.** None of the 43 migrations installs `pg_cron`. `scripts/service-workflow/coverage_clock_pg_cron_install.sql` is out-of-band and is **not** part of this release. Production has no `cron` schema dependency introduced here.
- **No standing host.** The staged durable runner (`coverage_clock_wake_host.py` → `coverage_generation_wake_runner.py`) is **not deployed** to any production service in this release.
- **Evidence basis:** the bounded two-shot staging clock test (Fire-1 created 3 / failed 0; Fire-2 created 0 / failed 0; Spark PASS; cleanup COMPLETE; §0). It proves the mechanism, not a production schedule.
- **Excluded unless separately approved:** setting `enabled = true`, setting the production execution actor, installing cron, hosting or arming the wake runner, any permanent timer. That decision needs its own proposal, its own production-actor decision, and its own Spark observation.
- **Pilot generation** is **operator-triggered** (Admin UI / RPC), as accepted in `COVERAGE_STAGING_CLOSEOUT.md`. Smoke S12 verifies the posture at T5, and it is a stop criterion during the pilot.

---

## 9. Open observations

Classification is for the **first pilot**. "Blocker" means the pilot must not start until it is closed or explicitly waived by the approver in writing.

### 9.1 Pilot blockers (gates)

| ID | Observation | Why it blocks |
|----|-------------|---------------|
| **G-1** | Backup/PITR **unverified** (§5.1). | DB restore is the only full undo for A and C. Without a restore point, a failed cutover or serial UNIQUE regret is unrecoverable. |
| **G-2** | **No CI result on the RC.** The lineage tip is unpushed; #158's green rollup does not transfer; the FR-2 line was never claimed green end-to-end (`B7_RELEASE_READINESS_PACKET.md` §6). | Spark staging PASS does not substitute for CI on the production tip. Required: push, open the RC PR, full required rollup green on the exact RC head (including the typecheck delta, migration format/replay, security). |
| **G-3** | No recorded **fresh-schema replay of all 43 migrations in order against a production-shaped database**. Staging was built incrementally and with different stamps. | The first production apply must not be the first full-chain apply. Rehearse on a disposable or restored-backup database (target needs separate approval; never production itself). |
| **G-4** | **Production policy/grant fingerprint not yet compared with staging** for the objects touched, plus package B not hash-pinned. The migration catalogue is known to match, the policy text is not. | Migrations 8 and 31 recreate policies that B and prior state define; unknown prod drift could make the result differ from what Spark accepted. Read-only check only. |
| **G-5** | **Write-pause mechanism undecided** (§4.1). | Old and new writers are incompatible; without an agreed pause, a write can land mid-cutover. |
| **G-6** | `railway.json` start-command change rides in the RC (§3). | It alters the production runtime descriptor. Needs explicit reviewer sign-off and the `/health` check in T4; rollback is the T-1 Railway deployment ID. |
| **G-7** | **Independent review of the consolidated RC.** Spark reviewed each lane in staging; no independent review of the *integrated production RC and cutover plan* exists (#158's review file is also still open). | Blessing lanes separately is not blessing the combination or the order. |
| **G-8** | **Named pilot roster and release owner** not supplied (§7.1). | Required to run the window and to attribute responsibility. |

### 9.2 Deferred improvements (not pilot blockers)

| ID | Observation | Why it can wait |
|----|-------------|-----------------|
| O-JC-1 | Completed visits without a report strand job completion; **waiver** is the audited exit. | Safe failure direction, no data exposure, documented recovery. No fix authorized. Pilot guidance: complete visits only after the report. |
| O-JC-2 | `create_follow_up` closure blocking can clear via re-acknowledgment or a later disposition. | Behavior clarification; code-verified only; not security-relevant. |
| O-JC-3 | Unknown-revision acknowledgment returns 500 (`P0002`) instead of a narrow 4xx. | Fails closed; cosmetic error class. |
| O-JC-4 | Post-refusal append flips the effective revision (B6 append-only). | Contract-blessed. No follow-up. |
| `workspace_snapshots` | Autosave POST returns 404 (DO3B-RO-01). | Pre-existing UI-preference call; no workflow impact. |
| `dns-prefetch` | Static `index.html` prefetch names the production host in staging builds (O-STG-1). | DNS-only, no data path; **correct** for a production build. |
| Lane B S-UI-02 | Technician job-page render was NOT RUN in the Lane B bounded pass because of ticket SELECT policy. | Addressed by the ticket-header RPC (migration 31); re-verified by smoke S7 on production. |
| Lane A deep link | `?tab=service-routines` dropped its query on login return. | Fixed on a separate frontend correction SHA in the lineage. |
| G-01 | Legacy serial path vs canonical UUID (machine identity). | Documented limitation; no data loss. |
| Concurrency | Service-role live branches and multi-session races were tested disposable only. | Low pilot concurrency (≤ 8 people); revisit before wider rollout. |
| B2-BR-MULTI | Visit-state reassignment rule (disclosed change). | Part of B2, already accepted with it. |
| L1–L4 | Preserved coverage limitations. | Explicitly not reopened. |
| Parts, billing, squads, contracts recurrence | Out-of-scope product areas. | Not in the accepted functionality. |
| Scheduler hosting | Permanent activation, hosting, production actor. | Excluded by §8; separate approval. |

---

## 10. Approval inputs and next actions

Needed from the approver, none of which is done here:

1. Approve or amend this single-RC approach (versus falling back to #158 plus a later workflow package).
2. Supply the roster and release owner (G-8), the write-pause choice (G-5), and the restore-point evidence (G-1).
3. Authorize the *non-production* work for G-2 and G-3: push the lineage, open the RC PR, run CI, and run the fresh-replay rehearsal on an approved disposable target.
4. Authorize the read-only production drift comparison for G-4 and the independent review (G-7).

Only after G-1 through G-8 are closed does a separate, explicit **production go** apply. This document does not grant it.

## 11. Reading guide

Section 13 holds the latest remediated RC evidence, P1 standalone emergency containment proposal, production-shaped replay proof, and updated gate dispositions. Where sections disagree, the highest-numbered evidence section wins.

---

## 12. RC evidence and gate disposition (2026-12-02)

§1–§10 are preserved as proposed (`3123f899`). Nothing here authorizes a merge, production apply, scheduler activation or deployment-setting change.

### 12.1 RC identity

| Item | Value |
|------|-------|
| RC branch / commit | `release/first-pilot-rc` · `c8027db7a8bd69ed85f9618da613b8b1d066fb01` |
| Parents | `e7a960f3…` (`main`, pinned, unmoved) + `afe45cfa…` (service lineage) |
| Tree | `f2f9d87b247f3c7b9bced0eb09e6a3cdd055bc93` (equals the tree pre-computed in §1.1) |
| Draft PR | [#159](https://github.com/almona02/almona-portfolio-forge/pull/159), base `main`, **draft** |
| Relationship | Supersedes #155/#156 (both are ancestors; no dependency). Merge path is #159 only. #158 untouched. |

### 12.2 Publishing the RC cannot deliver to production

Observed after pushing both branches: `main` still `e7a960f3`; no tags created; latest Vercel **production** deployments are still from `main@e7a960f3`; latest Railway **production** deployment is still `998f6b23` (`main@e7a960f3`). Reasons it cannot: Railway production source branch is `main` (`checkSuites: true`); every deploy workflow triggers only on `main`, `v*` tags, or `develop`/`preview` pushes (neither branch name used); Vercel production deployments come from `main`; the PR's "Supabase Preview" check is `skipping`.

Residual, not verified: a Vercel **preview** for a brand-new branch name may take the generic Preview environment, not the staging-bound per-branch overrides that exist for `feat/service-*`. Previews are SSO-protected and are not production delivery, but their database binding was not inspected.

### 12.3 CI on the exact RC head: **not green**

Run on PR #159 for `c8027db7` (CI evaluates the PR merge ref, whose tree equals the RC tree). 23 success, 5 failure, 5 skipped.

| Failing check | Cause (from job logs) |
|---------------|-----------------------|
| Linux app tsc base vs head; Constitutional Validation; Frontend Build & Test; Vite production build | The same app type-check delta: `main` 0 errors, RC 9 new errors. New signatures: `ServiceJobAssignmentPanel.laneB.test.tsx` (TS6133), `StaffDailyOpsStrip.test.tsx` (TS2304, TS6133), `StaffDailyOpsStrip.tsx` (TS6133), `staffDailyOpsApi.test.ts` (TS2304), `TicketDetailPage.do2.focus.test.tsx` (TS6133), `TicketDetailPage.do3.focus.test.tsx` (TS6133). |
| Backend Tests & Security (Safety step) | `pip-audit` reports dnspython 2.9.0 (CVE-2026-128089, fix 2.9.2) and opentelemetry-api 1.45.1 (CVE-2026-126360, fix 1.45.2). `requirements*.txt` are byte-identical to `main`, so the RC diff did not introduce them. This was **not** re-run on `main`. |

Green: Supabase Migrations (version-format, approval-replay, marketplace-replay), Constitutional Compliance, Security Pipeline, Hardening Validation, CI/CD, Lighthouse, Signup Default, Marketplace reliability, Technical Visibility, YDT tests.
Skipped: `smoke`, `drafting-test-coverage`, Docker build, Pipeline Summary, Supabase Preview. Because the type-check step fails first, the frontend unit tests were **not reached** in CI for this head.
The CI "Supabase Migrations" job does **not** replay the 43-migration chain.

Fixing the type errors changes source files, so it would mint a new RC SHA and require CI and review again. It was not done here.

### 12.4 Migration replay: **partial, not production-shaped**

Disposable local PG17 with test-only Supabase stand-ins. Production was only read (SELECT).

| Phase | Result |
|-------|--------|
| 80 production-set migrations from the RC tree | 80/80 applied |
| 43 RC-only migrations + package B inserted after #1 | 44/44 applied |
| Fidelity of the base vs production (read-only fingerprint) | **Low.** Production has 217 public/storage tables, the replay base 81. The 157 policies, 20 triggers and 62 of 67 functions that exist in both are identical. Production's `machines` table was absent from the base, so the chain **created** it. That means migration C was not tested against production's `machines` (serial UNIQUE, NOT NULL). |

So the 44/44 shows only that the chain applies cleanly on an empty-ish stand-in. It is **not** evidence that it applies to production. Not done: seed the production-only objects named in 12.5 and replay again.

### 12.5 Package B pin and production policy comparison (read-only)

**Package B** `docs/operations/slice0/staging_service_tickets_rls.sql`: lf_sha256 `3d1ebb991d7c9364293d4fb7e9bf298f8d050394bbb63f8cbcced2e905ea526f`, git blob `62dd91dcb22d763de67e09de0fb93fb21c1f64cf`, 112 lines, 3798 bytes, unchanged since `06ff513b`, identical in the RC tree. Applied immediately after migration #1.

Production vs the Spark-accepted staging reference, on the surface this release touches (`service_tickets`, `ticket_messages`, `profiles`, `machines`, `storage.objects`): the 11 policies that exist in both are textually identical. Production **additionally** carries policies and objects the chain neither replaces nor drops:

| # | Production-only finding | Why it matters |
|---|-------------------------|----------------|
| P1 | `service_tickets` SELECT policy `service_ticket_select`: any non-anonymous authenticated user, no ownership or role test. | Permissive policies are OR-ed, so it keeps every ticket readable to every logged-in user after the scoped policies are added. This is already true in production today. |
| P2 | Legacy `service_tickets` policies not dropped: `Staff can view all tickets`, `Staff can create tickets`, `Staff can update tickets (FSM enforced by trigger)`, `Users can update own ticket contact fields only`, `allow_service_ticket_insert_roles`, `service_ticket_update_roles`, `service_ticket_delete_roles` | Staff roles (including technician, sales_rep) retain broad write paths that the scoped policies were meant to narrow. |
| P3 | `service_tickets` column types `status`, `priority`, `type`, `category` and `ticket_messages.message_type` are **enums** (`ticket_status`, …) in production but **text** on staging. The chain assigns text parameters (for example `SET status = p_to_status`) with no enum cast and never alters the type. | Static finding only, not executed. A text-to-enum assignment inside the RPCs would fail at runtime on production. Spark's staging acceptance cannot have exercised this. |
| P4 | Production-only triggers on `service_tickets`: `enforce_ticket_production_boundary_trigger` (FSM and SLA immutability), `handle_new_ticket_trigger` (assigns `ticket_number` via `generate_ticket_number()`), `trg_set_digital_twin_code`. | `handle_new_ticket_trigger` fires before and pre-empts the sequence-based `ticket_number` trigger in migration #4. The FSM trigger calls `is_valid_ticket_status_transition`, which the chain redefines. Never exercised on staging. |
| P5 | `profile_thumbnails_public_read` and `layout_thumbnails_public_read` SELECT policies (role `public`); `profile-thumbnails` bucket is flipped private by the chain. | The bucket flag and the policy disagree. The policy keeps reads open through the storage API. |
| P6 | `profiles` legacy policies (`Admins can view all profiles`, `Users can update/view their own profile`). | Overlap the chain's own profile policies. Needs a reviewed disposition, lower severity than P1–P3. |

The chain **does** drop `machines_manage_own`, `Users can view/insert ticket messages` and `ticket-attachments-public-read`/`-upload`.

### 12.6 Railway start command

| Question | Answer |
|----------|--------|
| Unchanged since staging acceptance? | **Yes.** `python_backend/railway.json` is byte-identical from `7f59871f` to the RC. Staging deployment `64673eff` ran `96f1d833`, which contains `7f59871f`. |
| Changed versus production? | **Yes, textually.** `main` has `uvicorn … --port $PORT …`; the RC has `/bin/bash -lc 'exec uvicorn … --port "${PORT:-8080}" …'`. |
| Effective change on production? | **Unproven; probably none.** Production service: root directory `/`, builder Dockerfile `python_backend/Dockerfile.realistic`, no dashboard `startCommand`, no visible config-file path, and no `railway.json` at the repo root. The Dockerfile `CMD` binds port 8000, which matches production's service-domain and TCP-proxy port 8000. The subdirectory `railway.json` is therefore likely not read, but the Railway tooling does not expose that setting. Staging's dashboard also hard-codes `--port 8080`, so staging acceptance does not prove the file was what ran. |
| Recommendation | Drop this hunk (restore `main`'s version) in a re-minted RC, because it is staging-motivated, of unproven effect, and the only deploy-descriptor delta. If kept: confirm `/health` 200 at T4 and roll back to `998f6b23`. Either way needs your decision. |

### 12.7 Backup and recovery readiness: **unverified**

- Supabase MCP exposes no backup or PITR inventory. The Supabase CLI has no access token in this environment (`AccessTokenRequiredError`), so `supabase backups list` could not run. Nothing was changed.
- Therefore **no restore point is claimed, and recovery is not proven.**
- Rollback targets recorded now: Vercel production `dpl_FQywRsnbkWjoxQRhkkuQEHfzi4tW` (`main@e7a960f3`, rollback candidate); Railway production `998f6b23-2e16-4b06-9f57-4bec5d1939ad` (`main@e7a960f3`, can roll back).

**Prepared restore procedure (not executed).**

1. Before T2, the backup verifier records one of: PITR enabled with the intended restore-to timestamp; or a fresh dashboard backup ID and timestamp.
2. Also take a logical dump: `pg_dump --format=custom --no-owner --file prod_pre_rc_<UTC>.dump <prod DSN from the vault>`. Record its sha256 and store it off the machine. No DSN is placed in the repo or ticket.
3. Prove restorability **before** the window: `pg_restore` that dump into a disposable database and compare table counts with the T1 export. Only after this may anyone write "recovery verified".
4. If recovery is needed: stop writes; restore in the dashboard to the recorded timestamp, or to a new project for non-destructive inspection; then roll Vercel and Railway back to the IDs above; confirm `schema_migrations` shows the 80 original versions, buckets and counts match the T1 export, and logins work; re-run the smoke checks that apply; reopen writes only after the observer agrees.
5. A database restore does not return storage object files. The chain deletes no files, but objects uploaded after the restore point become orphans.

### 12.8 Recommended write-pause window and sequence

No app flag exists, and none is added. Recommended: **Friday 07:00–10:00 Cairo (UTC+2)**, on a date the release owner sets only after the gates below close. Staff stop work at T-30 min. Quiescence is confirmed at T0 and again before T2 by comparing `max(updated_at)` and row counts on `service_tickets`, `ticket_messages`, `machines`, the share tables and `storage.objects`. Stronger alternatives (scaling the backend to zero, or revoking write grants for the window) change deployment or database settings and need your explicit choice.

| Step | Action |
|------|--------|
| T-1 | Record RC SHA and tree, the rollback IDs in 12.7, backup proof, package B hash. Confirm the roster. |
| T0 | Start the pause; quiescence check. |
| T1 | Backup gate; dump and restore proof already done; re-measure counts. |
| T2 | Apply, in order: migration #1, package B, **the reviewed legacy-policy and type disposition (P1–P6, not yet written)**, then #2–#43. Record versions and hashes. |
| T3 | Deploy edge `ticket-share-attachment` v2. |
| T4 | Merge #159. **First resolve G-9.** |
| T5 | Smoke checks S1–S12 in §6, plus: a customer cannot read another customer's ticket through the REST API (P1), and a technician cannot update an unassigned ticket (P2). |
| T6 | Lift the pause; monitor 30–60 min. |
| Rollback | §5.2 and 12.7. Restore the database and roll back both apps together. |

### 12.9 Gate disposition (G-1 … G-8, plus G-9)

| Gate | Status | Evidence / what is outstanding |
|------|--------|--------------------------------|
| G-1 Backup/PITR | **Open** | 12.7: not verifiable with available tooling. Procedure prepared, restore not proven. Needs the backup verifier's recorded proof. |
| G-2 CI on RC head | **Open** | 12.3: 5 failures: 9 new TS errors (RC code), and 2 dependency advisories (not from the RC diff). Needs a decision on whether to fix and re-mint the RC. |
| G-3 Production-shaped replay | **Open (partial)** | 12.4: 80/80 and 44/44 on a low-fidelity base. Needs a replay seeded with the production-only objects in 12.5. |
| G-4 Policy comparison + package B | **Package B pinned. Comparison done; blocker found.** | 12.5: P1–P6. The release is unsafe as the chain stands. Needs a reviewed disposition migration or ops step, then replay. |
| G-5 Write-pause | **Recommendation ready; decision needed** | 12.8. |
| G-6 Railway start command | **Dispositioned; decision needed** | 12.6. Recommend dropping the hunk. |
| G-7 Independent review | **Open** | No Spark verdict is bound to `c8027db7`. Existing verdicts are per lane at earlier SHAs (B7 staging acceptance `78372312`, lane/DO/scheduler closeouts, `SPARK_CLOCK_WINDOW_VERDICT_20261201.md` sha256 `cde711e1…` and closeout confirmation `a56f1aec…`). The RC's second parent `afe45cfa` contains that accepted lineage, but none of those reviews covered production shape, P1–P6 or the integrated cutover. |
| G-8 Roster / owner | **Open: your decision** | 12.10. |
| G-9 (new) Supabase GitHub integration | **Open** | The PR's "Supabase Preview" check links to the **production** project (`shfsebdncjnncqqnewfj`) integration settings and reports `skipping`. Whether "deploy to production on merge to `main`" is enabled could not be determined from here. Production's 80 stamped versions equal the repo's versions, which is consistent with an integration or CLI push. If it is on, merging #159 would apply all 43 migrations at merge time, outside the T2→T4 ordering. Must be checked in the dashboard before any merge. |

### 12.10 Decisions needed from you

| Decision | Options / recommendation |
|----------|--------------------------|
| Go on the single-RC approach | Yes, but only after P1–P6 are dispositioned. Otherwise fall back to a narrower scope. |
| Fix the type errors and re-mint the RC | Recommended: yes. One RC SHA, then CI and Spark review on it. |
| Drop the `railway.json` hunk in that re-mint | Recommended: yes. |
| Authorize the P1–P6 disposition work | A reviewed pre-step that drops or replaces the named legacy policies and settles the enum-versus-text question. This is new implementation and needs explicit approval. |
| Authorize the production-shaped replay | After the step above, replay on a disposable database seeded with production's objects. |
| Check G-9 | Release owner checks the Supabase dashboard for the production GitHub integration; disable "deploy to production" before merging, or accept merge-time apply knowingly. |
| Backup proof (G-1) | Backup verifier records PITR or backup ID plus the restore rehearsal result. |
| Window date | Release owner, after gates close. |

**Roster slots to fill (names are your input; none exist in the evidence):**

| Slot | Count | Responsibility |
|------|------:|----------------|
| Release owner (admin) | 1 | Go/no-go on the day; owns T-1…T6; holds production access; records backup proof, rollback IDs, versions and hashes; can stop the pilot |
| Approver | 1 | Signs the release decision; may be the same person only if explicitly stated |
| Backup verifier | 1 | Independently confirms the restore point and rehearsal; not the release owner |
| Support / manager | 1 | Assigns, reviews, closes; daily pilot review |
| Technicians | 2 | Execute visits, reports, checklists |
| Customers | 2–3 consenting | Create and follow pilot tickets and shares |
| Independent observer | 1 | Spark or designee; runs smoke S1–S12 and the extra T5 checks; written verdict bound to the final RC SHA |

---

## 13. RC remediation, production-shaped replay evidence, P1 containment & updated gates (2026-12-02)

§1–§12 remain preserved as historical record. Nothing in this section authorizes production modification, integration-setting changes, merging [#159](https://github.com/almona02/almona-portfolio-forge/pull/159), scheduler activation, credential rotation, or accessing the RC preview with credentials.

### 13.1 New frozen RC identity

| Item | Value |
|------|-------|
| Branch / commit | `release/first-pilot-rc` · `fbced95d9ba1bc71a9496324676501b2b46b4cf6` |
| Tree | `1c11ff75e9f5e600dfa526f3a0a90b66ae6a53f2` |
| Parent | `c8027db7a8bd69ed85f9618da613b8b1d066fb01` (`main@e7a960f3` + `afe45cfa`) |
| Draft PR | [#159](https://github.com/almona02/almona-portfolio-forge/pull/159), base `main`, **draft**, `MERGEABLE`, sole merge path |
| Remediation scope (`fbced95d`, 14 files) | Compatibility migration `#44` (`supabase/migrations/20261121230000_service_prod_compatibility_p1_p6.sql`); 9 TS fixes across 6 files + 4 stale frontend test suites uncovered once `tsc` cleared + 1 `do3.focus.test.tsx` microtask-race fix; `python_backend/railway.json` restored to `origin/main`; Python CVE fixes in `python_backend/requirements-prod.txt` and `python_backend/requirements.txt` |

### 13.2 P1 standalone emergency containment proposal (NOT applied to production)

**Observed production evidence (`shfsebdncjnncqqnewfj`, read-only):**
- `public.service_tickets` has `relrowsecurity = true`, `relforcerowsecurity = false`, `14` rows across `4` distinct `user_id` owners (`max_ticket_number = TKT-2026-273720T6`, numeric max `2026` = `2`, `2025` = `39890068`).
- `service_ticket_select` (`TO authenticated`) allows any non-anonymous authenticated caller (`COALESCE(((SELECT auth.jwt()) ->> 'is_anonymous')::boolean, false) = false`) to `SELECT` every row in `public.service_tickets` regardless of `user_id` or role.
- `"Staff can view all tickets"` (`TO public`) already grants `SELECT` to `{admin, technician, sales_rep, support}`.
- `public.ticket_messages` policies (`"Users can view ticket messages"`, `"Users can insert ticket messages"`) already filter by `st.user_id = auth.uid() OR admin_private.is_admin()`.
- **Hidden ticket-number trigger hazard (`BEFORE INSERT`):** `handle_new_ticket_trigger` (`SECURITY INVOKER`) calls `handle_new_ticket()` -> `generate_ticket_number()` (`SECURITY INVOKER`), which executes `SELECT COALESCE(MAX(...), 0) + 1 FROM public.service_tickets WHERE ticket_number ~ ('^TKT-' || current_year || '-\d+$')`. Under `service_ticket_select`, that query sees all rows globally. **If `service_ticket_select` is dropped and replaced with an ownership policy without hardening `generate_ticket_number()`, any customer with `0` tickets in the current year gets `TKT-YYYY-000001` and crashes on `service_tickets_ticket_number_key` (`SQLSTATE 23505`).** Confirmed empirically on disposable prod-shaped PG17 (`rc=1`, `duplicate key value violates unique constraint "service_tickets_ticket_number_key"`).

**Proposed exact-policy containment SQL (separate emergency action; do not run under this authorization):**

```sql
BEGIN;

DROP POLICY IF EXISTS service_ticket_select ON public.service_tickets;
DROP POLICY IF EXISTS service_tickets_select_own ON public.service_tickets;

CREATE POLICY service_tickets_select_own
  ON public.service_tickets
  FOR SELECT
  TO authenticated
  USING (
    (COALESCE((((SELECT auth.jwt()) ->> 'is_anonymous')::boolean), false) = false)
    AND (user_id = (SELECT auth.uid()))
  );

-- Prevent SQLSTATE 23505 ticket_number collisions when caller RLS hides other customers' rows.
ALTER FUNCTION public.generate_ticket_number()
  SECURITY DEFINER
  SET search_path = public, pg_temp;
REVOKE ALL ON FUNCTION public.generate_ticket_number() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.generate_ticket_number() TO authenticated, service_role;

-- Close unused anon table grant on service_tickets (zero anonymous app callers exist).
REVOKE ALL ON TABLE public.service_tickets FROM anon;

COMMIT;
```

**Pre-flight / post-flight probes & role impact:**

| Actor | Pre-containment | Post-containment | Impact / note |
|-------|----------------|------------------|---------------|
| `customer` (owner) | Sees all 14 tickets across all owners | Sees only `user_id = auth.uid()`; can `INSERT` (gets next global `TKT-YYYY-NNNNNN`), `UPDATE` open/awaiting_customer contact fields, read/insert own `ticket_messages` | **Stops cross-tenant leak with zero regression on own-ticket create/read/reply** |
| `customer` (no prior 2026 tickets) | Inserts via leaky `SELECT` | Inserts cleanly (`TKT-2026-000003+`) via `SECURITY DEFINER` `generate_ticket_number()` | **Requires the `SECURITY DEFINER` companion clause; policy-only drop breaks inserts (`23505`)** |
| `admin`, `support`, `technician`, `sales_rep` | Sees all tickets via `"Staff can view all tickets"` | Unchanged: sees all tickets via `"Staff can view all tickets"` | No staff workflow breakage before cutover |
| `anon` | Sees `0` rows (policies fail `auth.uid()`/`is_anonymous`) | Denied at table privilege layer (`42501`) | Matches `src/` (no anonymous `service_tickets` callers) |
| Subsequent RC cutover | Applies `#1 -> B -> #2..#44` | Replays `#1 -> B -> #2..#44` cleanly (`45/45`) on top; `#44` drops `service_tickets_select_own` & `handle_new_ticket_trigger` | **Fully forward-compatible with RC cutover** |

**Rollback SQL (if ever needed before RC):**
```sql
BEGIN;
DROP POLICY IF EXISTS service_tickets_select_own ON public.service_tickets;
CREATE POLICY service_ticket_select
  ON public.service_tickets
  FOR SELECT
  TO authenticated
  USING (COALESCE((((SELECT auth.jwt()) ->> 'is_anonymous')::boolean), false) = false);
ALTER FUNCTION public.generate_ticket_number() SECURITY INVOKER RESET search_path;
GRANT EXECUTE ON FUNCTION public.generate_ticket_number() TO PUBLIC;
GRANT ALL ON TABLE public.service_tickets TO anon;
COMMIT;
```
**Disposable PG17 proof (`verify_p1_containment.py`):** `16/16` checks PASS (pre-containment leak `count=2`, naive policy-only insert crash `23505`, contained per-role isolation + `TKT-2026-000003` creation, staff visibility preserved, `anon` denied, rollback verified, and full RC chain `45/45` replayed cleanly on top).

### 13.3 Compatibility migration `#44` (`P1–P6`) & schema preservation

Added `supabase/migrations/20261121230000_service_prod_compatibility_p1_p6.sql` (`lf_sha256` `86f684bd43beae4570b4ded254204d5d710f036fd81517adb2b0f8716d3075f0`, git blob `60fa2356ebeffc20153ee6f5f78eb94950dd72d5`, canonical 14-digit check across 124 migrations: PASS).

**Preserved production objects (not dropped or altered):**
- Production enums (`ticket_status`, `ticket_priority`, `ticket_type`, `ticket_category`, `message_type`, `user_role`, `sector_type`) and all 3 production views (`sla_performance`, `ticket_summary`, `unified_ticket_overview`).
- Required production business triggers (`enforce_ticket_production_boundary_trigger`, `trg_set_digital_twin_code`, `admin_audit_ticket_change`).
- Non-target storage buckets and policies (`layout-thumbnails`, `service-visit-photos`, `used-machine-images`, `reports`, `yilmaz-export-artifacts`).

**Targeted fixes inside `#44`:**
- **P1 + P2:** Explicitly drops exact legacy `public.service_tickets` policies (`service_ticket_select`, `service_tickets_select_own`, `"Staff can view all tickets"`, `"Staff can create tickets"`, `allow_service_ticket_insert_roles`, `"Users can create their own tickets"`, `"Staff can update tickets (FSM enforced by trigger)"`, `"Users can update own ticket contact fields only"`, `service_ticket_update_roles`, `service_ticket_delete_roles`), keeping strictly the 3 governed policies (`service_tickets_select_own_or_staff`, `service_tickets_insert_own`, `service_tickets_update_scoped`). Fixes migration `#1`'s missed `authenticated` revoke (`REVOKE ALL ON TABLE public.service_tickets FROM PUBLIC, anon, authenticated; GRANT SELECT, INSERT, UPDATE ... TO authenticated`) and revokes `anon` grants on `ticket_messages`, `machines`, `profiles`.
- **P3:** Dynamically inspects `pg_attribute` on `service_tickets.status` and `priority` so on enum-typed production `govern_ticket_transition`, `govern_ticket_assign`, and `govern_ticket_set_priority` cast `text` parameters (`::public.ticket_status` / `::public.ticket_priority`) while remaining staging-safe on `text` columns. Also fixes a hidden runtime defect uncovered during replay: `admin_private.create_coverage_preventive_ticket` passed `v_ticket.status` (enum `ticket_status` in prod) to `admin_private.workflow_audit(..., text, ...)`, failing until cast to `v_ticket.status::text`.
- **P4:** Drops `handle_new_ticket_trigger` (`SECURITY INVOKER` `MAX+1` allocator that pre-empted `#4`'s `service_tickets_assign_ticket_number_bi` and collided under customer RLS) and synchronizes `public.service_ticket_number_seq` past the highest existing `TKT-YYYY-NNNNNN` row (`39890068` on prod, producing `TKT-2026-39890069+`).
- **P5 (with known non-service follow-up impact):** Drops `profile_thumbnails_public_read` and `profile_thumbnails_auth_upload` left open after `#4` while ensuring `ticket-attachments`, `machine-photos`, `profile-thumbnails` have `public = false` (`12` existing objects across those 3 buckets). **Known non-service impact:** `6` of `381` `public.fabricator_profiles` rows store `/object/public/profile-thumbnails/...` URLs and `src/components/fabricator/tuning/ProfileTuningStudio.tsx`, `src/components/fabricator/ProfileDefinitionWizard.tsx`, and `src/utils/profileImport.ts` call `.getPublicUrl()` on `profile-thumbnails`. Making `profile-thumbnails` private as required by `PRODUCTION_RELEASE_RUNBOOK.md` §4.8 will block anonymous/public loads of those 6 fabricator profile thumbnails until a separate signed-URL follow-up lands.
- **P6:** Drops legacy `TO public` policies on `public.profiles` (`"Admins can view all profiles"`, `"Users can view their own profile"`, `"Users can update their own profile"`) and recreates `profiles_update_own` (`TO authenticated`, `id = (SELECT auth.uid())`), preserving self-profile updates under `protect_profile_privileges`.

### 13.4 Railway hunk removed (`python_backend/railway.json`)

Restored `python_backend/railway.json` to `origin/main` (`"startCommand": "uvicorn apis.main:app --host 0.0.0.0 --port $PORT --workers 1"`; `git diff origin/main -- python_backend/railway.json` is empty). **Rationale:** staging `slice0-api` overrides `startCommand` in the Railway dashboard (`--port 8080`), while production `almona-portfolio-forge` configures `rootDirectory: "/"`, `builder: DOCKERFILE`, `dockerfilePath: "/python_backend/Dockerfile.realistic"` (whose `CMD` binds port `8000`, matching the production service domain and TCP proxy port `8000`) with no dashboard override. Carrying a shell-wrapped `${PORT:-8080}` descriptor diff in the RC was staging-motivated and unnecessary for this release.

### 13.5 Type errors, frontend tests & CI checks on `fbced95d`

- **TypeScript (9 errors fixed across 6 files):** removed unused `React` imports in `ServiceJobAssignmentPanel.laneB.test.tsx`, `StaffDailyOpsStrip.test.tsx`, `TicketDetailPage.do2.focus.test.tsx`, `TicketDetailPage.do3.focus.test.tsx`; added missing `vitest` imports in `StaffDailyOpsStrip.test.tsx` and `staffDailyOpsApi.test.ts`; prefixed unused parameter `_key` in `StaffDailyOpsStrip.tsx`.
- **Stale/racy frontend tests uncovered once `tsc` cleared (5 files fixed):** `TicketDetailPage.b5.route.test.tsx` (scoped `/returned/i` assertion to `customer-issued-revision-1` outside B6's helper copy); `ServiceJobAssignmentPanel.b2.test.tsx` & `ServiceJobAssignmentPanel.spark.test.tsx` (mocked B3 `useAuth` and Lane B `ServiceJobRoutinePinPanel`); `TechnicianDashboard.b2.test.tsx` (wrapped render in `QueryClientProvider` and mocked DO-2 `TechnicianDailyOpsStrip`); `TicketDetailPage.do3.focus.test.tsx` (eliminated async render race by asserting `data-focused` absence and zero `scrollIntoView` calls on safe fallback).
- **Local verification on `fbced95d`:**
  - `npm run type-check`: **PASS** (`tsconfig.node.json` clean + `tsconfig.app.json` type-clean, 0 errors).
  - `npm run lint -- --quiet`: **PASS** (0 errors).
  - `npx vitest run`: **PASS** — **413 passed | 2 skipped** (`415` test files; `2473` passed | `4` expected fail | `14` skipped; the 2 skipped files are live-Supabase integration/perf suites gated on `SUPABASE_INTEGRATION_TESTS=true`).
  - `npm run build` (`vite build --mode production`, `render-public-catalogue`, `retain-release-assets`): **PASS** (`✓ built in 48.07s`, `94` machine documents rendered; run locally with `NODE_OPTIONS="--experimental-strip-types"` on host Node `22.17.0`, matching Node `22.22.2` default behavior in CI).
  - `node --test scripts/theme-palettes.test.mjs` (`6/6`), `node scripts/check-migration-version-format.mjs` (`124` canonical), `npm run security:gate1`, `npm run validate:manifest`, `npm run validate:constitutional`: **ALL PASS**.
  - Python local (`python_backend/`): `pytest -q --ignore=tests/test_api.py` (**278 passed, 11 skipped**; `test_api.py` health test skipped/expected offline without remote Redis/Postgres per `AGENTS.md`), `bandit -r . -q -lll` (**0 issues**), `pip-audit -r requirements-ci.txt` & `pip-audit -r requirements-prod.txt` (**`No known vulnerabilities found`**, even without `--ignore-vuln PYSEC-2026-1325`).
- **GitHub Actions CI on PR [#159](https://github.com/almona02/almona-portfolio-forge/pull/159) (`fbced95d`):** **30 passing, 3 skipping (`Supabase Preview`, `drafting-test-coverage`, `smoke`), 0 failing**. Previously failing `Frontend Build & Test` (`7m27s`), `Backend Tests & Security` (`4m2s`), `Linux app tsc base vs head` (`3m25s`), `Vite production build` (`1m55s`), `constitutional-validation` (`1m34s`), plus `Build & Scan Docker Image` (`5m27s`), `Pipeline Summary` (`3s`), `version-format`, `approval-replay`, `marketplace-replay`, `dependency-scan`, `Security Audit`, `acceptance`, `audit`, `lighthouse`, `frontend-lint`, `build-and-scan` are all **GREEN**.

### 13.6 Production-shaped & staging-shaped PG17 replay evidence

- **Before `#44` (`#1 -> B -> #2..#43` on prod-shaped PG17):** migrations applied `44/44`, yet **failed functional verification** (P1 cross-tenant leak `count=2`; P2 customer `user_id` spoofing succeeded; P2 unassigned tech `UPDATE 1` succeeded; P3 `govern_ticket_assign`/`set_priority`/`transition` failed with `42804`; P3 `create_coverage_preventive_ticket` failed calling `workflow_audit(..., ticket_status)`).
- **After `#44` (`fbced95d`, `base 80/80 -> prod_shape_patch [with relrowsecurity=true] -> #1 -> B -> #2..#44`):**
  - Migrations applied: **`45/45`** (`OK`).
  - Functional test harness (`verify_prod_replay.py`): **`58 passed, 0 failed`**, verifying:
    - Schema preservation (`ticket_status` enum preserved, 3 views preserved, prod triggers preserved, `handle_new_ticket_trigger` dropped, strictly 3 governed policies on `service_tickets`, `anon` table grants removed on `service_tickets`/`ticket_messages`/`machines`/`profiles`).
    - Role authorization (`anon`, 2 customers, `sales_rep`, assigned/unassigned techs, `support`, `admin`, `profiles_update_own` + `protect_profile_privileges` escalation block).
    - Ticket-number sequence allocation across multiple customers (`TKT-2026-000004`, `TKT-2026-000005`, zero `23505`).
    - Machine registration (valid serial, missing-serial plate evidence, duplicate privacy, `trg_set_digital_twin_code` on null-serial machine).
    - Full workflow B1–B7 + Lane A/B/C state transitions (`open -> assigned -> in_progress -> resolved -> in_progress [add-back] -> resolved -> closed`), internal-note & share-token isolation, preventive coverage ticket generation (`created=1, failed=0`), DO-1/2/3 & tech header RPCs, and storage bucket privacy (`ticket-attachments`, `machine-photos`, `profile-thumbnails` private; `layout-thumbnails`, `service-visit-photos` preserved public; cross-tenant read/upload denied).
- **Staging-shaped clean replay (`base 80/80 -> #1 -> B -> #2..#44`, no `prod_shape_patch`):** **`45/45` OK**.
- Local PG17 stopped cleanly after verification.

### 13.7 Dependency advisory audit & disposition (`main` vs `fbced95d`)

| Package / Ecosystem | Advisory | Severity / Status on `main` | Applicability to Pilot Runtime | Disposition in RC (`fbced95d`) |
|---------------------|----------|-----------------------------|------------------------------|--------------------------------|
| `dnspython` (`2.9.0 -> 2.9.2`, pip) | `CVE-2026-128089` | High (`requirements-prod.txt`, `-ci.txt`, `-dev.txt`) | **Applicable**: `email_validator` dependency in `python_backend` runtime (`Dockerfile.realistic`) | **Fixed**: pinned `dnspython==2.9.2` in `requirements-prod.txt` (inherited by `-ci.txt` & `-dev.txt`) |
| `opentelemetry-*` (`1.45.1/0.66b1 -> 1.45.3/0.66b3`, pip) | `CVE-2026-126360` | Medium (`requirements-prod.txt`, `-ci.txt`, `-dev.txt`, `requirements.txt`) | **Directly applicable**: `python_backend/core/monitoring.py` instruments FastAPI, Requests, Psycopg2, Logging, Prometheus | **Fixed**: bumped to `1.45.3` / `0.66b3` in `requirements-prod.txt` and `requirements.txt` |
| `ecdsa` (`PYSEC-2026-1325`, pip) | `CVE-2024-23342` | Ignored in `full-pipeline.yml` (`--ignore-vuln PYSEC-2026-1325`) | **Not applicable**: `ecdsa` already removed from `requirements-prod.txt`; `pip-audit` passes without `--ignore-vuln` | **Verified clean** (`pip-audit -r requirements-ci.txt` & `-prod.txt`: `0` vulns) |
| `requirements.txt` residuals (`h11==0.14.0`, `protobuf==4.25.9`, pip) | Dependabot / Trivy GPU image only | Pre-existing on `main` (`Dockerfile.gpu` only) | **Not shipped**: prod uses `Dockerfile.realistic` (`requirements-prod.txt`), which already pins `h11==0.16.0` & `protobuf==5.29.6` | **Explicit non-prod disposition**: defer GPU `requirements.txt` cleanup post-pilot |
| `react-router` / `react-router-dom` (`7.18.3`, npm) | `GHSA-mjj8-rxh9-q8f5` (`CVE-2026-139994`), `GHSA-2rq8-3rm6-2w8f`, `GHSA-qhgm-jj2j-75wj` | High/Mod on `main` (lockfile unchanged in RC) | **Low / mostly N/A**: client-only Vite SPA (`BrowserRouter`); no React Router SSR or `turbo-stream` server rendering | **Dispositioned / tracked follow-up**: defer `7.18.7` lockfile churn to dedicated `main` PR post-RC |
| `zod` (`3.25.76`), `i18next` (`25.7.3`) | `GHSA-mrhx-c7xc-m3w5`, `GHSA-6jcc-5g8w-32mx` | High / Mod on `main` (semver major `v4` / `v27`) | Bounded form/client schema & localization usage; semver-major upgrades carry breaking API risk | **Explicit waiver for RC**: keep `main` major versions pinned; schedule post-pilot major upgrade PR |
| `cross-spawn`, `ws`, `minimatch`, `glob`, `terser` (npm root) | `GHSA-ghv9-86vm-4v8m` (Crit), `GHSA-37g9-w4hg-h9qr` (High), etc. | Pre-existing on `main` (CLI/build/Node tooling) | **Not in browser/prod runtime**: build/test/CLI dependencies (`cross-spawn` Windows batch exec, `terser` build minifier, `glob`/`minimatch`/`ws` Node tooling) | **Explicit disposition**: no runtime exposure; update in `main` maintenance PR |
| `fabricator-mobile/` (`tar`, `node-forge`, `minimatch`, `glob`) | 8 Dependabot alerts on `main` | Pre-existing in `fabricator-mobile/package-lock.json` | **Not built or deployed**: standalone Android React Native package excluded from Vercel/Railway/Vite builds | **Explicit disposition**: out of scope for web/API RC |

### 13.8 G-9 & RC preview database binding (read-only)

- **G-9 (`shfsebdncjnncqqnewfj` Supabase GitHub integration):** `list_branches` returns only the default branch `main` (`status: FUNCTIONS_DEPLOYED`). PR [#159](https://github.com/almona02/almona-portfolio-forge/pull/159)'s `Supabase Preview` check (`skipping`) only shows PR preview branching is off; **it does NOT prove automatic "Deploy to production" on push to `main` is disabled.** If enabled, merging [#159](https://github.com/almona02/almona-portfolio-forge/pull/159) would auto-apply `supabase/migrations/**` out of sequence before Package B and outside T2 -> T4. **G-9 remains BLOCKED until verified & disabled in Supabase Dashboard (`Settings -> Integrations`) prior to any merge.**
- **RC Vercel preview DB bindings (read-only metadata inspection; previews NOT opened with credentials):**
  - `almona-portfolio-forge` (`dpl_BPTytneiHvjTneS2pEhbE3sRS5Tp` on `fbced95d`, SSO-protected): `filter_project_envs(gitBranch="release/first-pilot-rc")` returns `[]` (no branch override). Generic `Preview` inherits the shared `Production, Preview, Development` `VITE_SUPABASE_URL` / `VITE_SUPABASE_KEY` / `VITE_API_URL` / `VITE_API_BASE_URL` entries created 347–493 days ago (i.e., **production-bound**, unlike the 4 explicit staging branch overrides `feat/service-routines-authoring`, `feat/service-workflow-b1-planning`, `feat/service-slice0-security`, `staging/final-goal-dual-head`).
  - `almona-slice0` (`dpl_7SaHjjmri2UbCyg96JudM3PvuWcj` on `fbced95d`, SSO-protected): `filter_project_envs` returns `[]` (`0` env vars configured -> falls back to `https://placeholder.supabase.co`).
  - **Rule enforced:** Neither RC preview has staging DB binding; **do not use either preview with credentials**, and **do not change Vercel/Supabase integration settings under this authorization.**

### 13.9 Updated gate disposition (`G-1` … `G-9`)

| Gate | Status | Evidence / remaining requirement |
|------|--------|----------------------------------|
| **G-1** Backup / PITR & restore rehearsal | **OPEN (BLOCKED)** | Unverifiable via MCP/CLI (no access token). Hard gate: backup verifier records PITR restore timestamp or backup ID + off-machine `pg_dump`/`pg_restore` count verification before T2. |
| **G-2** CI & local gates on frozen RC head | **CLOSED (GREEN on `fbced95d`)** | All 30 active PR checks green on `fbced95d` (`Frontend Build & Test`, `Backend Tests & Security`, `Linux app tsc base vs head`, `Vite production build`, `Build & Scan Docker Image`, `constitutional-validation`, `Security Audit`, `dependency-scan`, etc.); local `413` Vitest suites / `2473` tests + `278` pytest + `pip-audit` (0 vulns) pass. Pre-existing `main` npm/GPU advisories explicitly dispositioned (§13.7). |
| **G-3** Production-shaped & staging-shaped replay | **CLOSED (GREEN on `fbced95d`)** | `base 80/80 -> prod_shape_patch (relrowsecurity=true) -> #1 -> B -> #2..#44 (45/45)` + `58/58` functional checks PASS (`verify_prod_replay.py`); staging-shaped `45/45` PASS; P1 containment `16/16` PASS (`verify_p1_containment.py`). |
| **G-4** Policy/trigger comparison, Package B pin & P1–P6 migration | **CLOSED (GREEN in `#44`; T1 re-measure still required)** | Package B pinned (`3d1ebb99...`); compatibility migration `#44` (`86f684bd...`) closes P1–P6 while preserving production enums, views, business triggers, and non-target buckets. Known non-service `profile-thumbnails` `.getPublicUrl()` follow-up documented (§13.3). Re-verify counts at T1. |
| **G-5** Write-pause mechanism | **OPEN (decision needed)** | Recommended: Friday 07:00–10:00 Cairo (UTC+2) maintenance window with quiescence probes (`max(updated_at)` & counts) at T0 and pre-T2 (§12.8). Requires approver sign-off. |
| **G-6** Railway `railway.json` start command | **CLOSED (REMEDIATED in `fbced95d`)** | Staging-only `railway.json` hunk removed (`0` diff vs `origin/main`). Production uses `Dockerfile.realistic` (`CMD` port `8000`) with zero descriptor change. |
| **G-7** Independent review on frozen RC | **OPEN (ready for review)** | Independent review (`Spark`) now needs binding to the new frozen RC SHA `fbced95d9ba1bc71a9496324676501b2b46b4cf6` and this updated cutover/replay record. |
| **G-8** Named pilot roster & release owner | **OPEN (input needed)** | Approver must fill §12.10 roster slots (release owner, approver, independent backup verifier, support, 2 technicians, 2–3 customers, observer). |
| **G-9** Supabase GitHub integration ("Deploy to production") | **OPEN (BLOCKED)** | Read-only tooling cannot prove "Deploy to production" on push to `main` is disabled (§13.8). Release owner must verify & disable it in Supabase Dashboard (`Settings -> Integrations`) before merging [#159](https://github.com/almona02/almona-portfolio-forge/pull/159), so T2 (`A -> B -> #2..#44`) executes strictly before T4 (`merge #159`). |

The cutover plan for `fbced95d` (G-5 enforced write pause, G-8 role checklist, T1 recovery set replacing PITR, checkpoints, rollback triggers, deployment order and stop authority) is in [`FIRST_PILOT_CUTOVER_DECISION_SHEET.md`](./FIRST_PILOT_CUTOVER_DECISION_SHEET.md), and the bounded staging rehearsal package is in [`FIRST_PILOT_CUTOVER_REHEARSAL_PACKAGE.md`](./FIRST_PILOT_CUTOVER_REHEARSAL_PACKAGE.md). Together they supersede §4.1 and §5.1 for the cutover; the gate rows above record status as of their evidence date.

---

## 14. References

[`B7_RELEASE_READINESS_PACKET.md`](./B7_RELEASE_READINESS_PACKET.md) · [`../slice0/PRODUCTION_RELEASE_RUNBOOK.md`](../slice0/PRODUCTION_RELEASE_RUNBOOK.md) · [`CORE_SERVICE_PROGRAM_STAGING_CLOSED.md`](./CORE_SERVICE_PROGRAM_STAGING_CLOSED.md) · [`SCHEDULER_OPERATOR_TRIGGERED_STAGING_CLOSEOUT.md`](./SCHEDULER_OPERATOR_TRIGGERED_STAGING_CLOSEOUT.md) · [`SERVICE_COVERAGE_CLOCK_STAGING_APPLY_RECORD.md`](./SERVICE_COVERAGE_CLOCK_STAGING_APPLY_RECORD.md) · [`COVERAGE_STAGING_CLOSEOUT.md`](./COVERAGE_STAGING_CLOSEOUT.md) · [`JOURNEY_CLOSE_STAGING_ACCEPTANCE.md`](./JOURNEY_CLOSE_STAGING_ACCEPTANCE.md) · [`TICKET_RLS_TECHNICIAN_ROUTE_ACCESS_GAP.md`](./TICKET_RLS_TECHNICIAN_ROUTE_ACCESS_GAP.md) · [`applied-sql/README.md`](./applied-sql/README.md)

Clock-window evidence (secure handoff, outside git): `clock-staging-verification/bounded-clock-test/` — `SPARK_CLOCK_WINDOW_VERDICT_20261201.md`, `CLOCK_CLEANUP_RECEIPT.md`, `SPARK_CLOCK_CLOSEOUT_CONFIRM_20261202.json`, `CLOCK_CLOSEOUT_COMPLETE.md`.
