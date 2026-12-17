# First-Pilot Cutover — X-7 Disposition (Option P staging rehearsal)

**Status: PROPOSED for approver decision. Nothing here is executed or adopted.** No new rehearsal, production change, merge or `P-4` follows from this file. The frozen RC `fbced95d`, Appendix A's SQL, Appendix A.1 (**FAILED**) and A.2 (**parked**) are unchanged.

**What is recorded and not relabeled.** Spark confirmed (relayed by the approver, 2026-12-03): rehearsal conduct and restoration **PASS**; **X-7 FAIL**; attested boundaries preserved. This disposition does not convert X-7 to a pass. X-7 stays **FAIL** in the rehearsal record; the correction below changes the Option P *claim and procedure*, and any new case it needs is a **new** case with its own result.

Evidence below is the retained rehearsal packet kept outside git by the release owner (`optionp-staging-rehearsal/`, `MANIFEST_SHA256.txt` SHA-256 `08b6a3d40b6f369c612faebe90ad42f1b191770d4bccc740083c25299d552da5`) plus one read-only follow-up (`optionp-followup/`, section 8). Source citations are `supabase/storage@v1.100.1`, the tag that matches the deployed `Supabase Storage API 1.100.1` (amendment §1).

## 1. The exact failing request

| Item | Value (all UTC, 2026-12-03, staging `apnmoevmvihfzcnttctx`) |
|---|---|
| Case | `X-7`: signed-upload token minted before PAUSE by a non-allow-listed user, redeemed during SR-open (L2b dropped, `mode = 'smoke'`). Listed in amendment §2.9 item 1; expectation used by the harness: refused, `0` rows (the A.1 expectation, `FIRST_PILOT_CUTOVER_STORAGE_FINALIZATION_PROPOSAL.md` §9) |
| Mint | `POST /storage/v1/object/upload/sign/machine-photos/e2000000-0000-4000-8000-000000000003/REHEARSAL-OPTP-X7.txt`, user JWT of `STG-CUST-2` (U3, **not** on the allow-list), body `{}`, **16:17:15.573**, `200`. An earlier attempt at 16:17:05.822 returned `400` (empty body) and was re-sent; neither affects the result. T0 (pause start) was 16:17:35.7, so the token pre-dates PAUSE by about 20 s |
| Redemption | `PUT /storage/v1/object/upload/sign/machine-photos/e2000000-0000-4000-8000-000000000003/REHEARSAL-OPTP-X7.txt?token=<redacted>`, header `apikey: <anon key>`, **no user `Authorization`**, `Content-Type: text/plain`, **16:25:36.347–.576**, response **`200`** `{"Key":"machine-photos/…/REHEARSAL-OPTP-X7.txt","version":"59157e40-d1ed-402e-9e27-d7cf87f61989"}`. Elapsed since mint: 501 s (so the hosted token lifetime on staging is **at least** 501 s) |
| Gate state at redemption | SR-open at 16:25:10.1; L1 `smoke`; L2a three `AS RESTRICTIVE` policies installed; L2b **absent** (dropped at SR-5) |
| Result row | `storage.objects` id `34cee20d-0a8f-4363-8875-cb2f9492d971`, `owner_id = e2000000-0000-4000-8000-000000000003` (U3, not allow-listed), `created_at 2026-12-03T16:25:36.50611Z`. `cmp_S1_S3.json` lists it as an added row; the SR-close detective query and ledgered cleanup removed it |
| Same actor, same window, direct route | U3 direct upload (`X-1`) at 16:25:18.149–.264 was **refused** (`400`, RLS `new row violates row-level security policy`, 0 rows), and `X-2`, `X-5`, `O-2` were refused in the following 1.1 s. L2a was installed and effective 18 s before the X-7 write |

## 2. Policy path and the denial that was promised

**Promised.** Amendment §2.4, first row: ordinary users outside the allow-list are blocked over HTTP by **L2a**, "evaluated by Storage's caller-claim probe before every row write (`uploader.ts:281`; the pre-upload probe runs the same check)". §2.3 SR-6 proves it live for `X-1`, `X-2`, `X-5`, `O-2` and the S3/TUS surfaces; **X-7 is not in SR-6** and the amendment states no X-7 outcome for the L2b-absent phase, so the harness applied the A.1 expectation. The promise being tested is the §2.4 sentence "before every row write".

**Policy that should have fired.** `cutover_write_gate_insert` (`AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (cutover_ops.smoke_actor_allowed())`). `smoke_actor_allowed()` requires `role = 'authenticated'`, `auth.uid() IS NOT NULL` and membership in `smoke_allowlist`: U3 can never satisfy it.

**What the redemption route actually does** (`src/http/routes/object/uploadSignedObject.ts`, `src/storage/object.ts`, `src/storage/uploader.ts`):

| Step | Behaviour | Effect on L2a |
|---|---|---|
| Mint: `signUploadObjectUrl` (`object.ts`, route `getSignedUploadURL.ts`) | calls `uploader.canUpload(...)` (an INSERT permission probe) **as the caller**, then signs `{owner, url = bucket/object, upsert, scope = upload, exp}` | L2a/L2b are evaluated here, **at mint time, under the minter's claims** |
| Redeem: `verifyObjectSignature` | checks signature, scope, path binding and `exp` only. It does not check any permission or gate state | none |
| Redeem: write | `request.storage.asSuperUser().from(bucket).uploadFromRequest(request, { owner, … })`, so the pre-upload `canUpload` and the in-transaction `authorizeUpload(db.asCaller(), …)` (`uploader.ts:281`) run **with the tenant service-key claims** (`role = service_role`, no `sub`); the token only supplies `owner`, which becomes `owner_id` | L2a is `TO anon, authenticated`; role `service_role` is outside it, so `smoke_actor_allowed()` is **never called** on this path |

Corroboration in retained evidence: the redeemer presented only the anon key, yet the write succeeded although neither `anon` nor `authenticated` can pass `smoke_actor_allowed()` for U3, so the write cannot have been evaluated under those roles; the `service_role` canary at 16:28:43 (`owner_id NULL`) took the same unblocked path; and the A.1 recheck recorded that the finalization claim shape is `claims_role=service_role sub_present=f` for both Storage's own finalization and a service-key write. **Limit:** no `postgres_logs` `DETAIL` exists for this one statement (the claim-logging gate was absent by design), so "this write ran as `service_role`" rests on the v1.100.1 source plus the elimination above, not on a direct log of the claims.

**Why the A.1 recheck did not show this.** There X-7 returned `400`, `0` rows, but the refusal came from **L2b** (A.1's claim-blind trigger rejects `role = service_role`), the same mechanism that rejected every allow-listed upload and made A.1 fail (U-1, U-4, O-1 FAIL; `LAYER2_RECHECK_FINISHED.md`). That PASS was never evidence that L2a covers redemption. Option P drops L2b at SR-open, which is exactly what exposes it.

## 3. Cause: policy, rehearsal setup or design assumption

| Candidate | Verdict | Support |
|---|---|---|
| Policy defect | **No** | L2a does what Appendix A defines (`TO anon, authenticated`, `smoke_actor_allowed()`); it refused `X-1`, `X-2`, `X-5`, `O-2` 18 s earlier. Widening it to `service_role` would block Storage's own finalization (the A.1 failure) |
| Rehearsal setup | **No** | The token was minted by the specified non-allow-listed user, before T0, through the standard route (mint logged `200`); redeemed in `smoke` with L2b absent, as §2.9 prescribes. The only harness slips (first mint `400`, six first-run results elsewhere) are recorded and do not touch X-7 |
| Incorrect design assumption | **Yes** | The amendment assumed every ordinary-user HTTP write is authorized by L2a at the moment of the write (§2.4 row 1; §3 table: "redemption is still gated by the redeemer's caller probe"). For signed uploads authorization happens **once, at mint**; redemption is a bearer-token write executed as the service key. A pause installed **after** minting does not apply to outstanding tokens. This is a time-of-check/time-of-use gap in the pause, not a Storage bug |

Scope of the exposure (bounded, not open-ended): one token authorizes **one** named object path, with the `upsert` flag the minter chose, written with the minter's identity as `owner_id`. The path and `upsert` were permitted to the minter at mint time (so no cross-tenant path and no object the minter could not already insert or update). The write also lands during a window in which `storage.objects` is supposed to be unchanged for non-allow-listed users, and an `upsert` token could replace the minter's own existing object (the `O-1`-class effect).

The application does not create such tokens: `fbced95d` contains **no** reference to `createSignedUploadUrl`, `uploadToSignedUrl` or `upload/sign` (`git grep` over the whole tree), and the only Edge Function that touches Storage uses `createSignedUrl` (download). So the exposure in production is expected to be empty; the problem is that the Option P claim did not say so and nothing checked it.

## 4. Smallest correction, or the weaker control requested

Three ways to close it were considered. **None restores a DB denial of X-7 at no cost**; the recommendation says so explicitly.

| Option | What it changes | Prevents X-7? | Cost / risk |
|---|---|---|---|
| **1. Token-exposure precondition at SR-open (recommended)** | Adds SR-1c and one T-1 inventory line; narrows the Option P claim. **No SQL, no Appendix A change, no gate-lifecycle change** | **Yes, by removing the precondition.** Tokens carry `exp` and `verifyObjectSignature` rejects expired ones, so once no unexpired token exists X-7 cannot occur. This is **not a DB denial**; it relies on log completeness and on the hosted token lifetime | Possible wait (up to one token lifetime) before SR-open if a mint is found; expected `0` in production |
| 2. DB owner guard during SR-open (`BEFORE INSERT OR UPDATE` trigger refusing `NEW.owner_id IS NOT NULL` and not on the allow-list) | New SQL and a trigger present during SR-open (changes the L2b lifecycle and Appendix A's hash; needs its own review) | **Partly:** blocks X-7 (owner U3) and any owner-bearing write. **Not** owner-`NULL` writes, so a token minted by `anon` (`used-machine-images`) or any `service_role` write still passes | New Layer-2 cycle; it sits on the surface where A.1 failed; it is the A.2 direction (parked) |
| 3. Keep the full L2b through smoke | — | Yes, and it blocks every allow-listed upload | This is A.1/A.2 and failed or is parked |

### 4.1 Recommended correction (Option 1), stated exactly

1. **New step SR-1c (before SR-5, after SR-1).** Read-only. In production `edge_logs` **and** `storage_logs`, list successful signed-upload mints: `POST` to `/storage/v1/object/upload/sign/` (and `/object/upload/sign/` in `storage_logs`) with status `200`, in the window `[t_SR-open − TTL_hosted − L_log, t_SR-open]` (note: this window includes T0 → SR-open, so it also covers any mint the gates failed to refuse). Pass: `0` in **both** sources and the two sources agree. Any hit: do not open; either wait until `last_mint + TTL_hosted + L_log` (only if it fits the time bounds, Decision Sheet §4.1) or take the T5 failure path. A disagreement between the sources is a NO-GO (the evidence is not trustworthy), never a waiver.
2. **`TTL_hosted` and `L_log` are measured, not assumed.** Staging redeemed a token at 501 s, so the hosted lifetime is at least that; the Storage source default in `config.ts` is `60` s (`UPLOAD_SIGNED_URL_EXPIRATION_TIME`), so that default is evidently not in effect on the hosted tenant, and the actual value is not established. The lifetime is read from the `exp − iat` of a freshly minted token (non-secret claims only) and `L_log` is the measured delay before a request is queryable (targeted verification, section 5).
3. **T-1 inventory line (T-1.11):** signed-upload minters = none in `fbced95d` (verified), none in Edge Functions, none in known scripts; any holder of the project JWT secret can forge a token and is covered by L6, not by this step.
4. **During SR-open:** smoke users must not mint signed-upload URLs (not used by the smoke). SR-close counts mints since `t_SR-open` in both log sources; the count must equal the ledgered number (expected `0`).
5. **Claim wording (amendment §2.4):** ordinary-user isolation via L2a **excludes signed-upload redemption**; for that surface the claim is "no unexpired token exists at SR-open, shown by SR-1c", **not** "DB-denied". The detective query stays and is **additional**; it is not the control.
6. **Documentation correction:** amendment §3, signed-upload row, "redemption is still gated by the redeemer's caller probe" is wrong (see section 2) and is corrected in place.

### 4.2 What is being asked of the approver

Choose one; nothing proceeds on this surface until chosen:

- **A. Accept Option 1** as the control for signed-upload redemption, **understanding it is a precondition attested by logs and expiry, not a DB-enforced denial**, with the residuals in section 6.
- **B. Require a DB-enforced guard (Option 2)** and authorize a new design, review and Layer-2 rerun cycle. It will still leave owner-`NULL` tokens to Option 1's precondition.
- **C. Decline both.** X-7 stays an open FAIL and the Option P Storage-smoke leg stays unadopted.

## 5. Targeted verification (staging only; executed 2026-12-03, results in 5.1)

For Option 1, none of these needs L1/L2 installed:

| # | Check | Pass |
|---|---|---|
| V-1 | Mint one token as a fixture user; decode only `iat`, `exp`, `scope`, `url`, `owner`, `upsert` (no signature material) | `TTL_hosted = exp − iat` recorded (expected ≥ 501 s) |
| V-2 | Measure `L_log`: mint and redeem with timestamps, then poll the `SR-1c` query form on `edge_logs` and `storage_logs` until each row appears | both sources show the mint (`POST`, `200`) and the redemption (`PUT`, `200`); `L_log` recorded; the two sources agree. The retained 2026-12-03 rows already show both requests in both sources (section 8) but not the lag |
| V-3 | **Positive control for the check:** after a fresh mint, SR-1c returns that mint (so a hit would block SR-open) | hit returned |
| V-4 | **Expiry is a real prevention:** redeem a token after `exp` (wait `TTL_hosted`) | `400` expired or invalid signature, `0` rows in `storage.objects` |
| V-5 | **Negative control:** with no mint in the window, SR-1c returns `0` in both sources | `0` |

Optional, not required for correctness (the SR-1c window already spans T0 → SR-open): mint attempts by U3 in `closed` and `smoke` modes are refused with no token (`A.1` X-4 shows this for `service_role` only).

**Effect on previously passing cases.** Option 1 adds no SQL, no trigger and no gate-state change: none of the recorded results (U-1, U-4, X-1, X-2, X-5, O-2, SR-6a, SR-6b, L-1, D-*, F-*, U-3, canary, SR-close, RO-1…RO-4, R2) is altered or needs a rerun. It adds a step (SR-1c) and an inventory line, and can add a wait if a mint exists. If Option 2 were chosen instead, every L2b-absent Storage case (U-1, U-4, O-1/O-1b, O-2, O-3, D-1…D-3, X-1, X-2, X-5, X-7, F-1, F-2, SR-6a/6b, canary), Q-h pillar 1's trigger count, the RO-1 reinstatement text, the R2 teardown and the Appendix A hash would need re-proof.

### 5.1 Results (staging `apnmoevmvihfzcnttctx`, 2026-12-03; no gate installed, no `service_role` key, no replacement tokens)

| # | Result |
|---|---|
| V-1 | **PASS.** `TTL_hosted = 7200 s` (`exp − iat` of two fresh tokens). The `60 s` Storage default is not in effect |
| V-2 | **PASS with caveats.** Mint, valid redemption (`PUT 200`) and second mint appear in both sources. Rows arrive late (edge up to 254 s on the marker traffic; one real mint row 38 to 75 s), so `L_log` is adopted as `600 s`. **`storage_logs` permanently lost one of twelve marker rows** (still absent two hours later); `edge_logs` had all twelve |
| V-3 | **PASS.** SR-1c returns both fresh mints in both sources. A read taken 20:15:55Z showed the sources disagreeing (each lacked one mint): under the SR-1c rule that is NO-GO, i.e. fail-closed was observed |
| V-4 | **PASS.** Redemption 70 s after `exp`: `400 InvalidJWT "exp" claim timestamp check failed`; `0` rows in `storage.objects` |
| V-5 | **Observation valid, completeness not supported.** Last mint in any source 20:15:48.74Z; clean-window time = last mint + 7200 + 600 s = **22:25:48.74Z (00:25:48 Cairo)**; query run 22:26:15Z over `[20:16:15Z, 22:26:15Z]` (= `t − TTL − L_log`) returned `0` in `edge_logs` and `0` in `storage_logs`; a liveness row (`PUT 400`, 22:16:59Z) is present in both. Mints before the window (14:51:23, 14:51:32, 16:17:15 from the rehearsal and A.1, and the two V mints) are outside it because they had **expired** (`exp` = mint + 7200 s), not because they were excluded by ID |

**Limitation (not absorbed).** Because `storage_logs` demonstrably loses rows and the evidence for `edge_logs` completeness is 17 samples with no loss (an upper bound of about 18% at 95% confidence), "0 in both sources" is evidence, not proof, that no unexpired token exists. Independence of the two losses is not shown. The fail-closed rules (any hit or disagreement is NO-GO) are sound; the premise that the logs capture every mint is not established. Option 1 therefore remains a log-attested precondition with a named residual, and a found mint costs up to 2 h 10 min of waiting, which does not fit the 180-minute window (P-6). The approver should revisit A against B with this evidence. The historical X-7 FAIL (16:25:36Z) is unchanged.

Cleanup: V-2 object deleted by its owner (info 404); `storage.objects` equals baseline (4 rows, md5 `2d779c35…`); fixture STG-CUST-2 sessions deleted, password rotated to an unrecorded value, old access/refresh tokens verified dead; temporary secret files deleted. Evidence (outside git): `optionp-followup/x7-verification/` (`X7_VERIFICATION_RESULT.md`, `MANIFEST_SHA256.txt`).

## 6. Residuals after Option 1

- A holder of the project JWT secret can forge a token; L6 (key custody) is the control, not this step.
- A signed-upload token minted by an allow-listed smoke user during SR-open is redeemable by any holder. The smoke does not use signed uploads; any mint is ledgered and the SR-close count must match.
- The control depends on log completeness and on `TTL_hosted`. `TTL_hosted` is measured (7200 s, V-1). **Log completeness is not established** (5.1: `storage_logs` lost a row; one source cannot be shown complete); the two-source agreement rule fails closed on disagreement but does not detect a mint missing from both.
- Production Storage may differ from staging (hosted lifetime, log latency); the T-1 dry run of the SR-1c query against production is a read-only check the release owner records before GO-0.

## 7. Open items that this file does not touch

CB-1 (separate: [`FIRST_PILOT_CUTOVER_CB1_SUPPRESSION_PROPOSAL.md`](./FIRST_PILOT_CUTOVER_CB1_SUPPRESSION_PROPOSAL.md)), P-6, C-3, production-health disposition (N-2), P-4, and Spark's compatibility finding on the prior backend.

## 8. Evidence index

Retained packet (outside git): `optionp_cases_raw.json` (X-7, X-1, X-2, X-5, O-2, CANARY-upload), `phase1b_x7_mint.json`, `cmp_S1_S3.json` (added rows incl. the X-7 row), `evidence_ledger_SRclose.json`, `phase0b_db_baseline.json`, `timings.json`, `MANIFEST_SHA256.txt`; A.1 recheck `LAYER2_RECHECK_FINISHED.md` (X-7 PASS under L2b, X-4). Follow-up (read-only, 2026-12-03, no mutation): `optionp-followup/x7_mint_redeem_log_lines_redacted.tsv`, the staging `edge_logs`/`storage_logs` lines for the mint (`POST 200` 16:17:15.573 / 16:17:15.628) and the redemption (`PUT 200` 16:25:36.416 / 16:25:36.532), token values redacted.
