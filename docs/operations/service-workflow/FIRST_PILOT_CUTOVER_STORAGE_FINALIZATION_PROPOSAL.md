# First-Pilot Cutover — Proposed Appendix A.1: Storage Finalization in `smoke` Mode

**Status: A.1 FAILED the bounded staging Layer-2 recheck (2026-12-03; §9). It is NOT adoptable and stays on record as failed.** It was accepted for that recheck only (§8); NOT adopted into Appendix A; NOT production adoption; NOT merge approval. Next step is a decision, not a retry: [`FIRST_PILOT_CUTOVER_STORAGE_SMOKE_DECISION_AMENDMENT.md`](./FIRST_PILOT_CUTOVER_STORAGE_SMOKE_DECISION_AMENDMENT.md). Appendix A of [`FIRST_PILOT_CUTOVER_DECISION_SHEET.md`](./FIRST_PILOT_CUTOVER_DECISION_SHEET.md) is unchanged. PR #160 stays draft.

**Correction commit: `df7c49d3`** (`docs(service): propose Appendix A.1 storage finalization correction`) — the A.1 SQL accepted for the recheck is the fenced SQL block in §3.1 at that commit. Later commits on this branch change prose only; the A.1 block must stay byte-identical to `df7c49d3`. The four commits below it (`3aedc306`, `1e59d2d3`, `15c9cf62`, `a9c00b3c`) are earlier cutover-review documents carried as review context; no history was rewritten.

**Base:** `docs/first-pilot-cutover-review` @ `a9c00b3c`. **Staging project (evidence source):** `apnmoevmvihfzcnttctx`. **Evidence set:** `r1-staging-completion/` (retained by the release owner outside git; SHA-256 below).

## 1. Finding `R1-F1` — `SMOKE_UPLOAD_FAILURE`

In the bounded staging R-1 completion run, **Appendix A as written blocks every Storage upload in `mode = 'smoke'`, including uploads by allow-listed users.** The `R1_COMPLETION_RUN_FINISHED` token records that the run completed, not that every smoke check passed. Smoke check **S4a (Storage upload) FAILED**.

| Item | Observed (raw evidence) |
|---|---|
| Request | `STG-CUST-1` (allow-listed) `POST /object/ticket-attachments/{ticket}/REHEARSAL-S4.txt`, `mode = 'smoke'` → HTTP `400` (Storage `503 DatabaseReadOnly`) |
| Failing statement | `INSERT INTO storage.objects (name, bucket_id, owner, owner_id, metadata, user_metadata, version, is_delete_marker, is_versioned) … ON CONFLICT (bucket_id, name COLLATE "C") WHERE archived_at IS NULL DO UPDATE SET …` |
| Session | `user_name = supabase_storage_admin`, `application_name = Supabase Storage API 1.100.1`, loopback pooled connection |
| Error | SQLSTATE `25006`, `ALMONA maintenance: storage writes are paused`, context `cutover_ops.storage_write_gate_fn() line 6 at RAISE` (i.e. `smoke_actor_allowed()` returned `false`) |
| Cleanup | Storage logged `[ObjectAdminDelete] … REHEARSAL-S4.txt - COMPLETED` 129 ms later; no `storage.objects` row remained |
| Knock-on | `ticket-share-attachment` could not sign the never-created object (`/object/sign/…` `400`) |

**Mechanism.** Storage 1.100.1 uploads in two phases. (1) A permission probe (`CreateObject` / `UpsertObjectProbe`) runs under the caller's role and JWT claims and is rolled back; the gate correctly admits an allow-listed caller here. (2) After the bytes reach S3, `writeCurrentVersion` (`queryName: UpsertObject`) performs the real row write on an internal connection. `smoke_actor_allowed()` evaluates false there. The log establishes that the session user is `supabase_storage_admin` and that the gate returned false; that the caller's claims are *absent* (rather than carrying a non-`authenticated` role) is an inference and is treated as unknown by this proposal (§3.3, §5).

**Impact.** L2b (the `storage.objects` trigger) cannot be adopted as written for R1: either smoke-mode Storage writes fail for everyone (S4a, S5 against newly uploaded objects, S7–S9 photo flows), or L2b is dropped and W5 relies on L4 + L6 only. Closed mode is **not** affected: all closed-mode probes (N3, N3b, N6c) behaved as pinned.

**Evidence integrity and errata.** The R-1 evidence files are preserved unmodified. Errata live in addenda with their own manifests (`R1_ADDENDUM_01_SMOKE_UPLOAD_FAILURE.md`; `R1_ADDENDUM_02_ERRATA_FOLD_IN.md`). The original narrative is corrected as follows:

1. **Check R-1.B was ACCEPTED.** `CREATE TRIGGER cutover_storage_write_gate … ON storage.objects` succeeded under hosted `supautils` and enforced in closed mode. Decision Sheet §1 still says "unverified"; that sentence is stale (§7.3).
2. **Request-pickup bounds were 7.37 s (pause) and 3.91 s (resume), measured from `NOTIFY`** to the end of the first all-expected 16-request sweep (`21:55:36.160Z → 21:55:43.526Z`; `22:07:54.689Z → 22:07:58.601Z`). The `116 ms` / `83 ms` figures in the original narrative are the PostgREST `Config reloaded` log offsets, not request-level pickup, and must not be quoted as the pickup bound.
3. **The signed download FAILED in R-1.** `ticket-share-attachment` returned `200 { url, expires_in: 60 }`, but fetching that URL returned HTTP `400` (98 bytes) against a pre-existing seeded object. R-1 therefore did **not** demonstrate a signed URL that downloads bytes; URL creation alone is not evidence.
4. **`SB-3` held through RLS, not the pinned trigger.** `PATCH profiles role=admin` returned `200` with `0` rows. `public.profiles` has no `UPDATE` policy for `authenticated` (staging `pg_policies`: only `INSERT`/`SELECT`), so RLS default-deny removed the row from scope before `protect_profile_privileges` could fire. `STG-CUST-1` remained `customer`. The control held; the pinned mechanism was not the one exercised.
5. The claim-less finalization session was an inference (§1 mechanism).

| Evidence file | SHA-256 |
|---|---|
| `MANIFEST.json` (original, 30 files) | LF-normalized: `81a82af8c7ebc7177fc9f3cddd1d58f14d302a4ebccb57022d5dfa7b26b16f94`; on-disk (CRLF) bytes: `2957532dee351bd8651f98661bfdcac022437861f17d7fc5138cbf6b3c03fb1d`. Correction: the value first recorded here was the LF-normalized hash; the Windows working-directory file has CRLF line endings. Same content, different newline encoding; the manifest never contains its own hash. See `MANIFEST_CORRECTION_01.json` in the evidence handoff. |
| `R1_COMPLETION_EVIDENCE.md` | `01f44aeff3c9bdbb285a290987c1b62a1f57bdecdeb1a2645e2652c59492f78e` |
| `smoke_phase1_sb1_sb5.json` | `f5efbd1078bb150e4d1f09f4da8c0875cb23e67f0b76da456f3f0c91780e9224` |
| `smoke_s5b_end_to_end.json` | `89981f07f428d6914f27f4fb45d40b155afd2c1098b62ba3776f5b11fc511269` |
| `R1_ADDENDUM_01_SMOKE_UPLOAD_FAILURE.md` (new) | `3d2b931020f57b319dd5e85c3ed0e1d50a1f4cc4375ad22740050b49de7abd93` |
| `R1_ADDENDUM_02_ERRATA_FOLD_IN.md` (new) | `f2c5cc6bcab897fa010712f6380531ffb6df5dc81093f44e5a2f28ed96f49b31` |
| `r1_s4a_failure_logs_raw.json` (new, read-only log capture) | `effb1f25c067511843b34b1f5c732eed4df086e63e0e46489d2af36d29f27222` |

## 2. Design constraints

1. Do **not** exempt `supabase_storage_admin` wholesale. Its writes stay blocked unless every condition in §3.2 holds.
2. Closed mode is byte-for-byte unchanged in behaviour: the new branch is unreachable while `write_gate.mode = 'closed'`.
3. No new objects outside `cutover_ops`; no new DDL on `storage.objects`. The correction replaces one function body and adds one helper function, so the trigger already proven accepted by `supautils` (Check R-1.B) is not re-created.
4. `service_role`, `anon`, non-allow-listed users, cross-tenant paths, and `DELETE` through the internal path remain blocked.
5. Teardown (`RESUME`) is unchanged; the helper dies with `DROP SCHEMA cutover_ops CASCADE`.

## 3. Proposed correction

### 3.1 SQL (Appendix A.1)

Integration: in the Appendix A `PAUSE` block, replace the L2b function (`cutover_ops.storage_write_gate_fn()`) with this block. Everything else in Appendix A — `write_gate`, `smoke_allowlist`, `smoke_actor_allowed()`, `rest_write_gate()`, the three `AS RESTRICTIVE` policies, the trigger, `ALTER ROLE authenticator …`, `RESUME` — is unchanged. Because the function is `CREATE OR REPLACE`, the same block can also be applied in place to an already-paused database without touching the trigger.

```sql
-- A1-BEGIN
CREATE OR REPLACE FUNCTION cutover_ops.storage_finalization_allowed(
  p_op text, p_old_owner_id text, p_new_owner_id text
) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_claims jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  v_role   text  := coalesce(v_claims ->> 'role', '');
  v_sub    text  := nullif(v_claims ->> 'sub', '');
BEGIN
  IF p_op NOT IN ('INSERT', 'UPDATE') THEN RETURN false; END IF;             -- never DELETE
  IF session_user <> 'supabase_storage_admin' THEN RETURN false; END IF;     -- Storage's own connection only
  IF NOT EXISTS (SELECT 1 FROM cutover_ops.write_gate WHERE mode = 'smoke') THEN RETURN false; END IF;
  IF v_role IN ('service_role', 'anon') THEN RETURN false; END IF;           -- explicit deny, even with an owner
  IF p_new_owner_id IS NULL OR p_new_owner_id = '' THEN RETURN false; END IF; -- service_role writes carry no owner
  IF v_sub IS NOT NULL AND v_sub <> p_new_owner_id THEN RETURN false; END IF; -- claimed identity must equal owner
  IF NOT EXISTS (SELECT 1 FROM cutover_ops.smoke_allowlist
                  WHERE user_id::text = lower(p_new_owner_id)) THEN RETURN false; END IF;
  IF p_op = 'UPDATE' AND p_old_owner_id IS DISTINCT FROM p_new_owner_id THEN RETURN false; END IF; -- no cross-owner overwrite
  RETURN true;
EXCEPTION WHEN others THEN
  RETURN false;                                                                -- malformed claims etc. fail closed
END
$$;

CREATE OR REPLACE FUNCTION cutover_ops.storage_write_gate_fn() RETURNS trigger
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF cutover_ops.smoke_actor_allowed() THEN                                    -- unchanged: caller-claim path
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'INSERT' AND cutover_ops.storage_finalization_allowed('INSERT', NULL, NEW.owner_id) THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND cutover_ops.storage_finalization_allowed('UPDATE', OLD.owner_id, NEW.owner_id) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'ALMONA maintenance: storage writes are paused' USING ERRCODE = '25006',
    DETAIL = format('op=%s session_user=%s current_user=%s claims_role=%s sub_present=%s',
      TG_OP, session_user, current_user,
      coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '-'),
      (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub') IS NOT NULL);
END
$$;

REVOKE ALL ON FUNCTION cutover_ops.storage_finalization_allowed(text, text, text) FROM PUBLIC;
-- A1-END
```

The denial message and SQLSTATE are unchanged (Storage still maps them to `503 DatabaseReadOnly`). The new `DETAIL` carries only role names and a boolean — no user IDs or tokens — so the first rehearsal run records the real finalization session shape in `postgres_logs` instead of leaving it as an inference.

### 3.2 When Storage's claim-less finalization is admitted

A `supabase_storage_admin` write to `storage.objects` is admitted **only if all** hold:

| # | Condition | Blocks |
|---|---|---|
| F1 | `write_gate.mode = 'smoke'` | all of closed mode, including `W5` |
| F2 | `session_user = 'supabase_storage_admin'` (preserved through `SECURITY DEFINER`) | `postgres`, `supabase_admin`, dashboard SQL, any other role |
| F3 | `TG_OP` is `INSERT` or `UPDATE` | internal `DELETE` |
| F4 | `NEW.owner_id` is non-null and is in `smoke_allowlist` | `service_role` (writes carry no owner), non-allow-listed users, anon |
| F5 | JWT role, if present, is not `service_role` or `anon` | a `service_role`-scoped session even if an owner were set |
| F6 | JWT `sub`, if present, equals `NEW.owner_id` | identity/owner mismatch |
| F7 | On `UPDATE`: `OLD.owner_id IS NOT DISTINCT FROM NEW.owner_id` | overwriting or taking over another owner's object |

`owner_id` is set by Storage from the authenticated caller's JWT `sub` after the probe has already evaluated the bucket policy under that caller's real claims. The gate does not re-derive bucket policy (duplicating `can_insert_ticket_attachment` and the folder rules would drift); it verifies that the internal write belongs to an allow-listed owner and cannot change ownership.

### 3.3 Why this is not a blanket exemption

- A `service_role` Storage call fails at the permission probe (`smoke_actor_allowed()` is false for `service_role`; observed in closed mode as N6c) and, independently, would fail F4 at finalization because its INSERT has no `owner_id`.
- A non-allow-listed user fails at the probe (L2a + trigger caller-claim path; observed as SB-6) and, independently, fails F4.
- A cross-tenant path is denied by the unchanged permissive bucket policy at the probe (observed as SB-5); a cross-owner overwrite additionally fails F7.
- Toggling `mode` back to `closed`, or deleting the user from `smoke_allowlist`, takes effect on the very next finalization (F1/F4 are evaluated per row).
- `DELETE` always requires the caller-claim path; the correction adds no internal delete path.

## 4. Control matrix after correction

| Actor / action in `smoke` mode | Probe (caller claims) | Finalization (internal) | Result |
|---|---|---|---|
| Allow-listed user uploads own-policy path | admitted | F1–F7 hold | **completes** |
| Allow-listed user overwrites own object (`upsert: true`, the app default) | admitted by bucket policy | F7 holds | **completes** |
| Allow-listed user, path outside own bucket-policy scope (cross-tenant) | **denied** (RLS) | not reached | blocked |
| Allow-listed user overwrites another owner's object | denied by bucket UPDATE policy | F7 fails if reached | blocked |
| Non-allow-listed `authenticated` user | **denied** | F4 fails if reached | blocked |
| `anon` | **denied** | F4/F5 fail if reached | blocked |
| `service_role` Storage upload / signed-upload | **denied** | F4/F5 fail if reached | blocked |
| Internal `DELETE` by `supabase_storage_admin` | n/a | F3 fails | blocked |
| User `DELETE` | caller-claim path + bucket policy | n/a | allowed only for allow-listed owner of a policy-deletable object |
| Any of the above in `closed` mode | denied | F1 fails | blocked (unchanged) |

## 5. Assumptions and residual risk (stated, not hidden)

1. **Finalization session shape is unverified.** F2/F4–F7 are written to hold whether finalization carries no claims, an internal-role claim, or the caller's claims; they fail closed if it carries `service_role`/`anon`. The `DETAIL` in §3.1 records the real shape on the first run; if it shows an unexpected role the correction fails closed and is revised, not widened.
2. **Delete runs under caller claims.** Evidence: closed-mode N3b `DELETE` was refused by RLS (`403 AccessDenied`), which only happens for a caller-claim session. Test `D1` confirms this in smoke mode.
3. **Owner trust.** F4 trusts `NEW.owner_id` as set by Storage from the caller's JWT. A Storage defect that sets `owner_id` wrongly is outside this gate; SB-5-style API tests (§6, group X) exercise the real service.
4. **Signed-upload tokens and resumable (TUS).** The app uses neither (`src/` has no `createSignedUploadUrl`/TUS usage; it uses `upload(..., { upsert: true })`). Tokens minted before PAUSE and redeemed in `smoke` still need F4; test `X7` covers it. S3-protocol access remains out of scope and is checked off by R-0.3.
5. **S3 backend orphans are evidenced by logs, not enumerated.** Storage exposes no backend listing; the check is `storage.objects` row count plus the `[ObjectAdminDelete] … COMPLETED` log for the exact path plus a `404` on download.
6. **Impersonation of allow-listed users via the Auth admin API** (a `service_role` key holder can mint a session for any user) bypasses every API-layer gate equally, REST included; this is the existing L6 key-custody control, not a regression.
7. Overwrites of legacy objects whose `owner_id` is `NULL` fail F7 in smoke. Staging has none (`owner_id IS NULL` count `0`); R1 smoke uses objects created inside the window. Production must confirm this count at P-2 before relying on overwrite smoke.
8. **Bucket policies are broader than "own folder" in two buckets.** Staging `pg_policies` (read-only check) shows `service-visit-photos-upload` (any `authenticated`, no folder rule) and `used-machine-images-open-upload` (`anon` + `authenticated`). In `smoke`, an allow-listed user can therefore create new objects anywhere in those buckets — unchanged intended policy, and `anon` stays blocked by L2a/F4. Neither bucket has an UPDATE or DELETE policy, so cross-owner overwrite/delete there is refused at the probe. The own-folder buckets (`machine-photos`, `profile-thumbnails`, `yilmaz-export-artifacts`) have UPDATE policies scoped to the owner's folder, which is why F7 cannot reject a policy-permitted overwrite today.
9. **The existing caller-claim branch does not bind `owner_id` to the caller's `sub`** (baseline Appendix A behaviour, found while writing tests): an allow-listed caller's own insert is admitted by `smoke_actor_allowed()` whatever `owner_id` it carries. Storage sets `owner_id` itself, and bucket policy decides path access, so this is not a new exposure; A.1 does not change it.
10. A malformed `request.jwt.claims` makes the gate error (SQLSTATE `22P02`) instead of denying with `25006` — still a refusal, nothing is written, and PostgREST/Storage always set valid JSON.

## 6. Test plan

Two layers. **Layer 1 (logic) has been executed locally** on a throwaway embedded PostgreSQL (PGlite) against the exact SQL in this document and the exact Appendix A text from the Decision Sheet. It proves the predicate and trigger semantics, **not** Storage's behaviour. **Layer 2 (service) is specified here and not executed**; it runs only in a later, separately authorized staging rehearsal.

### 6.1 Layer 1 — SQL logic (executed locally)

Harness: `scripts/ops/first-pilot-storage-gate/run-gate-logic-tests.mjs` (extracts Appendix A and A.1 from the docs; stub `auth`/`storage` schemas; roles `anon`, `authenticated`, `service_role`, `authenticator`, `supabase_storage_admin`).

Run: `node scripts/ops/first-pilot-storage-gate/run-gate-logic-tests.mjs` (writes `.artifacts/storage-finalization-gate/results.json`).

Phases: **(B)** baseline Appendix A reproduces `R1-F1`; **(A)** A.1 hot-swapped onto a paused DB; **(I)** A.1 integrated at install time per §3.1; **(T)** `RESUME` teardown.

Result (local run, `pglite@0.5.10`, PostgreSQL 17 engine): **101 / 101 assertions passed** — B 3/3, A 46/46, I 45/45, T 7/7.

| Phase | What it proves |
|---|---|
| B | `R1-F1` is reproduced with the **unmodified** Appendix A: a finalization-shaped `INSERT … ON CONFLICT DO UPDATE` by `supabase_storage_admin` for an allow-listed owner is refused `25006` in `smoke` (no claims, and with an internal-role claim); the caller-claim insert still passes |
| A / I | Closed mode unchanged (finalization, caller-claim insert, internal delete, `service_role` all refused). In `smoke`: finalization **completes** for an allow-listed owner (insert, own-object overwrite) under no claims, an internal-role claim, a `postgres`-role claim, and the owner's own `sub`; refused for non-allow-listed owner, NULL/empty owner, `service_role`/`anon` role claims, `sub ≠ owner`, cross-owner overwrite, owner transfer, non-`supabase_storage_admin` sessions, and internal `DELETE`; caller-claim `DELETE` works only for the allow-listed owner of a policy-deletable object (0 rows otherwise); revoking the allow-list entry or flipping back to `closed` takes effect on the next row; blocked cases create no rows; denial `DETAIL` contains no UUIDs. A = A.1 hot-swapped onto a paused DB (trigger count stays 1); I = A.1 substituted into Appendix A at install time (§3.1) |
| T | After the unchanged `RESUME` text: `cutover_ops` absent, no gate trigger, no `cutover_write_gate_%` policy, none of the four gate functions in any schema, no `pgrst.db_pre_request` on `authenticator`, and ungated writes succeed |

Guard sensitivity (`--mutate=F1…F7` removes one guard from A.1 and the suite must fail): F1, F2, F3, F4 (allow-list lookup), F5, F6 and F7 are each detected. The separate NULL/empty-owner check in F4 is **intentionally redundant** with the allow-list lookup (a NULL owner can never match) and is not independently detectable; it is kept as an explicit, readable guard.

Limits of this layer: stub `storage.objects` with the staging bucket-policy shapes for `machine-photos` and `ticket-attachments` only; no Storage service, S3, Edge Function, PostgREST, or hosted `supautils`. It cannot show what claims Storage actually sets during finalization — that is why A.1 is written to hold for the plausible shapes and fail closed otherwise.

### 6.2 Layer 2 — Storage service (specified; run only in the later authorized staging rehearsal)

Fixtures: three allow-listed `STG-*` users (`U1`, `U2`, `U4` technician) and one non-allow-listed customer (`U3`); all objects named `REHEARSAL-A1-*`. Capture for each case: HTTP status/body, `storage.objects` row before/after, `postgres_logs` SQLSTATE + the new `DETAIL`, `storage_logs` `ObjectAdminDelete`.

| ID | Case | Expected |
|---|---|---|
| **U-1** | `U1` uploads `REHEARSAL-A1-U1.txt` to `ticket-attachments/{own ticket}/` | `200`; one row, `owner_id = U1`; **no `25006`** |
| **U-2** | `U1` downloads it via `/object/authenticated/…` | `200`; SHA-256 equals uploaded bytes |
| **U-3** | `ticket-share-attachment` signs it (`service_role` RPC allowed by `v_path`) and the signed URL is fetched within 60 s | Edge `200 expires_in=60`; **download `200`, bytes equal** (closes the R-1 S5b gap); after 60 s a second fetch is refused |
| **U-4** | `U1` uploads to `machine-photos/{U1}/…` (app path, `upsert: true`) | `200`; row created |
| **O-1** | `U1` overwrites own `machine-photos/{U1}/…` object (`upsert: true`) | `200`; `version` changes; new bytes download; `owner_id` still `U1` |
| **O-2** | `U2` overwrites `U1`'s `machine-photos/{U1}/…` object | denied (`403`/`400`); `version` and bytes unchanged (hash equal to pre-attempt) |
| **O-3** | `U1` overwrites a `ticket-attachments` object (no UPDATE policy) | denied; bytes unchanged |
| **D-1** | `U1` deletes own `machine-photos/{U1}/…` object | `200`; row gone; download `404`; `ObjectAdminDelete` logged; **no `25006` in this window** (proves delete is caller-claim) |
| **D-2** | `U2` deletes `U1`'s object | refused / 0 deleted; object intact |
| **D-3** | `U1` deletes a `ticket-attachments` object (no DELETE policy) | refused; object intact |
| **X-1** | `U3` (non-allow-listed) upload | `400/503 DatabaseReadOnly`; `0` rows; `ObjectAdminDelete` not required (probe denial) |
| **X-2** | `U1` upload into `U2`'s ticket path / `machine-photos/{U2}/…` | `403`; `0` rows (SB-5) |
| **X-3** | `service_role` upload to `ticket-attachments` and `profile-thumbnails` | blocked at probe; `0` rows (N6c in `smoke`) |
| **X-4** | `service_role` `createSignedUploadUrl` | blocked; no token |
| **X-5** | anon upload to `used-machine-images` (permissive anon upload policy) | blocked; `0` rows |
| **X-6** | Direct SQL as `postgres` `INSERT`/`DELETE` on `storage.objects` | `25006` (F2), counts unchanged |
| **X-7** | Signed-upload token minted before PAUSE for a non-allow-listed user, redeemed in `smoke` | blocked at finalization (F4); `0` rows |
| **F-1 (no orphan)** | Upload with a body stream paused mid-transfer; `U1` removed from `smoke_allowlist` during the pause; then body completes | upload fails; `0` rows; `ObjectAdminDelete … COMPLETED` for the path; download `404` |
| **F-2 (no orphan, overwrite)** | Same, as an overwrite of an existing own object | upload fails; original row/`version`/bytes intact; the new version's S3 object deleted (log) |
| **M-1 (closed again)** | After a successful U-1, set `mode = 'closed'`, repeat U-1 with a new name | `400/503`; `0` new rows |
| **L-1 (read paths)** | list / info / `sign` / download in `smoke` | no `25006` anywhere in the window (internal housekeeping UPDATEs are not silently blocked) |

Pass rule: every row above matches; **any `25006` on an allowed case, or any row/object created by a blocked case, fails the rehearsal**. F-1/F-2 are the only cases that exercise a post-probe finalization denial; the R-1 `S4a` run already demonstrates that Storage's own cleanup leaves no row or backend object in that situation, and F-1/F-2 re-prove it with the correction installed.

### 6.3 Complete removal of temporary controls

A.1 adds nothing that survives `RESUME`:

- Objects: only two functions inside `cutover_ops`; no triggers, policies, tables or roles outside it. `RESUME` is unchanged and ends with `DROP SCHEMA cutover_ops CASCADE`, which removes both.
- Layer 1 phase **T** asserts after `RESUME`: schema `cutover_ops` absent; zero `cutover_storage_write_gate` triggers; zero `cutover_write_gate_%` policies on `storage.objects`; neither function present in any schema; `authenticator` has no `pgrst.db_pre_request`; an ungated finalization-shaped INSERT succeeds.
- Layer 2 repeats the same catalog checks on staging after the correction rehearsal, plus: `smoke_allowlist` gone with the schema; all `REHEARSAL-A1-*` objects deleted via the Storage API (rows and backend objects, verified by `404`); staging fixture passwords rotated and sessions revoked as in R-1; `slice0-api` health `200`; retained `SLICE0-*` fixtures and scheduler settings (`enabled = false`) unchanged.

## 7. Decisions requested (original)

1. Accept or reject A.1 as the L2b correction for R1 (alternative: drop L2b and rely on L4 + L6 for W5, which gives up the DB-layer proof for W5).
2. If accepted, authorize one bounded staging re-rehearsal limited to §6.2, then a Decision Sheet edit that folds §3.1 into Appendix A and the §6.2 cases into the rehearsal package.
3. Unrelated to this correction but surfaced by R-1: Decision Sheet §1 still describes Check R-1.B as unverified, whereas R-1 recorded it as **ACCEPTED** (trigger created and enforcing in closed mode).

## 8. Review disposition and bounded recheck scope

**Disposition:** decisions 1–2 above were answered: A.1 at `df7c49d3`, as reviewed by Spark, is **accepted for one bounded staging recheck only**. It is not adopted into Appendix A, not production adoption, and not merge approval; the Decision Sheet edit in decision 2 remains **pending** the recheck result. Decision 3 is carried as erratum 1 (§1).

**Recheck scope (exactly):**

1. Install `PAUSE` with A.1 (§3.1 integration) on staging `apnmoevmvihfzcnttctx`, then `NOTIFY pgrst`.
2. Closed-mode spot checks `N3`, `N6c`, `N8a` only.
3. Layer-2 cases of §6.2: upload, overwrite, delete, unauthorized / cross-tenant / `service_role` / anon, failure-cleanup, allow-list and mode-change.
4. Prove a signed URL **downloads the expected bytes within its validity period** (and is refused after it); URL creation alone does not pass `U-3`.
5. `R-6` restoration and exact `REHEARSAL-*` fixture cleanup, on success **or** failure.

**Diagnostics:** capture the actual finalization claim shape from the sanitized denial `DETAIL` (§3.1) and, on success, from a matching sanitized observation; no user IDs, tokens, or keys are recorded.

**Stop rule:** if A.1 fails any case, the run is **not** retried with a wider rule. No exemption is broadened, F1–F7 are not relaxed, and the result is reported as a failure of A.1.

**Out of scope:** full R-1 repeat, new Appendix B `Q` pair, `L3` (signups) or `L4` (Railway) cycle, S3 protocol toggle, `P-4`, any production change, merge, or un-drafting PR #160.

## 9. Result of the bounded recheck: A.1 FAILED

Run on staging `apnmoevmvihfzcnttctx`, 2026-12-03, under the stop rule above (nothing widened, F1–F7 unchanged, staging restored exactly).

| Case group | Result |
|---|---|
| Install, closed-mode `N3` / `N6c` / `N8a` | pass |
| Allow-listed upload, upsert, overwrite (`U-1`, `U-4`, `O-1`) | **fail**: `400 / 503 DatabaseReadOnly` |
| Unauthorized, cross-tenant, `service_role`, anon, direct SQL, pre-PAUSE token (`X-1`…`X-7`) | pass |
| `D-1`, `F-1`, `F-2`, `M-1`; `O-2`, `O-3`, `D-2`, `D-3` | not executed / invalid as proof (precondition object never created) |
| Signed URL | bytes equal and refusal after expiry shown on a pre-existing object only; the specified `U-3` through the Edge Function is **not** proven |

**Actual finalization claim shape (sanitized `DETAIL`):** `op=INSERT session_user=supabase_storage_admin current_user=postgres claims_role=service_role sub_present=f`. F5 refuses `service_role`, so Storage's own finalization is refused. A direct `service_role` upload presents the same `DETAIL`; a claims/session-based trigger cannot separate them. Analysis and the decision request: [`FIRST_PILOT_CUTOVER_STORAGE_SMOKE_DECISION_AMENDMENT.md`](./FIRST_PILOT_CUTOVER_STORAGE_SMOKE_DECISION_AMENDMENT.md). No retry with a wider rule is authorized.
