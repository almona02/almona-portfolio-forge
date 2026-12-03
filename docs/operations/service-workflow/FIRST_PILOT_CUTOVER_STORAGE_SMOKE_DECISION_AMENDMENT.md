# First-Pilot Cutover — Decision Amendment D-1: Storage Smoke Under `R1-F1`

**Status: Option P is RECORDED AS THE PREFERRED CUTOVER DESIGN, PENDING SPARK REVIEW AND ITS OPEN ITEMS. It is NOT authorized for production execution.** The bounded staging rehearsal has run (2026-12-03, §9): Spark confirmed **rehearsal conduct and restoration PASS, X-7 FAIL, attested boundaries preserved**; X-7 is not relabeled and is **not** closed (disposition: `FIRST_PILOT_CUTOVER_X7_DISPOSITION.md`, awaiting the approver). The T5R/GO-5R, rollback-table and RO-1 `mode='closed'` changes below are **accepted as documentation**; they take effect only if Option P is adopted. CB-1 stays open (§8; revised proposal in `FIRST_PILOT_CUTOVER_CB1_SUPPRESSION_PROPOSAL.md`), as do P-6, C-3 and the production-health disposition. Earlier revision text (against `5b4a9166`) closes findings B1–B6 and applies Spark's amendments A1–A9; the map is in §6. The Decision Sheet carries the same changes. No production change, merge, test push, `P-4`, new rehearsal or permission relaxation follows. PR #160 stays draft. RC `fbced95d`, Appendix A's SQL and Appendix A.1 are unchanged; **A.1 stays recorded as FAILED** (§1) and **A.2 stays parked** (§3).

**Terms used below.** *Ordinary users* are `anon` and `authenticated` callers, constrained by RLS and the allow-list. *Privileged writers* are everything that bypasses RLS or runs with service credentials: `service_role` holders (Railway `almona-portfolio-forge`, any script or person holding the service key), S3 static access keys, Edge Functions using the service key, and direct `postgres` SQL. The allow-list constrains ordinary users only; it never applies to privileged writers.

**Scope.** One question only: how does the first-pilot cutover prove a real Storage upload in smoke while L2b (the `storage.objects` trigger) cannot distinguish Storage's finalization write from a service-role write? Not a release review and not new architecture.

## 1. Established facts

**A.1 failed the Layer-2 recheck (staging `apnmoevmvihfzcnttctx`, 2026-12-03).** Allow-listed upload (U-1), upsert (U-4) and overwrite (O-1) returned `400 / 503 DatabaseReadOnly`. All isolation cases (X-1…X-7) and closed-mode N3/N6c/N8a passed. Restoration was exact. Raw evidence: `a1-staging-recheck/` (retained by the release owner outside git).

**The actual finalization claim shape** (sanitized `postgres_logs` `DETAIL`, identical for U-1, U-4 and O-1):

```
op=INSERT session_user=supabase_storage_admin current_user=postgres claims_role=service_role sub_present=f
```

A direct `service_role` Storage upload (X-3) produced the same `DETAIL`. The caller-claim permission probe (`claims_role=authenticated sub_present=t`) was admitted for allow-listed users and refused for others, as designed.

**Why (Storage v1.100.1 source; the tag matches the deployed `Supabase Storage API 1.100.1`).**

| Fact | Source (`supabase/storage@v1.100.1`) |
|---|---|
| Final row write runs in a transaction opened with `asSuperUser()` | `src/storage/uploader.ts:246`, write at `:294` |
| Immediately before it, the caller's permission is probed again under `asCaller()` inside the same transaction (rolled back to a savepoint) | `src/storage/uploader.ts:281` |
| The super-user's claims are the tenant **service key payload** (role `service_role`, no `sub`), i.e. the same claims a service-key caller presents | `src/http/plugins/db.ts:58,70`; `src/internal/database/tenant.ts:326-333`; `src/internal/database/pg-connection.ts:667-675` |
| `owner` is the verified JWT `sub` of the caller | `src/http/plugins/jwt.ts:57`; `src/http/routes/object/createObject.ts:79` |
| `owner_id` column = that `owner` value | `src/storage/database/pg.ts:628-629` |

Consequence: by session and claims, Storage's finalization and a service-key write are **indistinguishable**. The only information that differs at the final statement is `owner_id`.

**R-1 erratum 3 (signed download failure) stays as recorded: it FAILED.** Hypothesis, not a finding: the seeded object `ticket-attachments/a2000000-…/pub.jpg` has a `storage.objects` row but may have no backing bytes. In the recheck, an authenticated download of that object returned `NoSuchKey` (`404` body, 98 bytes), and the R-1 failure body was also 98 bytes, which is consistent with that explanation but does not establish it (R-1's object identity and request were not re-captured). A signed-URL download on a *different* pre-existing object (`live-pub.bin`, 35 bytes, SHA-256 equal) succeeded within 60 s and was refused at 66 s; that is **not** a replacement PASS for R-1 `S5b` and **not** the specified `U-3`. `U-3` (new upload, via the Edge Function) is unproven.

## 2. Option P (preferred design, pending Spark review): L2b closed through backup and migrations; controlled Storage reopening for the smoke upload

Amended at this revision to close B1–B6 and apply A1–A9 (disposition map in §6). Nothing in §2 is executed or authorized.

### 2.1 Gate lifecycle and phase order (A1, B1)

**L2b lifecycle (the `storage.objects` trigger `cutover_storage_write_gate`):** installed `closed` at T0 → **dropped at SR-open** → **reinstated (`closed`) at RO-1, before reopening validation** → **removed by the R2 teardown** (R2 step 3). L2a (three `AS RESTRICTIVE` policies) is installed at T0 and stays installed until R2 step 3.

Privileged Storage writers, above all Railway `almona-portfolio-forge`, **stay stopped from T0 through the end of the Storage smoke (T5)**. They are restored only at **RO-2**, which comes after the smoke, after L2b has been reinstated, and while general writes remain gated (§2.2). Nothing restores them earlier, including a successful T4 Vercel deploy.

| Phase | L1 REST gate | L2a policies | L2b trigger | Railway `almona-portfolio-forge` and other privileged writers | Storage writes permitted |
|---|---|---|---|---|---|
| T0 → T4 (pause, T1 recovery set, migrations, edge, **Vercel** app) | closed | installed | **installed, `closed`** | **stopped** (L4); service key under L6 custody | none by anyone; DB-enforced against privileged writers too (R-1 and the A.1 recheck: N3, N3b, N6c, N8a) |
| **SR-open → T5 smoke → SR-close** (starts after GO-4) | `smoke` | installed | **dropped** (`DROP TRIGGER cutover_storage_write_gate ON storage.objects`) | **still stopped**; not DB-enforced, see §2.4 | **Ordinary users:** only allow-listed ones, enforced by L2a, **conditional on the live proof in §2.3 SR-6**. **Privileged writers:** none permitted; held off by L4, L6 and the writer inventory (§2.5) and audited, not blocked by the DB. One ledgered release-owner exception for smoke-object cleanup (§2.7) |
| **T5R, RO-1 → RO-4** (after GO-5; reopening validation) | reset to `closed` | installed | **reinstated, `closed`** (same `CREATE TRIGGER` statement as PAUSE) | **restored at RO-2** (candidate deployment); fallback = prior deployment | none by anyone, ordinary or privileged; DB-enforced again. The backend is validated while it cannot write |
| **T6 / R2** | reset | dropped (R2 step 3) | **dropped (R2 step 3)** | running | all, per the normal open state |
| Re-close on any smoke failure | `closed` | installed | re-`CREATE TRIGGER` | **still stopped** | none |

`mode` returns to `closed` at RO-1 with the single statement `UPDATE cutover_ops.write_gate SET mode = 'closed', changed_at = now();`. That statement is not in Appendix A's pinned SQL block (which is unchanged; the statement sits in a separate fenced addendum after it); it restores the exact value PAUSE inserts, so that Q-h's "no unexplained write" reading is not confounded by allow-listed smoke users. **Accepted and rehearsed:** it ran at RO-1 on staging (2026-12-03), Q-h0 read `gate_mode = 'closed'`, `storage_gate_trigger = 1`, `storage_gate_policies = 3` (`quiescence_Qh0.json`), and the service-role REST probe was refused `405 / 25006` (`ro1_n3b_service_role_rest.json`). The acceptance is documentation only and applies only if Option P is adopted.

**Claim wording that stays in force.** Ordinary-user isolation through L2a during SR-open is conditional on live proof (SR-6). Privileged writers are kept stopped operationally and audited; the DB does not block them during SR-open.

### 2.2 Reopening sequence and T4 reconciliation (A4, A5, B1, B2)

**T4 deploys Vercel only.** Railway is neither redeployed nor started at T4.

1. `Q-g` is read after the Vercel deploy and must still equal `Q-f` (Vercel only).
2. **GO-4 loses its Railway clause** and keeps: Vercel READY, new Vercel ID, toggle re-read OFF, `Q-g = Q-f`, and the Railway-stays-removed re-check (`N5` still non-200).
3. **Reopening sequence (T5R).** After GO-5 (which now also requires SR-close, §2.3 and §2.7, complete), in this order:

| Step | Action | Pass |
|---|---|---|
| **RO-1** | Reinstate L2b with the Appendix A `CREATE TRIGGER` statement; set `mode = 'closed'`; re-run `N3`, `N3b`, `N6c` (service-role Storage write refused with `25006`); take **Q-h0** (Appendix B). | `storage_gate_trigger = 1`, `gate_mode = 'closed'`, `storage_gate_policies = 3`; probes refused with `25006` and `0` writes; the full pre-existing-row comparison (§2.6) against the pre-SR-open snapshot shows no unexpected change |
| **RO-2** | Restore Railway: deploy the candidate (the new `main` commit), record the new deployment ID, wait for `SUCCESS`. | deployment `SUCCESS`, ID and commit SHA recorded |
| **RO-3** | **`S1b`:** `GET /health` returns `200` on the new start command, **and** the per-check table is recorded and compared against the N-2 baseline and the dispositions recorded before GO-0 (T-1.12); plus the one representative read-only backend endpoint chosen in the staging candidate boot (§2.9). `200` alone is not a pass. | `200`; every non-healthy check has its recorded disposition; endpoint returns its expected shape |
| **RO-4** | Soak for the interval fixed in rehearsal (not less than the Q-a to Q-b spacing of 5 minutes), then take **Q-h**; review `postgres_logs` and Railway logs between RO-2 and Q-h for gate rejections (`25006`) and write attempts. | Q-h equals Q-h0 on pillars 2–4 (zero business-row, Storage-row or Auth-signup change); `storage.objects` equals the pre-SR-open snapshot (§2.6); **every `25006` rejection in the interval is explained by the observer-recorded probes, otherwise it blocks R2** until the release owner and observer explain it (an unexplained rejected write is a write the backend will make once R2 opens) |
| **RO-5** | Release owner and observer sign **GO-5R**. | R2 may begin |

   Then **R2** (Decision Sheet §2.4), in its existing order. R2 step 3 removes L2b together with the L2a policies, then verifies a non-smoke Storage upload.

4. **Failed validation (RO-2 to RO-4) means: restore the prior deployment while the gates remain installed.** Redeploy the T-1 recorded Railway deployment ID (L1, L2a and L2b all stay installed; writes stay blocked), wait for `SUCCESS`, and re-run `S1b` and Q-h against it. Whether the new Vercel app and the new schema work with the **prior** backend is **not established** by this amendment (reviewer item 3). R2 does not start until the release owner records either (a) a forward repair that passes RO-3 and RO-4 before the time bound in §2.8, or (b) the decision to run the full rollback (Decision Sheet §7, T5R row). A prior backend that merely boots does not by itself authorize R2.
5. **`S1` splits.** `S1a` (frontend loads) stays in T5. `S1b` (Railway `/health` `200` on the new start command) runs at RO-3, not in T5, because Railway is stopped through the smoke. Any other smoke or `SB-*` check that needs the backend must be listed by the reviewer; if one cannot move, Option P does not hold for it.
6. **Rollback ordering stays consistent.** T2 and T4 rollbacks already run `R2` before the Railway redeploy of the T-1 ID. Option P adds only that Railway is never restored ahead of RO-1 on the success path, and never ahead of `R2` step 3 on any rollback path.
7. **Railway start trigger (read-only inspection recorded in §7.2): a merge to `main` starts the production backend.** Production `almona-portfolio-forge` tracks `main` with `checkSuites: true`, and every one of its last 15 deployments matches a `main` merge commit, the latest within 3 seconds of the merge. Option P's premise that Railway is not started at T4 therefore **does not hold by itself**: the T-1 inventory (§2.5) must record how the trigger is suppressed for the merge (a control not yet designed or rehearsed), and a post-merge check must show no Railway deployment (`N5` still non-200) before SR-open. Whether Railway can build without starting is **not established**. Both are open items (§2.9).

### 2.3 SR-open and SR-close procedure (A2, B3)

**SR-open** (after GO-4), in this order. Any failure keeps L2b installed and the sheet at T4.

| Step | Action | Pass / record |
|---|---|---|
| SR-1 | **Freshly re-read the S3 posture** from the control plane (Dashboard Storage S3 settings, or read-only `GET /v1/projects/{ref}/config/storage` and `/storage/s3-access-keys`; never print secrets): `s3Protocol.enabled` and static access-key count. Pin value, source, UTC time, reader and observer. This is a new read; the T-1.10 value is not reused. | static keys `= 0`, and the value equals the posture pinned at T0. Any key present, or any change since T0: **do not open** |
| SR-2 | **Confirm the allow-list:** `cutover_ops.smoke_allowlist` equals the roster in the release ticket exactly (no extra, no missing user ID). | equal |
| SR-3 | **Pre-SR-open snapshot** (§2.6): full `storage.objects` rows, and an Appendix B reading **Q-s** that must equal `Q-g`. | taken and hashed |
| SR-4 | **Set smoke mode** (Appendix A SMOKE). | `gate_mode = 'smoke'` |
| SR-5 | **Drop L2b** (`DROP TRIGGER cutover_storage_write_gate ON storage.objects`) and record `t_SR-open` (UTC). | `storage_gate_trigger = 0`, `storage_gate_policies = 3`; timestamp recorded |
| SR-6 | **Ordinary-user denials with L2b absent** (L2a alone): non-allow-listed `authenticated` upload (`X-1`), cross-tenant upload by an allow-listed user (`X-2`), `anon` upload to `used-machine-images` (`X-5`), cross-owner overwrite (`O-2`), **and the three surfaces below**. Each needs its specific enforcement code and `0` delta in `storage.objects` (and `storage.s3_multipart_uploads` for S3). A generic `500`, `401`, `404`-on-valid-target or `502` is invalid proof. | all refused with the right code and `0` writes. **Failure of any ordinary-user denial ends SR-open: re-create L2b, set `closed`, and take the T5 failure path** |
| SR-6a | **S3 session-token write by a non-allow-listed user** (`accessKeyId = project_ref`, `secretAccessKey = anon key`, `sessionToken = user JWT`): `PutObject` and `CreateMultipartUpload`. If the S3 protocol is **enabled**, the denial must come from RLS (`403 AccessDenied`), proving L2a covers this surface with L2b absent. If it is **disabled**, record the disabled-endpoint response and state that L2a was not exercised for S3, so S3 is claimed closed by the control plane only. | denial recorded and attributed; `0` delta |
| SR-6b | **TUS (resumable) upload by a non-allow-listed user** (`POST /storage/v1/upload/resumable`, then a `PATCH` if the create succeeds). If TUS is enabled, the denial must come from L2a with `0` rows. If the endpoint is unavailable, prove it (response from the endpoint for an allow-listed caller too, recorded), or **identify the separate control** that blocks it. If neither can be shown in rehearsal, record an **explicit coverage limitation**: TUS isolation is then source-based only (the same caller probe; **unverified**), and the Option P claim excludes TUS. | denial or unavailability proven, or limitation recorded in the sheet before GO-0 |
| SR-7 | Smoke S1a, S2–S12 and `SB-1`…`SB-6` run (Decision Sheet §5). The S5 sequence includes the share revocation in §2.7. | per sheet |

**SR-close** (end of T5, before GO-5 and before RO-1): the detective query in §2.4 (writes since `t_SR-open` with `owner_id` `NULL` or outside the allow-list), the pre-existing-row comparison in §2.6, object cleanup and share revocation in §2.7, then re-verify `storage.objects` equals the pre-SR-open snapshot plus nothing (every smoke object removed, §2.7). L2b is **still dropped** at SR-close; RO-1 reinstates it. Cleanup must therefore happen before RO-1, because with L2b reinstated even `service_role` deletes are refused.

### 2.4 Independent controls during SR-open and what each actually enforces

| Writer | Control | Enforcement | Status |
|---|---|---|---|
| **Ordinary users** (`anon`, `authenticated`) not on the allow-list: HTTP | **L2a** `AS RESTRICTIVE` policies, evaluated by Storage's caller-claim probe before every row write (`uploader.ts:281`; the pre-upload probe runs the same check) | DB-enforced | **Rehearsed 2026-12-03 with L2b dropped (§9):** `X-1`, `X-2`, `X-5`, `O-2` refused with RLS 403 and data unchanged (PASS). **Exception: signed-upload redemption (X-7) is not covered by L2a and FAILED** (next row) |
| **Ordinary users, signed-upload token minted before PAUSE** (`PUT /object/upload/sign/…`) | **None.** Redemption verifies the token signature, scope, path and expiry only, then writes with Storage's own elevated claims, so L2a is never evaluated (X-7 rehearsal: `200`, object written during SR-open) | **not DB-enforced** | **X-7 FAIL, open.** Proposed control: SR-1c, no unexpired signed-upload mint at SR-open, shown by two log sources (`FIRST_PILOT_CUTOVER_X7_DISPOSITION.md` §4). Not a DB denial. Awaits the approver's decision |
| **Ordinary users:** S3 session-token | L2a (when S3 is enabled); S3 protocol disabled (control plane) | DB-enforced if enabled; control-plane if disabled | **Conditional on SR-6a** (denial attributed to RLS or to the disabled endpoint) |
| **Ordinary users:** TUS | L2a through the caller probe, **unverified** | DB-enforced if the probe path is shared | **Conditional on SR-6b**, or an explicit coverage limitation |
| **Privileged:** S3 static access keys (bypass `storage.objects` RLS) | `s3Protocol.enabled = false` **or** 0 access keys, freshly re-read at SR-1 | control-plane, not DB | hard precondition; L2b previously also covered this |
| **Privileged:** `service_role` via Storage API (`python_backend` `scan_profile` and `report_tasks`, any holder of the service key) | **L4** (Railway stopped through T5, §2.1), **Edge-function inventory** (only `ticket-share-attachment` touches Storage, and only `createSignedUrl`; `admin-users` does not), **L6** (key custody), **and every writer on the §2.5 inventory** | operational, **not DB-enforced** | residual risk during SR-open |
| **Privileged**, detective | At SR-close: list `storage.objects` rows with `created_at`/`updated_at ≥ t_SR-open` whose `owner_id` is `NULL` or not in `smoke_allowlist`; compare the pre-existing rows (§2.6) and `storage_logs` write/delete requests to the observer ledger | detects, does not prevent | required for GO-5; any hit is a binding FAIL |
| **Privileged:** direct SQL (`postgres`) | release owner only | process | unchanged |

**Claim allowed under Option P.** During T0→T4 all Storage writes, privileged ones included, are blocked by the DB. During SR-open, **ordinary users** outside the allow-list are blocked by L2a for direct REST/Storage writes, as shown on staging with L2b absent (§9: `X-1`, `X-2`, `X-5`, `O-2`; SR-6a and SR-6b passed); **the claim excludes signed-upload redemption** (X-7 FAIL), for which the claim is limited to what the approver accepts in the X-7 disposition (no unexpired token at SR-open, not "DB-denied"). Where a limitation is recorded, that surface is excluded from the claim. **Privileged writers are kept stopped by L4/L6 and the inventory and are audited; the DB does not block them.** Allow-list isolation is claimed for ordinary users only.

### 2.5 Writer inventory (A6, B5) — required at T-1 (Decision Sheet T-1.11)

**Inactivity is not proof of containment.** "No recent traffic", "no worker seen in logs" or "nothing scheduled that I know of" does not establish that a writer is stopped. Every **active or startable** writer must be listed and mapped to a control that is verified to hold, with evidence of the stopped state (a process list, a deployment status, a refused connection), not of silence.

| Inventory item (record at T-1; re-read at T0 and SR-1) | What must be recorded | Covering control and evidence |
|---|---|---|
| Railway `almona-portfolio-forge`: **every process** (web `uvicorn`; any Celery **worker**; any Celery **beat**; any release, pre-deploy or cron command; replica count; start command and config-as-code) | the process list from the deployment config and the live deployment, not from the repository alone | L4: deployment `REMOVED` (`N5`) **and** no process of any type running |
| Railway **deploy trigger** (does a merge to `main` build or start the service?) | trigger type and branch; how a start at T4 is prevented | no Railway deployment exists after the merge (`N5` non-200) |
| Redis wiring and scheduled work | `REDIS_URL` binding (reference vs literal), queue and scheduled-task state read-only at T-1, any consumer attached; `celery_app.py` `beat_schedule` (`daily-industry-scan`) and `realityos_core/chain_verifier.py` schedule loop | no consumer or beat running; queue state recorded so a restored worker does not replay unexpected tasks at RO-2 (queue state compared at Q-h) |
| **Direct database connections** | every `DATABASE_URL`-style binding in every environment (Railway `DATABASE_URL` dead target, §1.1), Supavisor and direct sessions, developer machines, CI, scripts holding a DB credential | Appendix B pillar 2 (`non_self_client_sessions`, `unexpected_client_sessions = 0`); L6 custody list of credential holders |
| `service_role` holders | named holders and where the key is stored (Railway, Edge secrets, local files) | L6 custody; no key outside the list |
| Edge Functions (`list_edge_functions`) | each function and whether it writes DB or Storage | only `ticket-share-attachment` touches Storage (`createSignedUrl`); writes through the allowed RPC only in `smoke` |
| Vercel functions and crons | `0` crons, `0` drains, no service key in client env | §1.2 and T-1.6 |
| Supabase platform workers, Auth hooks, Database webhooks | `pg_cron`/`pg_net` uninstalled, `supabase_functions` schema absent | §1.2 |
| GitHub workflows with secrets | **Corrected 2026-12-03:** the earlier "none reference secrets" was imprecise. `production.yml` and `vercel-deploy.yml` run on `main` pushes and reference `DOCKER_*` and `VERCEL_*` repository secrets (Docker Hub push, Vercel production deploy). Neither reaches the database or Railway (the backend step only prints instructions); they are covered by the T4 Vercel controls, not Railway. See CB-1 proposal §4.3 | §1.2 |

Any writer with **no** verified covering control is **NO-GO for SR-open** (and for T0).

### 2.6 Pre-existing Storage rows: full comparison (A3, B4)

Purpose: prove the smoke and the backend validation did not alter, remove or overwrite any pre-existing object, including by privileged paths.

- **Snapshot (SR-3):** every `storage.objects` row with `created_at < t_SR-open`, **all columns** (`id`, `bucket_id`, `name`, `owner`, `owner_id`, `created_at`, `updated_at`, `last_accessed_at`, `metadata`, `version`, `user_metadata`, and any column present in the deployed Storage schema), serialized canonically and hashed per row and as a whole. Read-only, in the same read-only session class as Appendix B.
- **Re-compare** at SR-close, at RO-1 and at Q-h (RO-4). Reads, listing and signing on pre-existing objects happen between snapshots (S5, U-2 and the signed-URL cases) and are exactly the operations whose side effects must be characterized.
- **Permitted changes: explicit and characterized, nothing else.** Candidate set: `last_accessed_at` only (access metadata). Each permitted column is entered in the sheet **with the operation that causes it** (download, list, sign) and its allowed direction (for example, monotonic increase), and is **fixed in rehearsal before GO-0**. Until the rehearsal has produced that table, the permitted set is **empty**.
- **Unexpected change fails:** any difference in any other column, any removed row, any added row other than ledgered smoke objects, or any difference in a permitted column outside its allowed direction is a **binding FAIL** (SR-close or RO-1), and a Q-h failure at RO-4.
- After cleanup (§2.7) the table equals the snapshot rows exactly; nothing else remains.

### 2.7 PILOT evidence, audit retention, object cleanup and share revocation (B6, N-1)

Every object, row and share created by the smoke is named or tagged `PILOT-…` and listed by the observer in the ledger (table, ID or bucket/path, version, SHA-256 of the object or canonical row, creating step) **as it is created**. The ledger is part of the release record.

| Class | Rule |
|---|---|
| **Append-only audit and event rows** (`ticket_share_access_events`, `service_workflow_audit` rows for `PILOT-` tickets, any `admin_audit_log` row; protected by `trg_ticket_share_access_immutable` and `trg_workflow_audit_immutable`) | **Retained permanently** in the production database and **never deleted**. They are listed by ID in the ledger with a SHA-256 of the canonical row export taken at SR-close. They include events produced by the S5 replay-after-revocation attempt. They are excluded from "exact cleanup equals baseline", which becomes **"baseline plus enumerated retained evidence rows"**. The ledger export is taken **before** any rollback decision, because a DB restore from the T1 set removes these rows from production; the export is then the retained record |
| **`PILOT-` business rows** (tickets, messages, machines, visits, reports) that are not append-only | **Not deleted during the window.** Listed by ID; they remain, labelled, until a separate post-window decision by the approver. A `PILOT-` ticket that has audit rows is **not deleted** (the audit row's `ticket_id` is `SET NULL` on parent delete, which severs the link; if a deletion is ever approved, the ID mapping is ledgered first) |
| **Shares** (`ticket_shares`) created for `PILOT-` tickets | **Revoked** by an allow-listed actor through the application's own revoke path **before GO-5**, then verified: the share token is refused (the refusal, and any event row it writes, is ledgered). A 60-second signed URL expires on its own; the share is what must not remain replayable |
| **Storage objects** created by the smoke | **Removed before GO-5 and before RO-1.** `machine-photos` objects by their allow-listed owner. `ticket-attachments` objects (no user `DELETE` policy) by **one ledgered release-owner `service_role` Storage `DELETE`**, inside SR-open, as a recorded exception to L6 (not a silent one). After removal, `storage.objects` equals the pre-SR-open snapshot (§2.6); the object bytes are gone (download `404`) |
| **Observer evidence** (sanitized logs, ledgers, hashes, per-step results) | Retained with the release ticket. **No secrets, JWTs, passwords or signed-URL tokens** appear in it |

There is no expiry on any retained class above: the observer package is kept for as long as the release record exists, and a purge of any retained row or package needs the approver's written consent and a documented replacement. Production audit rows cannot be purged by the application path at all (immutable triggers).

### 2.8 Rollback, data consistency and time bounds

1. **Recovery set stays valid.** Storage is DB-closed at T1 (Decision Sheet §4 steps 3-5), so the `storage.objects` ↔ Storage consistency check and Q-c/Q-d are taken in a frozen state. SR-open starts after migrations, so no backup is taken across it.
2. **Divergence after SR-open is bounded to smoke objects and the retained evidence rows (§2.7).** A DB restore from the T1 set removes the rows; backing bytes of smoke objects not yet removed remain unreachable orphans and are recorded in the rollback record (file-byte recovery is the existing Decision Sheet scope bound).
3. **Re-close is idempotent** (re-create the trigger in `closed`). Delete or ledger any smoke objects **before** re-closing or reinstating L2b, because in closed mode deletes are refused.
4. **Failed upload leaves no row:** observed in the recheck (`ObjectAdminDelete … COMPLETED`, 0 rows, 0 multipart).
5. **Time bounds.** SR-open lasts only T5. The new T5R (RO-1 to RO-5) and T6 must finish by `T_rollback_latest` (Decision Sheet §4.1). Staging durations were measured in the 2026-12-03 rehearsal (§2.10, §9.2). The 180-minute example in the Decision Sheet **does not fit** with them (§2.10). **Window-fit confirmation is a subsequent cutover gate (Decision Sheet P-6)** and stays **OPEN**.

### 2.9 What Option P still has to prove on staging before adoption (A8, B2)

One bounded rehearsal, **not authorized by this amendment** (authorized separately at `3d90f090` and **executed 2026-12-03; results in §9**). It adds to the existing R-1…R-6 package; the staging backend `slice0-api` is returned to its recorded baseline deployment at the end.

1. **Storage cases:** closed-mode `N3`/`N6c`/`N8a` (already passing); with L2b dropped and the staging backend stopped: `U-1`, `U-2`, `U-4`, `O-1`…`O-3`, `D-1`…`D-3`, `X-1`, `X-2`, `X-5`, `X-7`, `F-1`, `F-2`; **SR-1 to SR-6b** (S3 posture re-read, non-allow-listed S3 session-token write, TUS denial or limitation); the Edge-function `U-3` (RPC, 60 s signed URL, byte-equal download, post-expiry refusal); one deliberate staging-only `service_role` canary upload showing the detective query catches it (`owner_id IS NULL`), then ledgered removal; the full pre-existing-row comparison with reads, listing and signing so the permitted-change table (§2.6) is **observed, not assumed**.
2. **PILOT evidence handling (`REHEARSAL-` stand-in):** ledger, retained append-only rows listed by ID, share revocation with the replay attempt refused, object cleanup with the ledgered exception, "baseline plus enumerated retained evidence rows".
3. **Actual staging candidate boot (B2).** With L1, L2a and L2b installed and closed (RO-1 state): deploy to staging `slice0-api` the **actual RC backend built from `fbced95d`**; record the new deployment ID, the build commit SHA and `SUCCESS`; run `GET /health` and **one representative backend endpoint**; record the **full per-check `/health` table** and compare it with the N-2 baseline. **Then restore the recorded baseline deployment** (`64673eff-c8aa-46a6-ad15-48a5f6cf754c` unless re-recorded) and re-run `/health`. **Redeploying the old build is not candidate verification:** the candidate boot counts only from its own deployment ID, SHA, health and endpoint results; the baseline restoration is a separate, second step that also measures `D_fb`. The mechanism used to point `slice0-api` at `fbced95d` and to return its source to the baseline is recorded in the rehearsal record. `D_cand` is measured here.
4. **Reopening order** at staging: RO-1 → RO-2 → RO-3 → RO-4 as in §2.2, the baseline restoration as the rehearsal-only step, then R2.
5. **Railway start behaviour:** whether a merge-style trigger would start the backend at T4, and whether Railway can build without starting (§2.2 item 7).
6. **Health results are recorded, never silently waived.** A candidate boot with a degraded or unhealthy check is a **finding to be dispositioned (fix or named per-check waiver)**, not a pass and not ignorable because the baseline already had it (N-2).

### 2.10 Window budget (A5) — measured on staging, 2026-12-03

The 2026-12-03 rehearsal measured the quantities below on **staging** (production build and start times may differ, and observer/human latency is not included). Raw timestamps: `timings.json`; arithmetic: `optionp-followup/p6_calc.mjs` and `p6_window_fit_calc.json` (kept outside git by the release owner). P-6 stays **OPEN** (see the result below).

| Quantity | Meaning | Measured (staging) |
|---|---|---|
| `D_L2b` | RO-1 start (16:29:39.1) to the RO-2 candidate connect call (16:30:26.7): reinstatement, probes, Q-h0 | **47.6 s** (the packet's "about 40 s" is the RO-1 step alone; the packet is unchanged) |
| `D_cand` | candidate connect call to first `/health` `200` (RO-2, RO-3) | **234.2 s** (226 s from deployment created) |
| `D_RO3` | first `/health` `200` to the soak start (S1b and the representative endpoint) | **14.1 s** |
| `D_soak` | soak start (16:34:35) to Q-h read (16:39:56.8) | **321.8 s** (policy minimum 5 minutes) |
| `D_fb` | redeploy call to the first observed healthy baseline instance | **at most 50.4 s** (container start at 37 s; the poll started after the swap, so this is an upper bound), plus a 10 s allowance for the S1b and Q-h reads = **60.4 s technical**; **378.3 s** end to end as observed (includes about 5 minutes of idle polling before Q-h) |
| `D_T5R_worst` (technical) | `D_L2b + D_cand + D_RO3 + D_soak + D_fb(technical)` | **678.2 s = 11.3 min** |
| `D_T5R_worst` (observed envelope) | same with `D_fb` = 378.3 s | **996 s = 16.6 min** |
| Earlier recorded | R-1 request-pickup bounds from `NOTIFY` to the first all-expected sweep: 7.37 s (pause), 3.91 s (resume); this rehearsal: 0.40 s pause pickup | wait rules stay `max(2 min, 2 × measured_pickup_latency)` and `max(30 s, 2 × measured_pickup_latency)` |

**P-6 computation (Decision Sheet P-6, W = 180 min example).** `T_cutover_est (135) + D_T5R_worst + R_total (45, the sheet's floor; P-4 is not run and R_total is unmeasured) ≤ W`:

| Basis | Left side | Fits 180 min? | Latest `T2` start (`W − (75 + D_T5R_worst + R_total)`) | `T_rollback_latest` | GO-5 due (`T_rollback_latest − (D_T5R_worst + 10 min)`) |
|---|---|---|---|---|---|
| technical | 135 + 11.3 + 45 = **191.3 min** | **No** (11.3 min short) | W + 48.7 min | W + 135 min | W + 113.7 min |
| observed envelope | 135 + 16.6 + 45 = **196.6 min** | **No** (16.6 min short) | W + 43.4 min | W + 135 min | W + 108.4 min |

**Result: the 180-minute window cannot accommodate Option P's reopening validation and rollback at these durations, so P-6 stays OPEN.** A window of at least about 191 to 197 minutes (plus observer latency and an `R_total` that has not been measured) would be needed, or `T5`/`T6` or the rollback allowance must shrink; none of those is decided here. The X-7 correction (SR-1c) can add a wait of up to one signed-upload token lifetime before SR-open if a mint is found (X-7 disposition §4.1); that wait is not in this computation. The T5R slot sits between GO-5 and T6.

## 3. A.2 alternative: owner/allow-list-based finalization

**Where `owner_id` comes from (Storage v1.100.1).**

| Path | `owner_id` source | Can a service-key holder set an allowed owner? |
|---|---|---|
| HTTP upload, upsert, overwrite | `request.owner` = verified JWT `sub` (`jwt.ts:57`) | No: the service key has no `sub`, so `owner_id` is `NULL`. An overwrite writes `owner_id = EXCLUDED.owner_id` (`pg.ts` upsert), i.e. `NULL`; it does not preserve the prior owner. |
| Signed upload URL | `owner` embedded by whoever called `getSignedUploadURL` (`getSignedUploadURL.ts:72`); redeemed by any holder | A service-key signer embeds none. A token signed by an allow-listed user carries that user. **Correction (2026-12-03):** redemption is **not** gated by the redeemer's caller probe; Storage verifies only the token (signature, scope, path, expiry) and then writes with its own elevated claims. The Option P rehearsal showed a token minted by a non-allow-listed user and redeemed during SR-open writes an object (X-7 FAIL, `FIRST_PILOT_CUTOVER_X7_DISPOSITION.md`). The same route applies to any allow-list design that relies on the redeemer's probe, so A.2 stays parked with this added defect. |
| TUS / S3 session token | caller `sub` stored on the upload record / session | No (same reason) |
| S3 static access keys | claims stored with the key (`signature-v4.ts:215-231`) | Depends on the key; staging has 0 keys; control is key absence |
| Anyone holding the project JWT secret/JWKS | can mint any `sub` | **Yes**; this is impersonation of that user and also defeats the caller branch under every design |
| Direct SQL as `supabase_storage_admin` | writer-chosen | Platform-only credential |

**Insert/upsert/overwrite behavior seen by the trigger.** Each upload produces two trigger firings: the caller probe (`asCaller`, rolled back) and the final write (service-key claims, `INSERT … ON CONFLICT DO UPDATE`). On conflict, `BEFORE INSERT` fires and then `BEFORE UPDATE` (F7 then compares old and new owner). A.2 would admit the final write when `owner_id` is allow-listed and `sub` is absent, which **relaxes F5**.

**Finding.**

- At the trigger, session and claims are **identical** for Storage's finalization and for a service-key write. A trigger that decides by session/claims **cannot** meet the original guarantee (admit allow-listed finalization, block service-role writes). That is the A.1 design and it failed for this reason.
- `owner_id` separates them only because Storage v1.100.1 sets it from the verified `sub` and a service key has none. The trigger cannot verify that provenance: `owner_id` is a column the writing process chooses. The guarantee would therefore be a **conditional inference about hosted Storage internals**, pinned to one version that Supabase upgrades on its own schedule, plus secret custody.
- Verification cost: new SQL, a Layer-1 extension, a Layer-2 rerun, review, and an explicit approval to relax F5. None is authorized.

## 4. Recommendation and disposition

**Recorded: Option P is the preferred cutover design, pending Spark review. It is not authorized for execution** (no staging rehearsal, no production step). It is the smallest defensible option: it adds no SQL and relaxes no guard (F1–F7 and A.1 stay as recorded). It keeps the DB-level block exactly where backup and migrations need it. It states plainly that during SR-open ordinary users are constrained by L2a (conditional on live proof) while privileged writers are kept stopped operationally and audited, not blocked by the DB. It requires one ordering change from the earlier Decision Sheet, the move of the Railway restoration from T4 to RO-2, after the smoke, after L2b is reinstated and while general writes stay gated (§2.2). A.2 is **parked, not rejected**: it would give a DB-level service-role block during SR-open only by trusting unverifiable Storage internals, and needs a full new review cycle.

The Decision Sheet has been **amended in this revision** to carry Option P (marked "Amendment D-1, pending Spark review, not authorized" at each change). Appendix A's SQL, Appendix A.1 and the frozen RC `fbced95d` are unchanged. Adoption into an executable plan still waits for the Spark verdict and for the staging rehearsal in §2.9.

Spark review should settle: (1) whether any smoke or non-bypass check besides `S1b` needs the backend; (2) whether the new Vercel app and schema work with the **prior** Railway deployment if the candidate fails RO-3/RO-4 (§2.2 item 4); (3) whether a merge to `main` starts Railway at T4 and whether Railway can build without starting (§2.2 item 7); (4) the release-health position (note N-2); (5) the added `mode = 'closed'` statement at RO-1 (§2.1) and the "unexplained `25006` blocks R2" reading of Q-h (§2.2). The earlier question of Railway restoration relative to R2 step 5 is **closed** by B1/A4: restoration is before R2 begins.

Not yet requested or granted: authorization of the §2.9 staging rehearsal, window-fit confirmation (Decision Sheet P-6), and any production step.

### Operational notes carried with this amendment

**N-1: Audit rows are evidence to retain; the Edge Function path is required.** `U-3` must run through `ticket-share-attachment` (RPC `record_ticket_share_attachment_access`, then a 60 s signed URL, then the byte-equal download and post-expiry refusal). Skipping it in the A.1 recheck because it writes immutable `ticket_share_access_events` rows was wrong; the recheck's `U-3` is recorded as incomplete for that reason. The retention rule is now defined exactly in §2.7: append-only rows are listed by ID in the ledger, labeled `REHEARSAL-` (rehearsal) or `PILOT-` (cutover), **retained**, and excluded from the "exact cleanup equals baseline" comparison, which becomes "baseline plus enumerated retained evidence rows". The retained share is revoked through the application's own path so it cannot be replayed.

**N-2: Backend health, recorded exactly (read-only `GET /health` on `slice0-api`, 2026-12-03T15:14:44Z). Disposition: OPEN.** This is **not cleared** as a release-health requirement; "unchanged from before" is not a pass.

| Check | Status | Detail |
|---|---|---|
| Overall | `degraded` | `5` checks: `3` healthy, `1` degraded, `1` unhealthy; `critical_failures = 0` |
| `database` (critical) | healthy | 10/10 connections, error rate 0 |
| `redis` | **degraded** | "Redis URL is not configured" |
| `external_services` | healthy | `supabase` healthy; `sendgrid` and `twilio` `not_configured` |
| `system_resources` | healthy | memory 37.7%, CPU 14%, disk 39.5% |
| `railway_services` | **unhealthy** | `DATABASE_URL`, `REDIS_URL`, `RESEND_API_KEY` not configured; `critical_services_configured` 0 of 1; `railway_postgresql` false, `redis` false, `supabase` true (`primary_database = supabase`); email provider `none` |

`railway_services` is reported with `critical: false`, so the endpoint's `critical_failures = 0` hides an unhealthy sub-check whose own detail says the one critical Railway service is not configured. Earlier reports that summarized this as "degraded (redis, railway_services)" understated `railway_services`. Production health was not read.

**Required before GO-0 (Decision Sheet T-1.12), per check, no silent waiver:** for each of `redis` and `railway_services` (and any check found non-healthy when production health is read at T-1), either **(a) a fix** with a re-read to a stated target value, or **(b) a named per-check waiver** by the approver (name, check, rationale, scope, UTC time). A waiver for one check does not cover another. The `/health` `200` response is not the criterion; `S1b` records the per-check table and compares it to the dispositions. The staging candidate boot (§2.9 item 3) records the observed per-check results; a worse-than-baseline result is a finding. **This disposition stays open at this commit: nothing here fixes or waives either check.**

## 5. Out of scope

Production, merge, un-drafting PR #160, new staging runs, `P-4`, S3 toggles, `L3`/`L4` cycles, any widening of A.1 or Appendix A.

## 6. Disposition map

### 6.1 Spark amendments A1–A9

| # | Amendment | Applied in |
|---|---|---|
| A1 | Gate lifecycle: L2b installed T0 → dropped at SR-open → reinstated before reopening validation → removed by R2 teardown; L2a ordinary-user isolation conditional on live proof | this document §2.1, §2.4; Decision Sheet §2.1 W3/W5, §2.2, §2.3, §2.4, Appendix A blockquote |
| A2 | SR-open: fresh S3 posture read, allow-list confirmed, smoke set, L2b dropped, timestamp; non-allow-listed S3 session-token denial; TUS denial or explicit coverage limitation | §2.3 SR-1…SR-6b; Decision Sheet §2.1 W3b/W3c, §2.4 R1, T-1.10 |
| A3 | Q-g Vercel-only; new Q-h after Railway restoration and before R2-1 (zero unexplained writes); pre-existing Storage rows measured around reads, listing and signing; only characterized access-metadata changes permitted | §2.2 RO-4, §2.6; Decision Sheet §2.3 (Q-g, Q-s, Q-h0, Q-h) |
| A4 | S1 split into S1a/S1b; after GO-5 reinstate L2b, restore Railway, S1b + Q-h, then R2; failed validation restores the prior deployment with gates installed | §2.2 items 3–5; Decision Sheet §5, §6 item 3, §7 |
| A5 | Phase table, rollback instructions, window: Vercel-only T4, pre-reopening backend validation; durations "TBD — measure during rehearsal"; window-fit a subsequent gate | §2.1, §2.8, §2.10; Decision Sheet §4.1, §5, §7, §9 P-6, §10 C-3 |
| A6 | T-1 inventory of web/worker/beat, Redis wiring, scheduled work; stopping covers every privileged writer | §2.5; Decision Sheet T-1.11, §1.2 |
| A7 | SB-3 accepts RLS `200 []` or trigger rejection, with the role independently confirmed unchanged | Decision Sheet §5.1 SB-3; rehearsal package §5 SB-3 |
| A8 | Rehearsal: actual staging candidate boot of `fbced95d`, health and one endpoint, then baseline restoration; Storage cases; revised ordering; PILOT audit/evidence retention and share revocation; health recorded, no silent waiver | §2.9, §2.7; rehearsal package §4, §5, §5A, §6 |
| A9 | Erratum: Check R-1.B ACCEPTED folded in | Decision Sheet §1.3, §2.1 W5, §2.2; this document §2.1 (L2b lifecycle), §2.10 (R-1 pickup bounds, erratum 2) |

### 6.2 Findings B1–B6

| # | Finding | Closed in |
|---|---|---|
| B1 | Reopening order: Storage smoke → reinstate L2b → restore/validate Railway while general writes stay gated → S1b + Q-h → R2; a bad backend recoverable before reopening | §2.1 (table), §2.2 (RO-1…RO-5 and item 4); Decision Sheet §2.4, §5 (T5R), §6, §7 (T5R row) |
| B2 | Candidate boot: actual RC backend on staging, `/health` plus one endpoint, then baseline restoration; redeploying the old build is not candidate verification | §2.9 item 3; rehearsal package §5A |
| B3 | Storage surfaces: S3 posture pinned and re-read at SR-open; non-allow-listed S3 session-token writes with L2b absent; TUS denial or proven unavailable/separate control | §2.3 SR-1, SR-6a, SR-6b; §2.4 table; Decision Sheet W3b/W3c, T-1.10 |
| B4 | Housekeeping: full pre-existing Storage row comparison before/after smoke; permitted access-metadata changes characterized; unexpected changes fail | §2.6; Decision Sheet §2.3 (Q-h pillar), §5 SR-close |
| B5 | Writers: inventory all web/worker/beat processes and direct DB connections; controls cover every active writer; inactivity is not proof | §2.5; Decision Sheet T-1.11, §1.2 |
| B6 | Pilot evidence: exact `PILOT-*` evidence/audit retention, object cleanup, share revocation | §2.7; Decision Sheet §5 (SR-close, GO-5) and §2.4 R1 |

### 6.3 Items deliberately left open

| Item | State |
|---|---|
| Production-health disposition (`redis`, `railway_services`) | **OPEN.** Fix or named per-check waiver required before GO-0 (T-1.12); none recorded; none implied |
| `D_cand`, `D_fb`, `D_T5R_worst`, window fit (**P-6**, **C-3**) | Durations measured on staging (§2.10); at W = 180 min the window does **not** fit (191.3 min technical, 196.6 min envelope, `R_total` floor 45 min unmeasured). **OPEN**; window-fit confirmation stays a subsequent gate |
| **X-7 (signed-upload redemption)** | **FAIL, not relabeled.** Disposition proposed (`FIRST_PILOT_CUTOVER_X7_DISPOSITION.md`: SR-1c precondition, a non-DB control); awaits the approver. **Staging verification V-1…V-5 executed 2026-12-03** (X-7 disposition §5.1): `TTL_hosted = 7200 s`; expiry prevents redemption (V-4); both log sources see mints but `storage_logs` lost a row, so an empty result is not proof of completeness (limitation, not absorbed) |
| **CB-1** (production Railway auto-start on merge) | **OPEN blocker.** Revised proposal for review in `FIRST_PILOT_CUTOVER_CB1_SUPPRESSION_PROPOSAL.md`; the watch-pattern proposal (§8.1) is not accepted; no execution requested |
| New Vercel app and schema with the prior Railway deployment | Not established (§2.2 item 4); Spark's compatibility finding stands; the rehearsal did not test it |
| Direct-backend ticket authorization on service-key paths | Caveat preserved: S1b and Q-h show health and absence of unexplained writes, not ticket authorization |
| Railway start trigger on merge; build without start | Start trigger established by §7.2 (merge starts the backend); suppression is CB-1 (open). Build without start: not established |
| Permitted access-metadata changes on pre-existing Storage rows | **Observed empty** in the rehearsal (§9.1): reads, listing and signing changed no row (SR-3 identical to SR-close) |
| TUS and S3 session-token denial with L2b absent | **Observed (staging):** SR-6a S3 PutObject and CreateMultipartUpload `403`; SR-6b TUS create refused `403` (§9.1) |
| **F-4** Appendix B `is_permitted_internal_ro` omits `postgres_exporter`'s idle `set statement_timeout` session | **OPEN, pre-GO-0 list** (Decision Sheet GO-0): reviewed Appendix B change or named waiver; not recorded |
| T5R/GO-5R, rollback-table entries, Appendix A RO-1 `mode='closed'` | **Accepted as documentation** (approver, 2026-12-03); effective only if Option P is adopted |
| A.1 | **FAILED**, unchanged. **A.2** parked, unchanged |

## 7. Rehearsal authorization record (2026-12-03, before execution)

The approver authorized **one bounded staging Option P rehearsal** under `0758e423` §2.9 and rehearsal package §5A, against frozen RC `fbced95d`. Staging only (`apnmoevmvihfzcnttctx`, Railway `almona-slice0-staging`); no production action, merge, test push, `P-4` or unrelated rehearsal cycle; no guard loosened, no substitute candidate. Stop rules in the Decision Sheet are preserved. If a prerequisite is missing, the run stops **before any control is installed** and reports only that prerequisite. Open cutover-adoption items are unchanged by this authorization: T5R/GO-5R and the rollback-table entries, Appendix A's RO-1 `mode` statement, P-6, C-3 and the production-health disposition (N-2).

### 7.1 Fallback success criterion (recorded before execution)

- **Fallback success is `S1b` + Q-h passing on the prior deployment.** Passing both authorizes R2. **A boot alone is insufficient**: a prior deployment that only starts, or only answers `/health` `200`, does not authorize R2.
- **Spark's compatibility finding is preserved, not discharged.** Whether the new Vercel app and post-T2 schema are compatible with the prior backend remains the reviewer's finding; this criterion adds a gate and makes no claim of compatibility. The verbatim finding is Spark's and is not reproduced here.
- **The direct-backend ticket-authorization caveat is preserved.** The Python backend writes and reads through the service key, which bypasses RLS; ticket authorization on those paths is enforced in application code (the staging baseline build `96f1d83` is the commit "scope Python ticket reads and hide internal notes"). `S1b` and Q-h show health and the absence of unexplained writes; **they do not prove ticket authorization on direct-backend paths**, which stays an open caveat for any release that runs the prior or the candidate backend.
- **Q-h retains actual write/state comparisons.** Pillars 1–4 against Q-h0 and the full pre-existing `storage.objects` row comparison (§2.6) are the criterion. Explained `25006` denials **supplement** them; they do **not** establish that direct database writers cannot write (a direct `postgres`/Supavisor writer is still stopped by L6 and the §2.5 inventory, and is observable only through pillar 2 and the state comparison).

### 7.2 Deployment-trigger inspection (read-only, 2026-12-03; no merge, no test push)

Sources: Railway MCP `describe-service` and `list-deployments` (configuration and history metadata only, no variable values), and `git log` of the repository.

| Finding | Evidence |
|---|---|
| **Production trigger:** `almona-portfolio-forge` (`15f6ec34-8920-4686-90ca-ee5b90fc6f1d`, env `production`) source is repo `almona02/almona-portfolio-forge`, branch **`main`**, **`checkSuites: true`** (waits for CI check suites), **no `watchPatterns`** (any `main` push builds), Dockerfile `/python_backend/Dockerfile.realistic`, **no start command in the service config** | `describe-service` |
| **Main-push correlation (production):** all 15 returned deployments (`2026-11-07` → `2026-11-12`) are `main` merge commits. `e7a960f3` merged `2026-11-12T13:47:53Z`; deployment `998f6b23` created `13:47:56Z` (**3 s later**). One deployment (`09921ea`) is `SKIPPED`. The latest, `33a8c5bc` (`2026-12-02T16:53:52Z`), is `e7a960f` again with no newer `main` commit: a **manual redeploy**, not a push | `list-deployments` against `git log origin/main` (no `main` commit after `2026-11-12T13:47:53Z`) |
| **Consequence for T4:** merging #159 to `main` **will create a production Railway deployment** within seconds (after check suites), so the Option P premise "Railway is not started at T4" needs an explicit suppression control that is **not in any document yet**. The control (for example disconnecting or pausing the deploy trigger before the merge and restoring it after RO-2) is **not designed here**, would itself change production configuration, and must be rehearsed and reviewed. Until it exists, T4 and L4 conflict | inference from the two rows above; status **OPEN** |
| **Staging trigger:** `slice0-api` (`8f059e1f-6de9-43ba-a44a-d8e73bb67276`) source is branch **`feat/service-workflow-b1-planning`** pinned to `commitSha 96f1d833`, `watchPatterns: python_backend/**`, start command `uvicorn apis.main:app --host 0.0.0.0 --port 8080 --workers 1`, health path `/health` (`300 s` timeout) | `describe-service` |
| **Main-push correlation (staging):** staging deployments follow commits on its tracked branch (`96f1d83` committed `2026-11-15T16:49:16Z`, deployment `64673eff` created `16:50:33Z`, 77 s later; earlier `feat/service-slice0-security` commits `ba44a7d`, `b64ed8a`, `7f59871` likewise). **No `main` push produced a staging deployment** (`main` commits `93bd4ac4`, `e7a960f3` on `2026-11-12` have none). So a staging push to the tracked branch deploys; a `main` push does not | `list-deployments` (17) against `git log` |
| **Re-recorded staging baseline:** the live staging deployment is **`3f2e86d2-717b-42c1-891c-38668bcdd676`** (`SUCCESS`, `2026-12-02T22:08:17Z`, commit `96f1d83`, the R-1 restoration redeploy). `64673eff…` is now `REMOVED` (redeployable). The documents' "baseline `64673eff…`" is therefore stale; the rehearsal baseline is **`3f2e86d2…`** | `list-deployments` |
| **Production ingress to note for the §2.5 inventory:** the production service has a public TCP proxy (`yamanote.proxy.rlwy.net:57928 → 8000`) in addition to its domain; it serves only while a deployment runs | `describe-service` |

Candidate boot consequence for staging: booting `fbced95d` requires changing the staging service source from branch `feat/service-workflow-b1-planning` @ `96f1d833` to `release/first-pilot-rc` @ `fbced95d`, which is a **persistent service-configuration change** that must be reverted (source branch and commit pin) and re-verified in the restoration step, in addition to redeploying the baseline. No push to any branch is needed or permitted for this.

## 8. Open cutover blocker CB-1: production Railway auto-start suppression

**Status: OPEN. This is a cutover blocker, not a rehearsal item.** **Revised proposal (2026-12-03, for review, execution not requested): `FIRST_PILOT_CUTOVER_CB1_SUPPRESSION_PROPOSAL.md`** — a commit-pin hold with the four uncertainties below mapped to resolutions and a separately scoped staging test. The watch-pattern hold in §8.1 is **not accepted and not authorized for production**; it is kept below unchanged as the recorded earlier proposal. Basis is §7.2: production `almona-portfolio-forge` tracks `main`, waits for check suites, has no watch patterns, and every recent deployment was created within seconds of a `main` merge. Merging #159 at T4 would start the backend, ending L4 before SR-open and putting a privileged Storage writer in front of the smoke. No production setting is changed or tested by this section, and the mechanism below must **not** be tested through a merge.

### 8.1 Proposed mechanism: watch-pattern hold, explicit candidate deploy, exact-original restore

Rationale: Railway records a push that matches no `watchPatterns` entry as a deployment with status `SKIPPED` and builds nothing. That outcome is already visible in both histories (production `b1282cbc`, staging `0ba2cfa8`), and the listing marks the skipped staging deployment "can redeploy". It needs no new branch, no source disconnect (which would drop the service's source settings) and no change to `main`.

| Step | When | Action | Verification |
|---|---|---|---|
| H-0 | T-1 | Record the **exact original** production service source and build config (§7.2: branch `main`, `checkSuites: true`, `watchPatterns` **absent**, Dockerfile path), the live deployment ID, and a hash of the recorded config JSON. | `describe-service` JSON saved with SHA-256; observer witnesses |
| H-1 | after T0 pause and L4, **before** the T4 merge; a recorded production configuration change by the release owner | Set `build.watchPatterns` to a single path that no commit touches (for example `/.cutover-hold/**`). Apply without redeploying the running state (a config change applies on the next deployment). | `describe-service` shows exactly the hold pattern and no other difference from H-0; `list-deployments` shows no new deployment; `N5` still non-200 |
| H-2 | T4, immediately after the merge | Observe the deployment the merge produced. | Within the Railway event window (target: 2 minutes, to be fixed in rehearsal) `list-deployments` shows the merge commit with status **`SKIPPED`**; **no** `QUEUED`, `INITIALIZING`, `BUILDING`, `DEPLOYING` or `SUCCESS` deployment exists; `N5` non-200; Railway `http` and `network-flow` logs show no traffic. Any other status is the T4 rollback trigger (§7 of the Decision Sheet) and the deployment is removed at once |
| H-3 | RO-2 | Remove the hold (restore H-0 exactly), then deploy the **merge commit** explicitly by redeploying the `SKIPPED` deployment from H-2. Record the new deployment ID and its commit SHA. | new deployment `SUCCESS`; its commit SHA equals the merge commit; `describe-service` config equals H-0 byte-for-byte (watch patterns absent again) |
| H-4 | any abort before RO-2 | Remove the hold (restore H-0) and leave the service on the T-1 deployment per the rollback rows. | config equals H-0; live deployment equals the T-1 ID |

**Suppression-and-restoration verification summary.** Before: config diff against H-0 is exactly the hold. After the merge: `SKIPPED`, no running deployment. After restoration: config diff against H-0 is empty and the deployed commit is the merge commit. All three are read-only reads that the observer can repeat.

### 8.2 What is unproven (and so makes this a blocker)

1. That the Railway control plane accepts a hold pattern and **removes it again to the original "absent" state** (the original has no `watchPatterns` key; if the API can only set an empty list or a default, the restored config differs from H-0 and the "exact original" claim fails).
2. That `SKIPPED` is produced for a push whose files match no pattern when `checkSuites: true`, and that a `SKIPPED` deployment can be **redeployed to build its own commit** rather than a prior build. The production history's one `SKIPPED` deployment (`09921ea`) and the staging `SKIPPED` deployment (`cf94d79`) show the status but not why it was assigned or what a redeploy builds.
3. That the config change does not itself trigger a deployment, and that the event window in H-2 is long enough to see the outcome.
4. That check-suite waiting does not delay the decision past the point where an unwanted deployment could start (a deployment starting after H-2 passes would defeat the check).

### 8.3 Alternatives considered and not proposed

- **Disconnect the repository source:** drops branch, root directory and `checkSuites`; restoring it re-creates a service source rather than the original, and reconnecting builds immediately. Higher risk, harder to verify.
- **Change the source branch to a hold branch:** requires creating a branch in the shared repository (a push) and changes more settings than the hold pattern.
- **Rely on removal of the running deployment (L4) alone:** L4 does not stop a new deployment created by the merge. This is the failure the section exists to prevent.
- **Delay the merge until after SR-close:** moves the start of the backend after the smoke by sequence, but T4 must precede the smoke (the Vercel app and DB are validated by it), so the merge cannot move.

### 8.4 Required before CB-1 can close (none done)

(a) Spark's review of the mechanism; (b) a bounded **staging** rehearsal of H-1 to H-4 on a scratch branch tracked by a disposable staging service or by `slice0-api` with an approved test push (this needs its own authorization: the 2026-12-03 authorization forbids a test push and any production change); (c) the approver's written authorization of the production configuration change in H-1 and H-3; (d) the §2.5 inventory entry (T-1.11) pointing at H-0.

## 9. Rehearsal result record (staging, 2026-12-03)

Authorization `3d90f090` (§7); candidate = frozen RC `fbced95d9ba1bc71a9496324676501b2b46b4cf6`; staging only (Supabase `apnmoevmvihfzcnttctx`, Railway `almona-slice0-staging`); no production action, merge, test push, `P-4` or suppression experiment. The evidence packet is kept outside git by the release owner: `optionp-staging-rehearsal/OPTION_P_REHEARSAL_EVIDENCE_PACKET.md` with `MANIFEST_SHA256.txt` (SHA-256 `08b6a3d40b6f369c612faebe90ad42f1b191770d4bccc740083c25299d552da5`). That folder is preserved and was not modified for this record; follow-up work is in `optionp-followup/` with its own manifest.

**Spark's confirmation (relayed by the approver; recorded, not relabeled):** rehearsal conduct and restoration **PASS**; **X-7 FAIL**; attested boundaries preserved. The rehearsal did not produce an all-pass result.

### 9.1 Results

| Area | Result |
|---|---|
| Staging key binding before mutation; T0 install and pickup | PASS (16/16 concurrent REST writes denied `405 / 25006`, 0.40 s after NOTIFY) |
| Quiescence Q-a, Q-s, Q-h0, Q-h | PASS; Q-b FAIL-as-written, explained by F-4 |
| Storage cases | 30 records: 21 pass, 7 `pass:false`, 2 informational. **X-7: genuine FAIL.** Six first-run results were harness-invalid and are kept beside their re-runs (all pass) |
| `X-1`, `X-2`, `X-5`, `O-2` (L2a alone, L2b dropped) | PASS, RLS 403, data unchanged |
| SR-6a (S3), SR-6b (TUS) | PASS (denied) |
| Edge `U-3`, expiry, share revoke and replay | PASS |
| `service_role` canary during SR-open | Write **succeeded** (expected Option P limit, F-2); detective query caught it; ledgered cleanup removed it |
| Pre-existing `storage.objects` rows | Unchanged; permitted-change set observed empty |
| RO-1 `mode='closed'`, Q-h0 | PASS (`gate_mode='closed'`, trigger 1, policies 3) |
| Candidate boot (RO-2 to RO-4) | RC `fbced95d` booted, deployment `5ae768ba`, `SUCCESS`; per-check **statuses identical** to the baseline (overall `degraded`, `redis` degraded, `railway_services` unhealthy, **not** relabeled); volatile metrics (uptime, response times, host memory/CPU/disk, `last_check`) differ and are retained in the packet; the `redis` message text differs (F-6: "Redis URL is not configured" vs "Check degraded"); Q-h clean |
| Restoration | Source config restored with no diff; baseline build `3f2e86d2` redeployed as `1022a30d`; S1b and Q-h re-passed |
| R2 / R-6 teardown, credential retirement | PASS (Appendix A order; six fixture users logged out, passwords rotated; deposited key and secure files deleted; non-test users untouched) |

### 9.2 Findings (none waived)

| # | Finding | Disposition |
|---|---|---|
| F-1 | **X-7 FAIL:** a signed-upload token minted before PAUSE by a non-allow-listed user was redeemed during SR-open and wrote an object; neither L1 nor L2a covers redemption (and L2b is dropped at SR-open by design) | **OPEN.** `FIRST_PILOT_CUTOVER_X7_DISPOSITION.md`: cause is a design assumption; smallest correction SR-1c (no unexpired mint at SR-open), a non-DB control that narrows the claim; approver decision A/B/C requested; verification V-1 to V-5 executed (disposition §5.1), which weakens A: log completeness is not established |
| F-2 | Privileged `service_role` writes are not DB-enforced during SR-open | Documented Option P posture (§2.4); now measured; unchanged |
| F-3 | CDN staleness on plain downloads | Recorded as a smoke-procedure note: byte comparisons after overwrite or delete must use a cache-bust or object `info`; not otherwise acted on |
| F-4 | Appendix B `is_permitted_internal_ro` regex omits `postgres_exporter`'s idle `set statement_timeout` query | **OPEN, on the pre-GO-0 list** (Decision Sheet T-1 / GO-0). Recorded, not waived; Appendix B is unchanged. Disposition: a reviewed Appendix B change or a named waiver |
| F-5 | `can_read_ticket_attachment` needs a referencing non-internal message | Smoke order must create the message before the read check |
| F-6 | `redis` health message text varied between captures; statuses and details identical | Cause not established; no status change |

Durations: §2.10 (P-6 computed, **OPEN**). Not run, by scope: S2–S12 and `SB-*` smoke, L3 and S3 toggles, L2b-closed storage cases, anything on production.

### 9.3 Items that remain open

X-7 disposition (approver); **F-4 exporter-gap disposition (pre-GO-0 list)**; CB-1 (§8); P-6 and C-3 (§2.10); production-health disposition (N-2: `redis` degraded, `railway_services` unhealthy); `P-4`; Spark's compatibility finding on the prior backend; the direct-backend ticket-authorization caveat; Option P adoption itself. A.1 stays **FAILED** and A.2 **parked**. PR #160 stays draft; RC `fbced95d` stays frozen.
