# First-Pilot Cutover — Decision Amendment D-1: Storage Smoke Under `R1-F1`

**Status: DECISION REQUESTED. Nothing here is adopted, executed, or authorized.** No staging run until a decision is recorded. No production change, merge, or permission relaxation. PR #160 stays draft. Appendix A and Appendix A.1 are unchanged; **A.1 is recorded as FAILED** (§1).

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

**R-1 erratum 3 (signed download failure) has a likely cause independent of the gate.** The seeded object `ticket-attachments/a2000000-…/pub.jpg` has a `storage.objects` row but no backing bytes (`NoSuchKey`, `404` body of 98 bytes); the R-1 failure body was also 98 bytes. A signed-URL download proven on a *different* pre-existing object (`live-pub.bin`, 35 bytes, SHA-256 equal) succeeded within 60 s and was refused at 66 s. The specified `U-3` (new upload, via the Edge Function) remains unproven.

## 2. Option P (preferred, operational): L2b closed through backup and migrations; controlled Storage reopening for the smoke upload

**Sequence (changes only the lifecycle of the existing L2b trigger; no new SQL, no change to F1–F7, A.1 not used):**

| Phase | L1 REST gate | L2a policies | L2b trigger | Storage writes |
|---|---|---|---|---|
| T0 → T4 (pause, T1 recovery set, migrations) | closed | installed | **installed, `closed`** | none, including `service_role` (DB-enforced; evidenced in R-1 and the A.1 recheck: N3, N3b, N6c, N8a) |
| T5 start, after GO-4: **SR-open** (Storage reopening) | `smoke` | installed | **dropped** (`DROP TRIGGER cutover_storage_write_gate ON storage.objects`) | allow-listed users only, enforced by L2a; `service_role` **not** DB-enforced (see below) |
| T5 end (S1–S12, SB-1…SB-6 pass or fail) | per §2.4 | per §2.4 | absent (RESUME drop is `IF EXISTS`) | per R2 |
| Re-close on any smoke failure | `closed` | installed | re-`CREATE TRIGGER` (same statement as PAUSE) | none |

**Independent controls during SR-open, and what each actually enforces.**

| Writer | Control | Enforcement | Status |
|---|---|---|---|
| `anon` / `authenticated`, not allow-listed (HTTP, TUS, S3 session-token) | **L2a** `AS RESTRICTIVE` policies, evaluated by Storage's caller-claim probe before every row write (`uploader.ts:281`; the pre-upload probe runs the same check) | DB-enforced | **Not yet proven with the trigger absent.** R-1 and the recheck always had L2b installed; the Layer-2 cases X-1, X-2, X-5 and O-2 must be re-run with L2b dropped. Until then this is a source-based expectation, not evidence. |
| S3 static access keys (bypass `storage.objects` RLS) | `s3Protocol.enabled = false` **or** 0 access keys, proven immediately before SR-open (Decision Sheet §1.4, T-1.10) | control-plane, not DB | hard precondition; L2b previously also covered this |
| `service_role` via Storage API (`python_backend`, any holder of the service key) | **L4** (Railway stopped), **Edge-function inventory** (only `ticket-share-attachment` touches Storage and only calls `createSignedUrl`; `admin-users` does not), **L6** (key custody) | operational, **not DB-enforced** | residual risk during SR-open |
| `service_role`, detective | After S1–S12 and before R2: list `storage.objects` rows with `created_at`/`updated_at ≥ t_SR-open` whose `owner_id` is `NULL` or not in `smoke_allowlist`, and compare the pre-existing object-id fingerprint plus `storage_logs` write/delete requests to the observer ledger | detects, does not prevent | required for GO-5; any hit is a binding FAIL |
| Direct SQL (`postgres`) | release owner only | process | unchanged |

**Claim allowed under Option P.** During T0→T4 all Storage writes, including service-role writes, are blocked by the DB. During SR-open, anon/authenticated non-smoke writes are blocked by L2a (once proven, above); **service-role writers are controlled by L4/L6/inventory and audited, not blocked by the DB.** Allow-list isolation is **not** claimed for service-role writers.

**Rollback and data-consistency consequences.**

1. **Recovery set stays valid.** Storage is DB-closed at T1 (Decision Sheet §4 steps 3-5), so the `storage.objects` ↔ Storage consistency check and Q-c/Q-d are taken in a frozen state. SR-open starts after migrations, so no backup is taken across it.
2. **Divergence after SR-open is bounded to smoke objects.** Every smoke object is named `PILOT-…` and recorded by the observer in a ledger (bucket, path, version, SHA-256). A DB restore from the T1 set removes the rows; backing bytes remain unreachable orphans and are recorded in the rollback record (file-byte recovery is the existing Decision Sheet scope bound).
3. **Cleanup needs a ledgered exception.** `ticket-attachments` has no user `DELETE` policy, so the S4a object can only be removed by a release-owner `service_role` Storage `DELETE` inside the SR-open window, before re-close or R2. That one call is a recorded exception to L6, not a silent one. `machine-photos` smoke objects are removed by their allow-listed owner.
4. **Re-close is idempotent** (re-create the trigger in `closed`). Delete or ledger any smoke objects **before** re-closing, because in closed mode deletes are refused.
5. **Failed upload leaves no row:** observed in the recheck (`ObjectAdminDelete … COMPLETED`, 0 rows, 0 multipart).
6. **Time bound.** SR-open lasts only T5 (W+85 → W+125) and ends by `T_rollback_latest` per Decision Sheet §4.1.
7. **Share/ticket evidence rows from the Edge path persist** and are not deleted (§4, note N-1).

**What Option P still has to prove on staging before adoption (one bounded rehearsal, not authorized by this amendment):** closed-mode N3/N6c/N8a (already passing); with L2b dropped: U-1, U-2, U-4, O-1…O-3, D-1…D-3, X-1, X-2, X-5, X-7, F-1, F-2, the Edge-function `U-3`, and one deliberate staging-only `service_role` canary upload showing the detective query catches it (`owner_id IS NULL`), then ledgered removal.

## 3. A.2 alternative: owner/allow-list-based finalization

**Where `owner_id` comes from (Storage v1.100.1).**

| Path | `owner_id` source | Can a service-key holder set an allowed owner? |
|---|---|---|
| HTTP upload, upsert, overwrite | `request.owner` = verified JWT `sub` (`jwt.ts:57`) | No: the service key has no `sub`, so `owner_id` is `NULL`. An overwrite writes `owner_id = EXCLUDED.owner_id` (`pg.ts` upsert), i.e. `NULL`; it does not preserve the prior owner. |
| Signed upload URL | `owner` embedded by whoever called `getSignedUploadURL` (`getSignedUploadURL.ts:72`); redeemed by any holder | A service-key signer embeds none. A token signed by an allow-listed user carries that user; redemption is still gated by the redeemer's caller probe. (Redeemed by anon or a non-allow-listed user: expected refused, not tested in the recheck; X-7 tested the reverse.) |
| TUS / S3 session token | caller `sub` stored on the upload record / session | No (same reason) |
| S3 static access keys | claims stored with the key (`signature-v4.ts:215-231`) | Depends on the key; staging has 0 keys; control is key absence |
| Anyone holding the project JWT secret/JWKS | can mint any `sub` | **Yes**; this is impersonation of that user and also defeats the caller branch under every design |
| Direct SQL as `supabase_storage_admin` | writer-chosen | Platform-only credential |

**Insert/upsert/overwrite behavior seen by the trigger.** Each upload produces two trigger firings: the caller probe (`asCaller`, rolled back) and the final write (service-key claims, `INSERT … ON CONFLICT DO UPDATE`). On conflict, `BEFORE INSERT` fires and then `BEFORE UPDATE` (F7 then compares old and new owner). A.2 would admit the final write when `owner_id` is allow-listed and `sub` is absent, which **relaxes F5**.

**Finding.**

- At the trigger, session and claims are **identical** for Storage's finalization and for a service-key write. A trigger that decides by session/claims **cannot** meet the original guarantee (admit allow-listed finalization, block service-role writes). That is the A.1 design and it failed for this reason.
- `owner_id` separates them only because Storage v1.100.1 sets it from the verified `sub` and a service key has none. The trigger cannot verify that provenance: `owner_id` is a column the writing process chooses. The guarantee would therefore be a **conditional inference about hosted Storage internals**, pinned to one version that Supabase upgrades on its own schedule, plus secret custody.
- Verification cost: new SQL, a Layer-1 extension, a Layer-2 rerun, review, and an explicit approval to relax F5. None is authorized.

## 4. Recommendation

**Adopt Option P as the smallest defensible path.** It adds no SQL and relaxes no guard (F1–F7 and A.1 stay as recorded). It keeps the strong DB-level block exactly where backup and migrations need it, and it states plainly that during the short reopening phase service-role writers are controlled operationally and audited, not blocked. A.2 is **parked, not rejected**: it buys a DB-level service-role block during SR-open only by trusting unverifiable Storage internals, and it needs a full new review cycle.

Decisions requested:

1. Option P, A.2, or neither.
2. If P: authorize one bounded staging rehearsal limited to §2 "must prove" (no production, no merge).
3. Keep Appendix A unchanged until the P rehearsal passes; fold P into the Decision Sheet (§2.1 W3/W5, §2.4 R1) only afterward.

### Operational notes carried with this amendment

**N-1: Audit rows are evidence to retain; the Edge Function path is required.** `U-3` must run through `ticket-share-attachment` (RPC `record_ticket_share_attachment_access`, then a 60 s signed URL, then the byte-equal download and post-expiry refusal). Skipping it in the A.1 recheck because it writes immutable `ticket_share_access_events` rows was wrong; the recheck's `U-3` is recorded as incomplete for that reason. Rule for the next rehearsal: append-only rows (`ticket_share_access_events`, `service_workflow_audit`, and the fixture ticket/share they reference) are listed by ID in the manifest, labeled `REHEARSAL-`, **retained**, and excluded from the "exact cleanup equals baseline" comparison, which becomes "baseline plus enumerated retained evidence rows". The retained share must be revoked/expired through the application's own path so it cannot be replayed.

**N-2: Backend health, recorded exactly (read-only `GET /health` on `slice0-api`, 2026-12-03T15:14:44Z).** This is **not cleared** as a release-health requirement; "unchanged from before" is not a pass.

| Check | Status | Detail |
|---|---|---|
| Overall | `degraded` | `5` checks: `3` healthy, `1` degraded, `1` unhealthy; `critical_failures = 0` |
| `database` (critical) | healthy | 10/10 connections, error rate 0 |
| `redis` | **degraded** | "Redis URL is not configured" |
| `external_services` | healthy | `supabase` healthy; `sendgrid` and `twilio` `not_configured` |
| `system_resources` | healthy | memory 37.7%, CPU 14%, disk 39.5% |
| `railway_services` | **unhealthy** | `DATABASE_URL`, `REDIS_URL`, `RESEND_API_KEY` not configured; `critical_services_configured` 0 of 1; `railway_postgresql` false, `redis` false, `supabase` true (`primary_database = supabase`); email provider `none` |

`railway_services` is reported with `critical: false`, so the endpoint's `critical_failures = 0` hides an unhealthy sub-check whose own detail says the one critical Railway service is not configured. Required before any release-health claim: either fix and re-read to a stated target, or a named approver waiver per check (`redis`, `railway_services`) with its rationale. Earlier reports that summarized this as "degraded (redis, railway_services)" understated `railway_services`. Production health was not read.

## 5. Out of scope

Production, merge, un-drafting PR #160, new staging runs, `P-4`, S3 toggles, `L3`/`L4` cycles, any widening of A.1 or Appendix A.
