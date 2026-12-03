# First Pilot Cutover — Decision Sheet (frozen RC `fbced95d`)

**Status:** `CUTOVER_DECISION_READY` — for approver decision and Spark review. **Not executed.** Nothing in this sheet has been run against production. It authorizes no merge, migration apply, deployment or scheduler activation; those happen only on the day, under the release owner, after GO-0.

| Item | Value |
|---|---|
| RC | `release/first-pilot-rc` @ `fbced95d9ba1bc71a9496324676501b2b46b4cf6`, PR [#159](https://github.com/almona02/almona-portfolio-forge/pull/159) (draft, unmerged) |
| Production | Supabase `shfsebdncjnncqqnewfj`; Vercel `almona-portfolio-forge`; Railway project `almona main project` → service `almona-portfolio-forge` (+ `Redis`) |
| Rollback targets recorded so far | Vercel `dpl_FQywRsnbkWjoxQRhkkuQEHfzi4tW`, Railway `998f6b23-2e16-4b06-9f57-4bec5d1939ad` (both `main@e7a960f3`); re-recorded at T-1 |
| Parent | [`FIRST_PILOT_RELEASE_PROPOSAL.md`](./FIRST_PILOT_RELEASE_PROPOSAL.md) §4–§8, §13. This sheet supersedes §4.1 (write pause) and §5.1 (PITR) for the cutover. |
| Bounded rehearsal package | [`FIRST_PILOT_CUTOVER_REHEARSAL_PACKAGE.md`](./FIRST_PILOT_CUTOVER_REHEARSAL_PACKAGE.md) |

Unresolved choices are collected in §10. Everything else is specified.

---

## 1. Verified write paths and background-writer inventory (basis for G-5)

Read from the frozen RC tree (`fbced95d`), production Supabase (`shfsebdncjnncqqnewfj`), Railway `almona main project`, and Vercel `almona-portfolio-forge` on 2026-12-02 (all read-only):

### 1.1 Confirmed Railway database binding (replaces earlier assumption)

- **Active production database target (`SUPABASE_URL` + `SUPABASE_SERVICE_KEY`):** Confirmed from live Railway `almona-portfolio-forge` runtime deploy logs (`2026-12-02T16:58:56Z`–`19:46:31Z`: `GET https://shfsebdncjnncqqnewfj.supabase.co/rest/v1/profiles?select=id&limit=1 "HTTP/2 200 OK"`), Railway `network-flow` logs (egress exclusively to Cloudflare/Supabase HTTPS `172.64.149.246:443` / `104.18.38.10:443` and internal Redis `fd12:...:6379`), and live `/health` (`19:48:14Z`: `database: healthy`, 10 `SupabaseConnectionPool` connections, `external_services.supabase: healthy`). `python_backend/apis/v2/*` repositories (`tickets`, `machines`, `quotes`, `customers`, `workflows`, `calibration`, `yilmaz_integration`, `scan_profile` Storage `profile-thumbnails`, `report_tasks` Storage `reports`) write to production Supabase via this service-role HTTPS client.
- **`DATABASE_URL` binding (`asyncpg` / SQLAlchemy):** Confirmed non-functional and unroutable. `almona main project` (`production`) has only two services (`almona-portfolio-forge` and `Redis`), **no** Railway Postgres service, and an unattached 5000 MB volume `postgres-volume-NkKA` (plus `redis-volume-NMRL` holding a 2026-05-27 `dump.rdb` mistakenly mounted at `/var/lib/postgresql/data`). `railway-agent` confirmed `DATABASE_URL` is a literal string (not a `${{...}}` reference). Live startup logs (`16:58:57.455Z`) and `/health` (`19:48:14Z`) both show `"railway_postgresql": false` with error `Railway PostgreSQL health check failed: [Errno -2] Name or service not known` (`EAI_NONAME` DNS failure), `network-flow` logs show zero TCP egress on port `5432` or `6543`, and Supabase `pg_stat_activity` shows zero Railway/`asyncpg` backends.
- **Credential-safe T-1 confirmation still required:** Railway hides plaintext variable values from `describe-service` and `railway-agent` (and MCP `list-variables` is prohibited here so secrets never enter transcripts). Before T0, the release owner must inspect `DATABASE_URL`, `VITE_SUPABASE_DB_URL`, and `VITE_SUPABASE_SERVICE_ROLE_KEY` in the Railway Variables tab (or run a local redacting URI parser printing only `scheme://host:port/db` with credentials stripped) to verify: (a) the exact dead hostname in `DATABASE_URL` is not a typoed Supabase host, (b) `VITE_SUPABASE_DB_URL` is empty or unreferenced (confirmed unused in `src/` and `python_backend/`), and (c) Vercel production env vars do not expose a `VITE_` service-role key to browsers.

### 1.2 Background writers: preloaded binaries vs installed extensions vs active jobs

On hosted Supabase Postgres, `pg_cron` and `pg_net` are loaded in `shared_preload_libraries` cluster-wide, so their background OS processes appear in `pg_stat_activity` even when the extensions are never installed. Presence of launcher processes and presence of active jobs must be checked separately:

| Surface | Observed production state (2026-12-02) | Cutover verification rule |
|---|---|---|
| `shared_preload_libraries` & OS workers (`pg_stat_activity`) | `pg_cron` and `pg_net` are preloaded; `pg_cron launcher` (`pid 3623`), `pg_net 0.14.0 worker` (`pid 3622`), `logical replication launcher` (`pid 3624`), `autovacuum launcher` (`pid 3620`) are running | Expected Supabase cluster daemons; **never** treat alone as proof of either activity or idleness |
| Installed extensions (`pg_extension`) & schemas (`pg_namespace`) across all `pg_database` DBs (`postgres`, `template0`, `template1`) | `pg_cron`, `pg_net`, `pgmq`, `wrappers`, `http` all `installed_version: null`; schemas `cron`, `net`, `pgmq`, `supabase_functions`, `wrappers` do **not** exist | Re-verified at T0 and every quiescence check (`0` rows). If `cron` or `net` ever exists, inspect `cron.job` (`active=true`) and `net.http_request_queue` directly |
| Replication slots & publications | `pg_replication_slots` = `0` rows; publications = `supabase_realtime` (`collaboration_annotations`, `collaboration_sessions`) and `supabase_realtime_messages_publication` (`realtime.messages_*`, `0` rows) | Re-verify `pg_replication_slots = 0` |
| Triggers (`pg_trigger`) | 58 user triggers (`public`, `storage`, `auth`); none invoke HTTP/webhooks/external FDWs | Preserved until T2 (`#44` drops `handle_new_ticket_trigger`) |
| Edge Functions (`list_edge_functions`) | Only `admin-users` (v22, HTTP-triggered, `verify_jwt: true`); T3 adds `ticket-share-attachment` (HTTP-triggered) | No scheduled Edge Functions exist |
| Celery (`python_backend/celery_app.py`) | Code defines `beat_schedule['daily-industry-scan']`, and `realityos_core/chain_verifier.py` defines an unused `schedule` loop — **zero** Celery worker, Celery beat, or Railway cron services exist in `almona main project` (`uvicorn` web + `Redis` only) | Stopping `almona-portfolio-forge` T0→T4 also stops any API route from enqueueing tasks to Redis |
| Vercel & GitHub scheduled jobs | Vercel `almona-portfolio-forge`: `0` crons, `0` drains (`list_drains: []`); GitHub `visibility.yml`, `lighthouse-ci.yml`, `security.yml` reference zero secrets (`secrets.*` empty) | Re-verify no Vercel crons/drains and no unscheduled workflows targeting `main` |

### 1.3 Role-guard facts (staging read, 2026-12-02)

`supautils.reserved_roles` allows `authenticator*` to be configured with `pgrst.*` (`ALTER ROLE authenticator SET pgrst.db_pre_request = ...`), while `supabase_storage_admin` and `supabase_auth_admin` are non-configurable reserved roles. `has_table_privilege('postgres', 'storage.objects', 'TRIGGER')` returns `true` on both production and staging, and `supautils.drop_trigger_grants` / `supautils.policy_grants` list `postgres` on `storage.*`, though `supautils` runtime command-hook acceptance of `CREATE TRIGGER` on `storage.objects` remains unverified until the staging rehearsal (**Check R-1.B** in P-3).

### 1.4 S3-compatible Storage access inventory (read-only, 2026-12-02)

Read-only inspection of the frozen RC (`fbced95d`), production (`shfsebdncjnncqqnewfj`), staging (`apnmoevmvihfzcnttctx`), Railway, and Vercel shows:

- **Application callers:** `0` S3 protocol SDKs or endpoint calls in `fbced95d` (`@aws-sdk/client-s3`, `boto3`, and `/storage/v1/s3` are absent; `supabase/config.toml:410–413` contains commented local defaults only; `src/main.tsx:223` lists `https://storage.supabase.co` only in CSP `connect-src`). `slice0-api` defines `0` `S3_*` / `AWS_*` env vars.
- **Database multipart state:** `storage.s3_multipart_uploads = 0` rows and `storage.s3_multipart_uploads_parts = 0` rows on both `shfsebdncjnncqqnewfj` and `apnmoevmvihfzcnttctx`. Both tables have `relrowsecurity = true`, `relforcerowsecurity = false`, owner `supabase_storage_admin`, and `0` RLS policies (fail-closed for `anon`/`authenticated`).
- **Platform logs (last 24h):** `0` `/storage/v1/s3`, `storage.supabase.co`, `amz-credential`, or `s3_multipart` hits across `1,770` `edge_logs` + `182` `storage_logs` + `32` `postgres_logs` on production (`1,500` + `4` + `43` on staging).
- **Why control-plane check is still required:** Hosted Supabase exposes `/storage/v1/s3` (`https://<ref>.storage.supabase.co/storage/v1/s3` and `https://<ref>.supabase.co/storage/v1/s3`) via two auth paths that Postgres metadata alone cannot certify disabled:
  1. **S3 Session Tokens (`accessKeyId = project_ref`, `secretAccessKey = anonKey`, `sessionToken = user JWT`):** automatically usable whenever Storage + `anon` JWT are enabled, and **subject to `storage.objects` RLS**.
  2. **Static S3 Access Keys (`Settings -> Storage -> S3`):** **bypass `storage.objects` RLS across all buckets** (like `service_role`) and live in Supabase platform config (`/v1/projects/{ref}/config/storage` `features.s3Protocol.enabled` and `/storage/s3-access-keys`), which SQL cannot inspect.
- **Cutover rule (`T-1.10` / `R-0.3`):** Before R-1 and at T-1, inspect Dashboard Storage → S3 settings (or read-only Management API `GET /config/storage` + `/storage/s3-access-keys`, never printing secrets). Unless both `s3Protocol.enabled = false` AND `s3_access_keys = 0` are proven **and** confirmed by probe `N8a`, treat S3 as an active write surface (`W3b`/`W5b`) with signed denial probes (`N8a`/`N8b`) and key revocation / S3 disablement at T0.

---

## 2. G-5 — Enforceable write pause, path-by-path probes & quiescence

"Staff stop work" is announced ≥24 h in advance, but it is **never** relied on as a control. The pause is enforced by six layers (L1–L6).

### 2.1 Write-path → blocking control → signed denial probe matrix

**Anti-false-positive rule:** Every denial probe requires **both** the specific gate enforcement error/code **and** `0` row/object writes. A generic `500`, `401` invalid/expired JWT, `404` missing endpoint/bucket, or `502` is a **FAIL / invalid proof**, never evidence that the gate worked. Pre-flight auth sanity (`P1` HTTP `200`, `admin-users list` HTTP `200`) runs before probes.

| # | Write path | Specific blocking control | Signed denial probe (must fail during pause with 0 writes) | Residual / scope note |
|---|---|---|---|---|
| **W1** | Customer / staff / tech / anon SPA → PostgREST tables & RPCs (`/rest/v1/*`, `/rest/v1/rpc/*`) | **L1:** `ALTER ROLE authenticator SET pgrst.db_pre_request = 'cutover_ops.rest_write_gate'` (`25006` → HTTP `405` on any method not in `GET/HEAD/OPTIONS`) | **N1:** `PILOT-CUST-1` `POST /rest/v1/service_tickets`; **N1b:** `ANON` `POST /rest/v1/service_tickets`; **N2:** `SUPPORT-1` `POST /rest/v1/rpc/govern_ticket_assign` → all HTTP `405`, `"code": "25006"`, `"ALMONA maintenance: writes are paused"`, `0` rows written | Read probe **P1** (`GET /rest/v1/service_tickets?select=id&limit=1`) must return HTTP `200` |
| **W2** | SPA / API → GraphQL endpoint (`/graphql/v1` / `/rpc/graphql`) | **L1:** routed through `authenticator` `db_pre_request` (`POST` rejected with HTTP `405` / `25006`; note `pg_graphql` is also uninstalled in production) | **N2b:** `PILOT-CUST-1` `POST /graphql/v1` (or `/rest/v1/rpc/graphql`) → HTTP `405` (`25006`) if `pg_graphql` installed, or explicit `404`/uninstalled verification (never claimed as L1 proof if uninstalled) | Rehearsed in P-3 on staging |
| **W3** | Customer / staff / tech / anon → Storage HTTP/TUS API uploads, overwrites, deletes | **L2a:** Three `AS RESTRICTIVE` policies on `storage.objects` (`INSERT`/`UPDATE`/`DELETE` `TO anon, authenticated` requiring `cutover_ops.smoke_actor_allowed()`) + **L2b (if permitted in P-3):** `BEFORE INSERT OR UPDATE OR DELETE` trigger on `storage.objects` | **N3:** `PILOT-CUST-1` upload to `ticket-attachments`; **N3b:** `PILOT-CUST-1` `DELETE`/`PUT` on existing object → HTTP `400`/`403` `"new row violates row-level security policy"` (or `25006` if L2b fires first); `0` objects changed | Because L2a is `AS RESTRICTIVE`, permissive bucket policies cannot override it |
| **W3b** | S3-compatible Storage via Session Token (`/storage/v1/s3` with `project_ref` + `anon` + user JWT) | **Control plane (if disabled):** S3 protocol OFF; **if S3 enabled:** **L2a** (`AS RESTRICTIVE` RLS on `storage.objects`) + **L2b** (if active); `s3_multipart_uploads*` has `relrowsecurity = true` with `0` policies | **N8a:** S3 `PutObject` & `CreateMultipartUpload` using valid `CUST-1` session token → denied (`403` `AccessDenied` / RLS / disabled endpoint); `storage.objects` and `storage.s3_multipart_uploads` delta = `0` | Proves S3 endpoint cannot bypass L2a even if enabled |
| **W4** | Service-role PostgREST / RPC (`admin-users` Edge fn, `ticket-share-attachment` Edge fn, Railway `supabase-py`, raw `service_role` REST) | **L1:** `cutover_ops.rest_write_gate()` rejects `v_role = 'service_role'` on all non-`GET` calls when `mode = 'closed'`, and on every path except normalized `v_path = 'rpc/record_ticket_share_attachment_access'` when `mode = 'smoke'` | **N6a:** Confirm `admin-users` `list` returns `200`, then `change-role` → HTTP `503` **plus** `postgres_logs` / `N6b` confirming underlying `25006` on `admin_change_user_role`; `0` role/audit changes. **N6b:** `service_role` `POST /rest/v1/service_tickets` → HTTP `405` `25006` | `smoke_actor_allowed()` requires `role = 'authenticated'` + `auth.uid() IS NOT NULL`; literal `request.path` value verified in P-3 |
| **W5** | Service-role Storage HTTP API (`python_backend` `scan_profile` → `profile-thumbnails`, `report_tasks` → `reports`, direct `service_role` Storage calls) | **T0→T4:** Railway `almona-portfolio-forge` stopped (L4) + Edge Functions perform zero Storage writes + release owner holds keys (L6). **T0→T6 DB layer (if P-3 Check R-1.B proves `CREATE TRIGGER ON storage.objects` permitted by `supautils`):** L2b trigger blocks `service_role` & `supabase_storage_admin` DML on `storage.objects` | **N6c:** Release owner attempts `service_role` upload to `reports` (`REHEARSAL-` probe) → rejected (`25006` / `"ALMONA maintenance: storage writes are paused"`) if L2b active; if L2b refused by `supautils`, clean test object and enforce W5 via L4 + L6 + T4→T6 log/count audit | `service_role` has `BYPASSRLS`, so L2a alone does **not** block W5; Check R-1.B outcome is mandatory P-3 evidence |
| **W5b** | S3-compatible Storage via Static S3 Access Keys (`Settings -> Storage -> S3`) | **T-1.10 / T0:** Confirm `0` S3 Access Keys and `s3Protocol.enabled = false` **OR** revoke/disable S3 Access Keys / S3 protocol at T0 (plus L2b if active, noting `CreateMultipartUpload` touches `s3_multipart_uploads` before `storage.objects`) | **N8b:** If S3 Access Keys existed or S3 was enabled, attempt `PutObject` & `CreateMultipartUpload` after T0 revoke/disable → HTTP `403` (`InvalidAccessKeyId` / `AccessDenied`); `storage.objects` & `storage.s3_multipart_uploads` = `0` delta | S3 Access Keys bypass `storage.objects` RLS across all buckets; disabling S3 / revoking keys at T0 closes multipart too |
| **W6** | Auth signups (`auth.users` creation) | **L3:** Supabase Dashboard → Authentication → "Allow new users to sign up" = **OFF** (T-1 value recorded) | **N4:** Anonymous `POST /auth/v1/signup` → HTTP `400`/`403`/`422` (`"Signups not allowed"`); `auth.users` `count(*)` & `max(created_at)` unchanged | Logins/refreshes for existing users stay working (`auth.sessions`/`refresh_tokens` writes accounted for in §2.3) |
| **W7** | Railway `almona-portfolio-forge` (`DATABASE_URL` + in-process Celery/API) | **L4:** Remove active `almona-portfolio-forge` deployment in Railway at T0 (recreated only by T4 merge) | **N5:** Railway deployment status `REMOVED` **and** `GET https://almona-portfolio-forge-production.up.railway.app/health` returns non-200 (`404`/`502` "Application not found") | Plus T-1 confirmation of `DATABASE_URL` dead target (§1.1) |
| **W8** | Direct Postgres (`postgres`, `supabase_admin`, Dashboard SQL Editor, Supavisor `5432`/`6543`) | **L6:** Release owner holds exclusive write credential access T0→T6; backup verifier sessions execute `SET default_transaction_read_only = on` immediately on connect | **N7:** Inside backup verifier's read-only T1 session, run `INSERT INTO public.service_tickets ...` → SQLSTATE `25006` (`cannot execute INSERT in a read-only transaction`) | Unauthorized `postgres`/`supabase_admin` sessions surfaced in Appendix B `non_self_client_sessions` |
| **W9** | Background workers / schedulers (`pg_cron`, `pg_net`, webhooks, Vercel cron, GitHub workflows) | **L5:** Verified uninstalled/absent at T0..T6; T2 ships `service_coverage_scheduler_settings.enabled = false` & `execution_actor_id IS NULL` | **S12 / Background check:** `cron`/`net`/`supabase_functions` schemas = `0`, `pg_replication_slots` = `0`, and post-T2 `enabled = false`, `actor IS NULL`, `generation_runs = 0` | Preloaded launcher PIDs in `pg_stat_activity` are distinguished from installed extensions and jobs (§1.2) |

### 2.2 Pause sequence (T0)

1. Confirm ≥24 h notice was sent (P-5) and announce window start.
2. Release owner (direct `postgres`): run Appendix A **PAUSE** (`cutover_ops`, `mode = 'closed'`, L2a RLS policies, L2b trigger if proven in P-3, `ALTER ROLE authenticator SET pgrst.db_pre_request`, `NOTIFY pgrst, 'reload config'`).
3. Supabase Dashboard: set "Allow new users to sign up" **OFF** (L3); if any static S3 Access Keys exist (`T-1.10`), revoke them or disable S3 protocol.
4. Railway Dashboard: remove the active `almona-portfolio-forge` deployment (L4) and record UTC timestamp.
5. Wait `max(2 min, 2 × measured_pickup_latency)` from P-3 (to clear in-flight requests and ensure **all** pooled `authenticator` backends pick up `db_pre_request`), then take quiescence check **Q-a** (Appendix B).
6. Run pre-flight read sanity (`P1`, `admin-users list`, `service_role GET`), then execute denial probes **N1, N1b, N2, N2b, N3, N3b, N4, N5, N6a, N6b, N6c, N8a** (and **N8b** if applicable) across pooled connections. (`N7` runs inside T1's read-only session).
7. Wait ≥5 minutes after Q-a, take quiescence check **Q-b**.

### 2.3 Quiescence criteria (write-counter fingerprints are supporting evidence only)

**`pg_stat_all_tables` cumulative tuple counters (`n_tup_ins/upd/del`) are supporting evidence, never sole proof of quiescence**: stats collector updates are asynchronous, can reset (`stats_reset`), and do not expose open uncommitted transactions or Auth/platform internals.

**Quiescent** requires **all four pillars** simultaneously across **Q-a** and **Q-b** (≥5 min apart):

1. **Active enforcement verified:** `gate_mode = 'closed'`, `authenticator_config` contains `pgrst.db_pre_request=cutover_ops.rest_write_gate`, `storage_gate_policies = 3` (plus `storage_gate_trigger = 1` if L2b proven in P-3), `bg_ext_installed = 0`, `bg_schemas = 0`, `repl_slots = 0`, Railway `/health` down (`N5`), Auth signups OFF (`N4`).
2. **Zero active/open write transactions & zero unexplained/write-capable client sessions:**
   - `open_write_xacts = 0` (`backend_xid IS NOT NULL`) and `idle_in_tx_count = 0` across **all** non-self backends (never exempted by role or `application_name`).
   - `non_loopback_client_sessions = 0` (no non-self `client backend` from any non-loopback `client_addr` or NULL client socket, except the explicitly recorded single T1 read-only backup-verifier PID during T1 capture).
   - `unexpected_client_sessions = 0` — **never** exempt by `application_name` alone and **never** apply a blanket `supabase_admin` / `postgres` exemption. Permitted non-self `client backend` sessions during quiescence are strictly:
     - dedicated read-only roles (`supabase_read_only_user`, `cli_login_supabase_read_only_user`) with `backend_xid IS NULL` and not `idle in transaction`;
     - local loopback (`::1` / `127.0.0.1`) `authenticator`, `supabase_auth_admin`, `supabase_storage_admin`, and `pgbouncer` (`query = ';'`) sessions with `backend_xid IS NULL` and not `idle in transaction` (bounded by L1–L3);
     - local loopback (`::1` / `127.0.0.1`) `supabase_admin` platform telemetry/health sessions **only** when `backend_xid IS NULL`, not `idle in transaction`, and `query` is strictly a recognized read-only probe (`show archive_mode;` or `SELECT` against catalog/stats/WAL views with no DML/DDL/SET/function side effects).
     - Any `postgres`, `cli_login_postgres`, `supabase_etl_admin`, or non-matching `supabase_admin` session (even `idle` or carrying `application_name = 'postgres_exporter'`) increments `unexpected_client_sessions` and fails quiescence. Appendix B also returns the full `non_self_client_sessions` JSON array for observer audit.
3. **Every signed denial probe fails with its expected enforcement code + `0` writes AND `P1` succeeds.**
4. **Supporting data-level consistency (business vs Auth/platform separated):**
   - **Direct row/timestamp watermarks unchanged across all 11 tracked tables:** `count(*)` and `max(updated_at)` on `service_tickets`, `machines`, `profiles`, `storage.objects`, `quotes`, `orders`, `fabricator_projects`, `fabricator_positions`; `count(*)` and `max(created_at)` on `ticket_messages`, `ticket_shares`, `stock_movements` (which have `created_at` and no `updated_at`).
   - **Supporting tuple-counter fingerprint unchanged:** `business_write_fingerprint` and `business_write_total` (`public`, `admin_private`, `storage`, `vault`, `supabase_migrations`) identical and non-decreasing (`db_stats_reset` unchanged).
   - **Auth & platform activity accounted for separately:** `auth.users` `count(*)` and `max(created_at)` must be identical (zero signups/deletions). Writes to `auth.users.last_sign_in_at`, `auth.sessions`, `auth.refresh_tokens`, `auth.mfa_amr_claims`, and `auth.audit_log_entries` from operator/probe logins or existing session refreshes, as well as `realtime.*` partition traffic, are tracked in `auth_platform_tuple_ops` and excluded from the business write-block failure trigger.

Subsequent checkpoints: **Q-c** (immediately pre-T1 DB export), **Q-d** (post-T1 Storage export; must match Q-c across all 4 pillars), **Q-e** (pre-T2; must match Q-b/Q-d), **Q-f** (post-T2 new baseline), **Q-g** (post-T4 after Railway/Vercel deploy; must match Q-f with zero unexplained writes while gate closed).

### 2.4 Staged write resumption (`R1` → `R2`)

- **R1 — smoke mode (start of T5, after GO-4):**
  1. Insert the confirmed smoke roster `auth.users.id` UUIDs into `cutover_ops.smoke_allowlist`.
  2. Set `mode = 'smoke'` (Appendix A **SMOKE**). Only `authenticated` users in `smoke_allowlist` can write via PostgREST/Storage; `service_role` can execute only normalized `v_path = 'rpc/record_ticket_share_attachment_access'` (required by S5).
  3. Run smoke **S1–S12** **and** the six **Non-Bypass Proofs (`SB-1`–`SB-6`, §5)** proving smoke-user allow-listing cannot bypass RLS, protected-column triggers, `protect_profile_privileges`, technician/internal-note isolation, Storage bucket owner rules, non-smoke blocking, `admin-users` blocking, signups OFF, or scheduler OFF.
- **R2 — full open (T6, after GO-5):** Release owner runs Appendix A **RESUME** in strict order:
  1. `ALTER ROLE authenticator RESET pgrst.db_pre_request; NOTIFY pgrst, 'reload config';`
  2. Wait `max(30 s, 2 × measured_pickup_latency)` from P-3 and verify across a multi-connection burst + non-smoke customer REST write that `100%` of pooled PostgREST connections allow writes (`PILOT-` probe or read/write verify).
  3. Drop the three `storage.objects` gate policies (and L2b trigger if installed) and verify a non-smoke Storage upload succeeds.
  4. Restore Dashboard Auth signup setting to its recorded T-1 value (and S3 protocol state only if intentionally used prior to T0, confirming `0` unintended keys).
  5. `DROP SCHEMA cutover_ops CASCADE;` **only after** steps 1–3 pass (dropping `cutover_ops` while `db_pre_request` still points to it breaks every PostgREST request).
  6. Announce window end; monitor 30–60 minutes.

### 2.5 No ad-hoc emergency fallback (Data API schema removal)

**Removing `public` from Data API exposed schemas (`Settings -> API -> Exposed schemas`) is NOT an authorized emergency improvisation.** It breaks all `GET` reads (including `profiles` lookups and `P1`), does not block Storage API or Auth or Railway `DATABASE_URL`, and provides no smoke-user allow-list (re-exposing `public` at T5 would expose production to all users before smoke passes). If L1 (`db_pre_request`) fails during staging rehearsal P-3, **do not enter cutover**; design, document, and rehearse a complete alternative pause plan (including maintenance gating for reads, Storage/Auth blocking, smoke isolation, and schema-cache reload) separately before cutover approval.

---

## 3. T-1 checklist and GO-0

All items are recorded in the release ticket with UTC times. Any unchecked item is **NO-GO**.

| # | Check | Pass |
|---|---|---|
| T-1.1 | RC branch HEAD = `fbced95d…`, worktree clean; PR [#159](https://github.com/almona02/almona-portfolio-forge/pull/159) open, draft, unmerged at the same SHA; CI 30 green / 0 failing | exact |
| T-1.2 | **Re-read both Supabase GitHub integration toggles.** Production `shfsebdncjnncqqnewfj` and staging `apnmoevmvihfzcnttctx` → Settings → Integrations → GitHub: "Deploy to production" **OFF**, production branch `main`, automatic branching OFF. Screenshot each after reload; observer witnesses | both OFF; either ON → NO-GO (do not toggle under this sheet; re-run G-9 procedure) |
| T-1.3 | Re-record rollback targets: Vercel production deployment ID, Railway active deployment ID (confirm "Redeploy" available), current `admin-users` version (`v22`), whether `ticket-share-attachment` exists yet on prod (`absent`), Auth signup setting | recorded |
| T-1.4 | G-4 read-only drift checks repeated; zero unexpected prod changes since `fbced95d` replay | no drift |
| T-1.5 | Edge and Railway secrets present (runbook §3); `supabase` CLI / deploy auth ready for T3 | present |
| T-1.6 | Railway `DATABASE_URL`, `VITE_SUPABASE_DB_URL`, `VITE_SUPABASE_SERVICE_ROLE_KEY` inspected securely in Dashboard / redacting local check (§1.1); Vercel client env vars confirmed free of service-role keys | confirmed |
| T-1.7 | G-8 checklist (§8) complete: names, contacts, independence, customer consent, smoke allow-list user UUIDs | complete |
| T-1.8 | P-1…P-5 prerequisites (§9) recorded PASS, including **measured** P-4 hosted restore duration `R_p4_measured`, derived `R_total`, `T2_start_latest`, and `T_rollback_latest` | PASS |
| T-1.9 | Choices C-1…C-5 (§10) decided in writing by the approver | decided |
| T-1.10 | Read-only S3-compatible Storage check (`shfsebdncjnncqqnewfj` & `apnmoevmvihfzcnttctx` → Storage → S3 settings / `/storage/s3-access-keys`): record `s3Protocol.enabled` and key count (`0` keys or T0 revocation / disablement staged, §1.4) | recorded |

**GO-0:** release owner and approver sign. Independent observer confirms T-1.2 and P-1…P-4 records.

---

## 4. T1 — Fresh cutover recovery set (replaces PITR)

PITR availability is unverified, so it is **not** used. The earlier G-1 backup (`almona-prod-20261202-185851-12fed1`) proves capability only and is **not** a recovery point for this cutover. At T1, after Q-b and before T2, the backup verifier creates and verifies a fresh cutover recovery set using the parametrized G-1 chain (P-2). All production contact is read-only.

1. Take reading **Q-c** (must satisfy all 4 quiescence pillars and match Q-b).
2. Capture database in one credentialed session (DPAPI entry by backup verifier, `SET default_transaction_read_only = on`, **including denial probe N7**):
   - globals (`--roles-only`); `pg_dump -Fc` full; baseline metrics snapshot; grant generator v2 (`aclexplode`); canonical ACL/owner recheck with `::text` columns; G-4 logical counts (tickets, machines, shares, NULL serials, per-bucket object counts).
3. Capture Storage: every object in every bucket via Storage API with size, MD5 (eTag) and SHA-256 manifest.
4. **Database ↔ Storage consistency check:** compare `storage.objects` rows exported inside the T1 dump against the downloaded Storage files: 1:1 object path coverage (0 missing, 0 extra), equal per-bucket counts, equal byte sizes, and MD5 matching single-part eTags.
5. Take reading **Q-d** (must match Q-c). Proves DB dump and Storage export come from the same frozen state.
6. Derive offline: v3 (remove `WITH GRANT OPTION` on self-grants) → v4 (`DO` block setting owner `postgres` on extension-member functions in `extensions` via exact `regprocedure`, `ALTER VIEW` on `pg_stat_statements*`, v3 body).
7. Restore into isolated `--internal` Docker container (event triggers last) and run full parity gates (22/22 baseline, 100% canonical ACL/owner/full-identity parity against T1 recheck, schemas/extensions/publications/triggers/roles equal, 0 invalid indexes, permission assertions pass, protected-set manifest unchanged before/after).
8. Storage filesystem round-trip: N/N objects with size, MD5 and SHA-256 equal at every hop.
9. Seal set read-only, write SHA-256 manifest, place second copy on separate medium, delete DPAPI credential file.
10. Backup verifier records `T1_RECOVERY_SET_VERIFIED` with dump/manifest hashes; observer witnesses. **GO-2.**

### 4.1 Recovery-time bounds, data-loss bounds & latest safe rollback-start point

| Measure | Bound / Formula | Basis / Note |
|---|---|---|
| Production capture (DB + Storage) | ≈10 min observed at baseline size (G-1: 6m15s dump + 3.5m Storage 88 objects / 53.6 MB) | G-1 T0 timings |
| Isolated local Docker restore + parity | ≈45 s (local container, localhost socket, 0 platform locks) | **Capability proof only — DO NOT infer production restore duration from 45 s** |
| **Hosted production restore + rollback (`R_total`)** | **Unmeasured until P-4.** Defined as `max(45 min, 1.5 × R_p4_measured)` where `R_p4_measured` is the end-to-end hosted restore + parity + Vercel/Railway rollback + smoke verify time measured in P-4 | Must be filled at P-4 before GO-0 |
| **Latest safe T2 start (`T2_start_latest`)** | `W_end − (75 min + R_total)` (for a 180-min window with 45-min floor `R_total`: **`W + 60 min`**) | Before T2 runs, abort takes ~10 min (`R2` + Railway T-1 redeploy) with 0 DB changes |
| **Latest safe rollback-start point (`T_rollback_latest`)** | **`W_end − R_total`** (for a 180-min window with 45-min floor `R_total`: **`W + 135 min`**) | If GO-5 is **not** signed by `T_rollback_latest`, **stop all forward work/repairs and execute full rollback immediately** so restoration finishes before `W_end` |
| Past-deadline rule | If rollback is triggered after `T_rollback_latest` (or exceeds `R_total`), keep L1–L6 **CLOSED** and immediately issue a maintenance-window extension notice | Never reopen writes on half-migrated or unverified state |
| Data-loss bounds | Before T5: **0 business writes** (quiescence-verified). During T5: smoke `PILOT-` rows/objects only. After T6: all post-T1 writes lost (requires approver consent). Always lost on restore: post-T1 auth sessions/refresh tokens | Proposal §5.2 + §2.3 |
| Preserved scope bounds | Storage = file-byte recovery (RLS/API state comes from DB restore); logical replication not exercised | G-1 bounds 1–2 |

---

## 5. Go/no-go checkpoints, sequence & smoke non-bypass proofs

W = window start (C-3); `W_end = W + 180 min` (unless lengthened before GO-0 to accommodate `R_p4_measured`).

| Step | Target (example for 180-min window, `R_total = 45 min`) | Action | Checkpoint |
|---|---|---|---|
| T-1 | W−60 → W | §3 checklist | **GO-0** |
| T0 | W → W+15 | Pause (§2.2) + probes N1–N6c, N8a/N8b, P1 | **GO-1:** quiescent (all 4 pillars, Q-a = Q-b) |
| T1 | W+15 → W+40 | Fresh recovery set (§4) + probe N7 | **GO-2:** `T1_RECOVERY_SET_VERIFIED`; Q-c = Q-d = Q-e |
| T2 | W+40 → W+60 (`T2_start_latest` W+60) | DB apply (§6.1) | **GO-3:** S2 (80 + 44 = 124 versions in `schema_migrations`, `lf_sha256` recorded), S3 (3 buckets private), S12 (scheduler OFF, actor NULL, `0` cron/net); Q-f taken |
| T3 | W+60 → W+65 | Edge deploy `ticket-share-attachment` (§6.2) | Function active; secrets present |
| T4 | W+65 → W+85 | Toggle re-read OFF, merge #159, Vercel + Railway deploy (§6.3) | **GO-4:** Vercel READY, Railway `/health` 200, new IDs recorded; production "Deploy to production" still OFF; **Q-g = Q-f** (no unexplained writes from new app/backend) |
| T5 | W+85 → W+125 | R1 smoke mode; smoke S1–S12 + non-bypass **SB-1..SB-6** | **GO-5:** S1–S12 PASS, SB-1..SB-6 PASS, observer PASS (hard stop by **`T_rollback_latest` W+135**) |
| T6 | W+125 → W+135 | R2 open (§2.4); monitor 30–60 min | Non-smoke write & upload succeed; `cutover_ops` removed; 0 errors |

### 5.1 Smoke-user non-bypass proofs (`SB-1`–`SB-6`, mandatory in T5 while `mode = 'smoke'`)

| # | Actor (allow-listed unless noted) | Attempted bypass | Expected proof |
|---|---|---|---|
| **SB-1** | `PILOT-CUST-1` | `SELECT`/`UPDATE` on `PILOT-CUST-2`'s `PILOT-` ticket | 0 rows / RLS denied (cross-tenant isolation intact) |
| **SB-2** | `PILOT-CUST-1` & `TECH-1` | Direct `PATCH /rest/v1/service_tickets` modifying `status`, `assigned_to`, or `priority` | Rejected by `enforce_governed_ticket_columns` trigger |
| **SB-3** | `PILOT-CUST-1` | `PATCH /rest/v1/profiles` setting `role = 'admin'` | Rejected by `protect_profile_privileges` trigger + RLS |
| **SB-4** | `TECH-2` (unassigned) | Read/insert internal note or report on `TECH-1`'s ticket | Denied by B4/B7 RLS & RPC guards |
| **SB-5** | `PILOT-CUST-1` | Upload to `ticket-attachments` under `PILOT-CUST-2`'s ticket path or unauthorized `machine-photos` | Denied by permissive bucket RLS (`cutover_write_gate_*` is `AS RESTRICTIVE`, never grants access) |
| **SB-6** | Non-allow-listed user; Admin (`admin-users` `change-role`); Anon signup; Scheduler check | REST write by non-smoke user; `service_role` RPC outside normalized `rpc/record_ticket_share_attachment_access`; signup; scheduler query | Non-smoke user HTTP 405 (`25006`); `admin-users` `change-role` HTTP 503 (`25006`); direct `service_role` RPC rejected (`405` `25006`); signup rejected (L3 OFF); S12 `enabled=false` |

---

## 6. Deployment order & exact migration transaction semantics

DB → edge → app. No new app sees the old schema, and L1–L6 remain closed throughout T2–T4.

1. **T2 database (`#1 → Package B → #2..#44`, 45 SQL files):**
   - **Transaction semantics (resolved from RC tree scan):** Static scan of all 45 frozen RC SQL files shows `0` `CONCURRENTLY` and `0` `ADD VALUE` statements, **but 32 of the 45 files contain explicit top-level `BEGIN; ... COMMIT;` blocks** (13 are single-statement / autocommit outside dollar-quoted blocks). Consequently, `psql --single-transaction` (`-1`) **cannot** wrap all 45 files atomically (each inner `COMMIT;` commits early).
   - Therefore, T2 executes **file-by-file via `psql -v ON_ERROR_STOP=1`** as `postgres` in exact version order (`#1 -> Package B -> #2..#44`), explicitly inserting `(version, name)` into `supabase_migrations.schema_migrations` for each of the 44 migration files (`#1` and `#2..#44`, reaching `80 + 44 = 124` rows) and logging Package B (`docs/operations/slice0/staging_service_tickets_rls.sql`, `lf_sha256` `3d1ebb991d7c9364293d4fb7e9bf298f8d050394bbb63f8cbcced2e905ea526f`) in the release ticket. Any failure at step `k` triggers the T2 rollback (§7).
2. **T3 edge:** deploy `ticket-share-attachment` from `fbced95d` to `shfsebdncjnncqqnewfj`. `admin-users` is unchanged and is not deployed.
3. **T4 app:**
   1. Re-read production "Deploy to production" toggle as OFF (screenshot).
   2. Mark PR [#159](https://github.com/almona02/almona-portfolio-forge/pull/159) ready and merge to `main`.
   3. Wait for Vercel production deployment READY; record new deployment ID.
   4. Wait for Railway `almona-portfolio-forge` rebuild/startup (ending L4) and `/health` HTTP 200; record new deployment ID.
   5. Take reading **Q-g** (must match **Q-f**). Make no other merges to `main` until after T6.

---

## 7. Rollback triggers and stop authority

| Phase | Trigger | Action | Data-loss bound |
|---|---|---|---|
| T0–T1 | Gate install fails; any denial probe succeeds; not quiescent by W+20; T1 not verified | Abort: R2 resume, restore signups, redeploy Railway T-1 ID. Zero DB changes | 0 |
| T1–T2 | Q-c/Q-d/Q-e mismatch | HOLD; identify writer; redo T1 or abort before `T2_start_latest` | 0 |
| T2 | Any migration error; GO-3 fails | Keep gate closed. Restore from T1 set per C-2; verify parity against T1 recheck; R2 resume on old app + redeploy Railway T-1 ID; abort merge | 0 business writes |
| T3 | Signing/secret defect | Forward-fix inside window before `T_rollback_latest`, or revert edge function and run T2 rollback. Never set any bucket `public = true` | 0 |
| T4 | Vercel not READY; Railway `/health` ≠ 200; toggle found ON; Q-g ≠ Q-f unexplained | Vercel instant rollback + Railway redeploy (T-1 IDs) **and** DB restore from T1 (old app cannot run on new schema); gate stays closed until verified | 0 |
| T5 | S2–S5, S12, or any SB-1..SB-6 FAIL; observer FAIL; cross-customer exposure; or **clock hits `T_rollback_latest` without GO-5** | **Immediate stop of forward work.** Full T4 rollback inside remaining window budget (`R_total`) | Smoke `PILOT-` data only |
| T5 | S6–S11 FAIL before `T_rollback_latest` | Release owner decides forward-repair vs full rollback; must finish or trigger rollback by `T_rollback_latest` | Smoke data only |
| After T6 | Proposal §7.3 stop criteria | Stop pilot; forward-repair; schema rollback requires approver consent (loses all post-T1 writes) | All post-T1 writes |

**Release owner's stop authority:**

- Sole authority to stop at any step without consultation, keeping L1–L6 closed until rollback or GO is complete.
- Nobody else may lift the gate, merge, deploy, or apply migrations.
- Two binding non-overridable stops: **observer FAIL** and **backup verifier "not verified"** at T1.
- Approver cannot override a stop or order continuation past `T_rollback_latest`. Resuming after an abort requires a fresh GO-0.

---

## 8. G-8 — Named-role checklist

Names are intentionally blank; approver fills them before T-1. Release owner, approver, backup verifier, and independent observer must be **four distinct people**. Observer holds no production credentials.

| Role | Name | Contact during window | Holds | Window duties | Independence / condition | Confirmed |
|---|---|---|---|---|---|---|
| Release owner | | | Supabase DB `postgres` + dashboard, Vercel, Railway, GitHub merge | Executes T-1…T6; sole stop authority; records IDs, versions, hashes | ≠ approver, verifier, observer | ☐ |
| Approver | | | None during window (sign-off only) | Decides §10; signs GO-0; consents to any post-T6 restore | ≠ release owner | ☐ |
| Backup verifier | | | DB credential used only in read-only sessions + Storage service key, for T1 only (DPAPI entry, deleted after) | Runs and signs §4 + probe N7; binding "not verified" stop | ≠ release owner, observer | ☐ |
| Support / manager | | | App account (smoke allow-list) | N2 probe; S6/S8 smoke; same-day pilot anomaly reports | — | ☐ |
| Technician 1 | | | App account (smoke allow-list) | S7–S9 smoke | — | ☐ |
| Technician 2 | | | App account (smoke allow-list) | S7–S9 smoke; SB-4 unassigned probe | — | ☐ |
| Pilot customer 1 | | | Existing app account (smoke allow-list) | N1/N3/P1 probes; S4/S5; SB-1/2/3/5 | Consent: date ____, method ____, scope ____ | ☐ |
| Pilot customer 2 | | | Existing app account (smoke allow-list) | S4 isolation pair; S5; SB-1 | Consent: date ____, method ____, scope ____ | ☐ |
| Pilot customer 3 (optional) | | | Existing app account | Pilot use only | Consent: date ____, method ____, scope ____ | ☐ |
| Independent observer | | | No production credentials | Witnesses T-1.2, probes, GO-2, smoke S1–S12 + SB-1..6; written PASS/FAIL (binding FAIL) | ≠ release owner, verifier | ☐ |

---

## 9. Prerequisites before T-1 (rehearsal & communications)

| # | Prerequisite | Evidence required |
|---|---|---|
| **P-1** | G-7: independent review (Spark) bound to `fbced95d`, this decision sheet, and the rehearsal package | Written verdict |
| **P-2** | Parametrize the G-1 scripts (remove hard-coded `185851` paths), consolidate T1 reads into one read-only session, add DB↔Storage 1:1 consistency check (§4.4), and execute Phase R-2 on staging | Staging run record + timings |
| **P-3** | Execute the bounded staging rehearsal ([`FIRST_PILOT_CUTOVER_REHEARSAL_PACKAGE.md`](./FIRST_PILOT_CUTOVER_REHEARSAL_PACKAGE.md)) with the observer: Appendix A PAUSE (explicitly recording `v_path`, pooled-connection pickup latency sweep, and Check R-1.B L2b trigger outcome), probes N1–N8b/P1 with exact observed codes + `0` writes, multi-pillar quiescence under Auth logins/refreshes, Track A 45-step sequence on disposable prod-shaped PG17 with `cutover_ops` installed + Track B staging stamp/object mapping, edge/app deploy order, SMOKE mode (`S1–S12` + `SB-1..SB-6`), RESUME in strict order, and `slice0-api` restore/healthcheck | Signed rehearsal record; Appendix A SHA-256, `v_path`, pickup latency & L2b outcome pinned |
| **P-4** | Rehearse the proposed C-2(a) in-place recovery procedure end-to-end on a **dedicated disposable hosted non-production Supabase project** (never reset shared staging `apnmoevmvihfzcnttctx` or touch `SLICE0-*` fixtures; request user/approver approval before provisioning any billable target, §2.3 of rehearsal package) and measure `R_p4_measured`, setting `R_total`, `T2_start_latest`, and `T_rollback_latest` in §4.1, followed by mandatory disposal of the disposable target | Measured restore report + disposal verification |
| **P-5** | Communications: staff and pilot customers notified ≥24 h before W | Sent notice |

---

## 10. Unresolved choices (approver)

| # | Choice | Options | Recommendation |
|---|---|---|---|
| **C-1** | G-5 write-pause design | (a) Adopt §2 L1–L6 + Appendix A as written, verified by staging rehearsal P-3; (b) a named, separately rehearsed alternative. (Removing `public` from Data API exposed schemas is **not** an ad-hoc fallback; using it requires its own separate end-to-end rehearsal covering read handling, Storage/Auth blocking, smoke isolation, and schema-cache restore before T-1) | (a) |
| **C-2** | Production restore method (replaces PITR) & P-4 target approval | (a) In-place restore of the T1 recovery set into `shfsebdncjnncqqnewfj` inside the window (app schemas + data + parity gates vs T1 recheck); (b) restore into a new Supabase project and repoint Vercel/Railway/edge config (changes URLs/keys). **Rehearsal direction:** P-4 rehearses C-2(a) on a dedicated disposable hosted non-production project (`eu-west-3`, PG17), **never** resetting shared staging `apnmoevmvihfzcnttctx`. Note `almona02's Org` (`free` plan) already holds `2/2` active Free projects; creating a 3rd active project there requires approving a billable Pro upgrade (`$25/mo` + `$0.01344/hr` compute) unless an unencumbered `$0` Free slot is provided externally | (a), timed in P-4 on dedicated disposable target after cost approval |
| **C-3** | Maintenance window date, start (`W`) and end (`W_end`) | Proposal suggests Friday 07:00–10:00 Cairo (UTC+2, 180 min). Must satisfy `T_cutover_est (~125 min) + R_total <= W_end - W`; lengthen window if P-4 `R_p4_measured` requires `R_total > 55 min` | Set after P-4 & GO-0 inputs |
| **C-4** | P5 impact: 6 of 381 `fabricator_profiles` thumbnails stop loading publicly once `profile-thumbnails` becomes private (proposal §13.3) | (a) Accept until signed-URL follow-up; (b) require fix first (mints a new RC) | (a) |
| **C-5** | User-facing maintenance banner during pause | (a) None (writes fail with maintenance error); (b) Vercel maintenance page/banner for non-roster users T0→T6 (requires its own deployment/rehearsal) | (a) |

*(Earlier C-3 "T2 single-transaction vs file-by-file" is resolved by RC inspection in §6: file-by-file `ON_ERROR_STOP=1` with T1 restore on failure.)*

---

## Appendix A — Gate SQL (draft; staging rehearsal P-3 required; not executed)

> **Known defect `R1-F1` (staging R-1):** as written, the L2b trigger below blocks Storage's internal post-upload row write in `smoke` mode, so every Storage upload fails there, including allow-listed users. Closed mode is unaffected. The proposed correction A.1 **FAILED** its bounded staging recheck ([`FIRST_PILOT_CUTOVER_STORAGE_FINALIZATION_PROPOSAL.md`](./FIRST_PILOT_CUTOVER_STORAGE_FINALIZATION_PROPOSAL.md) §9) and is not adopted. Option P (L2b closed through backup/migrations, privileged writers including Railway kept stopped through the Storage smoke) is recorded as the preferred design **pending Spark review and not authorized for execution** in [`FIRST_PILOT_CUTOVER_STORAGE_SMOKE_DECISION_AMENDMENT.md`](./FIRST_PILOT_CUTOVER_STORAGE_SMOKE_DECISION_AMENDMENT.md); it would move the Railway redeploy now in §5/§6 (T4) to the reopening point. This Appendix and §5/§6 are unchanged.

```sql
-- PAUSE (T0), release owner as postgres
BEGIN;
CREATE SCHEMA cutover_ops;
REVOKE ALL ON SCHEMA cutover_ops FROM PUBLIC;
GRANT USAGE ON SCHEMA cutover_ops TO anon, authenticated, service_role;

CREATE TABLE cutover_ops.write_gate (
  singleton  boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  mode       text NOT NULL CHECK (mode IN ('closed', 'smoke')),
  changed_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO cutover_ops.write_gate (mode) VALUES ('closed');

CREATE TABLE cutover_ops.smoke_allowlist (user_id uuid PRIMARY KEY);
REVOKE ALL ON cutover_ops.write_gate, cutover_ops.smoke_allowlist
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION cutover_ops.smoke_actor_allowed() RETURNS boolean
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM cutover_ops.write_gate WHERE mode = 'smoke')
     AND coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', current_user) = 'authenticated'
     AND auth.uid() IS NOT NULL
     AND EXISTS (SELECT 1 FROM cutover_ops.smoke_allowlist WHERE user_id = auth.uid())
$$;

CREATE FUNCTION cutover_ops.rest_write_gate() RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_method text := current_setting('request.method', true);
  v_path   text := ltrim(coalesce(current_setting('request.path', true), ''), '/');
  v_role   text := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', current_user);
BEGIN
  IF v_method IN ('GET', 'HEAD', 'OPTIONS') THEN
    RETURN;
  END IF;
  IF cutover_ops.smoke_actor_allowed() THEN
    RETURN;
  END IF;
  IF v_role = 'service_role'
     AND v_path = 'rpc/record_ticket_share_attachment_access'
     AND EXISTS (SELECT 1 FROM cutover_ops.write_gate WHERE mode = 'smoke') THEN
    RETURN;
  END IF;
  RAISE EXCEPTION 'ALMONA maintenance: writes are paused' USING ERRCODE = '25006';
END
$$;

-- L2b trigger function for storage.objects (blocks even service_role / supabase_storage_admin Storage writes)
-- Staging rehearsal P-3 verifies whether supautils permits CREATE TRIGGER on storage.objects.
CREATE FUNCTION cutover_ops.storage_write_gate_fn() RETURNS trigger
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF cutover_ops.smoke_actor_allowed() THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  RAISE EXCEPTION 'ALMONA maintenance: storage writes are paused' USING ERRCODE = '25006';
END
$$;

REVOKE ALL ON FUNCTION cutover_ops.smoke_actor_allowed(), cutover_ops.rest_write_gate(), cutover_ops.storage_write_gate_fn() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cutover_ops.smoke_actor_allowed(), cutover_ops.rest_write_gate()
  TO anon, authenticated, service_role;

-- L2a: RESTRICTIVE RLS policies (anon / authenticated)
CREATE POLICY cutover_write_gate_insert ON storage.objects AS RESTRICTIVE
  FOR INSERT TO anon, authenticated WITH CHECK (cutover_ops.smoke_actor_allowed());
CREATE POLICY cutover_write_gate_update ON storage.objects AS RESTRICTIVE
  FOR UPDATE TO anon, authenticated
  USING (cutover_ops.smoke_actor_allowed()) WITH CHECK (cutover_ops.smoke_actor_allowed());
CREATE POLICY cutover_write_gate_delete ON storage.objects AS RESTRICTIVE
  FOR DELETE TO anon, authenticated USING (cutover_ops.smoke_actor_allowed());
COMMIT;

-- L2b: test in P-3 whether hosted supautils allows postgres to attach this trigger on storage.objects
CREATE TRIGGER cutover_storage_write_gate
  BEFORE INSERT OR UPDATE OR DELETE ON storage.objects
  FOR EACH ROW EXECUTE FUNCTION cutover_ops.storage_write_gate_fn();

ALTER ROLE authenticator SET pgrst.db_pre_request = 'cutover_ops.rest_write_gate';
NOTIFY pgrst, 'reload config';

-- SMOKE (R1, start of T5)
INSERT INTO cutover_ops.smoke_allowlist (user_id) VALUES /* roster user IDs from the release ticket */;
UPDATE cutover_ops.write_gate SET mode = 'smoke', changed_at = now();

-- RESUME (R2, T6) — keep this exact order
ALTER ROLE authenticator RESET pgrst.db_pre_request;
NOTIFY pgrst, 'reload config';
-- verify a non-roster REST write succeeds, then:
DROP TRIGGER IF EXISTS cutover_storage_write_gate ON storage.objects;
DROP POLICY IF EXISTS cutover_write_gate_insert ON storage.objects;
DROP POLICY IF EXISTS cutover_write_gate_update ON storage.objects;
DROP POLICY IF EXISTS cutover_write_gate_delete ON storage.objects;
-- verify a non-roster Storage upload succeeds, then:
DROP SCHEMA cutover_ops CASCADE;
```

Note: because `storage.objects` policies apply to `anon`/`authenticated` and the L2b trigger touches only `storage.objects` DML, T2 DDL/migrations (`#1 → Package B → #2..#44` running as `postgres`) execute unobstructed. Because `cutover_ops` lives inside the database, any restore from the T1 recovery set restores the database in `'closed'` paused state; R2 then applies on completion.

## Appendix B — Quiescence reading (read-only)

```sql
SET default_transaction_read_only = on;
WITH biz_stats AS (
  SELECT schemaname, relname, n_tup_ins, n_tup_upd, n_tup_del
  FROM pg_stat_all_tables
  WHERE schemaname IN ('public', 'admin_private', 'storage', 'vault', 'supabase_migrations')
),
auth_stats AS (
  SELECT relname, n_tup_ins, n_tup_upd, n_tup_del
  FROM pg_stat_all_tables
  WHERE schemaname = 'auth'
),
client_sessions AS (
  SELECT
    pid,
    usename,
    application_name,
    host(client_addr) AS client_ip,
    state,
    (backend_xid IS NOT NULL) AS has_xid,
    left(query, 100) AS query_head,
    -- Permitted read-only/internal platform sessions WITHOUT trusting application_name alone:
    (
      (usename IN ('supabase_read_only_user', 'cli_login_supabase_read_only_user')
       AND backend_xid IS NULL
       AND state NOT LIKE 'idle in transaction%')
      OR (client_addr IN ('::1'::inet, '127.0.0.1'::inet)
          AND usename IN ('authenticator', 'supabase_auth_admin', 'supabase_storage_admin')
          AND backend_xid IS NULL
          AND state NOT LIKE 'idle in transaction%')
      OR (client_addr IN ('::1'::inet, '127.0.0.1'::inet)
          AND usename = 'pgbouncer'
          AND backend_xid IS NULL
          AND query = ';')
      OR (client_addr IN ('::1'::inet, '127.0.0.1'::inet)
          AND usename = 'supabase_admin'
          AND backend_xid IS NULL
          AND state NOT LIKE 'idle in transaction%'
          AND (
            query ~* '^\s*show\s+(archive_mode|server_version|max_connections)\s*;?\s*$'
            OR (query ~* '^\s*(select|with)\M'
                AND query !~* ';.*\S'
                AND query !~* '\m(insert|update|delete|merge|create|alter|drop|grant|revoke|truncate|copy|call|do|into|pg_terminate_backend|pg_cancel_backend|set_config|nextval|setval)\M'
                AND query ~* '\m(pg_stat_[a-z0-9_]+|pg_statio_[a-z0-9_]+|pg_wal_[a-z0-9_]+|pg_current_wal_[a-z0-9_]+|pg_database|pg_database_size|pg_settings|pg_replication_slots|pg_locks|pg_class|pg_tablespace|pg_is_in_recovery|pg_postmaster_start_time)\M')
          ))
    ) AS is_permitted_internal_ro
  FROM pg_stat_activity
  WHERE pid <> pg_backend_pid()
    AND backend_type = 'client backend'
)
SELECT
  now() AS read_at,
  -- Pillar 1: active enforcement & background-writer posture
  (SELECT mode FROM cutover_ops.write_gate) AS gate_mode,
  (SELECT array_to_string(s.setconfig, ',') FROM pg_db_role_setting s
     JOIN pg_roles r ON r.oid = s.setrole
    WHERE r.rolname = 'authenticator' AND s.setdatabase = 0) AS authenticator_config,
  (SELECT count(*) FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND policyname LIKE 'cutover\_write\_gate\_%') AS storage_gate_policies,
  (SELECT count(*) FROM pg_trigger t
     JOIN pg_class c ON c.oid = t.tgrelid
     JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'storage' AND c.relname = 'objects'
      AND t.tgname = 'cutover_storage_write_gate' AND t.tgenabled <> 'D') AS storage_gate_trigger,
  (SELECT count(*) FROM pg_extension WHERE extname IN ('pg_cron', 'pg_net', 'pgmq', 'wrappers')) AS bg_ext_installed,
  (SELECT count(*) FROM pg_namespace WHERE nspname IN ('cron', 'net', 'pgmq', 'supabase_functions', 'wrappers')) AS bg_schemas,
  (SELECT count(*) FROM pg_replication_slots) AS repl_slots,
  -- Pillar 2: active & idle-in-tx transactions / sessions (zero blind exemptions)
  (SELECT count(*) FROM pg_stat_activity WHERE pid <> pg_backend_pid() AND backend_xid IS NOT NULL) AS open_write_xacts,
  (SELECT count(*) FROM pg_stat_activity WHERE pid <> pg_backend_pid() AND state LIKE 'idle in transaction%') AS idle_in_tx_count,
  (SELECT count(*) FROM client_sessions WHERE client_ip IS NULL OR client_ip NOT IN ('::1', '127.0.0.1')) AS non_loopback_client_sessions,
  (SELECT count(*) FROM client_sessions WHERE NOT is_permitted_internal_ro) AS unexpected_client_sessions,
  (SELECT coalesce(json_agg(c ORDER BY pid), '[]'::json) FROM client_sessions c) AS non_self_client_sessions,
  -- Pillar 4a: direct business-table watermarks (all 11 inventory tables from §2.3)
  (SELECT count(*) FROM public.service_tickets) AS tickets_n,
  (SELECT max(updated_at) FROM public.service_tickets) AS tickets_max_upd,
  (SELECT count(*) FROM public.ticket_messages) AS msgs_n,
  (SELECT max(created_at) FROM public.ticket_messages) AS msgs_max_cre,
  (SELECT count(*) FROM public.ticket_shares) AS ticket_shares_n,
  (SELECT max(created_at) FROM public.ticket_shares) AS ticket_shares_max_cre,
  (SELECT count(*) FROM public.machines) AS machines_n,
  (SELECT max(updated_at) FROM public.machines) AS machines_max_upd,
  (SELECT count(*) FROM public.profiles) AS profiles_n,
  (SELECT max(updated_at) FROM public.profiles) AS profiles_max_upd,
  (SELECT count(*) FROM storage.objects) AS storage_obj_n,
  (SELECT max(updated_at) FROM storage.objects) AS storage_obj_max_upd,
  (SELECT count(*) FROM public.quotes) AS quotes_n,
  (SELECT max(updated_at) FROM public.quotes) AS quotes_max_upd,
  (SELECT count(*) FROM public.orders) AS orders_n,
  (SELECT max(updated_at) FROM public.orders) AS orders_max_upd,
  (SELECT count(*) FROM public.fabricator_projects) AS fab_projects_n,
  (SELECT max(updated_at) FROM public.fabricator_projects) AS fab_projects_max_upd,
  (SELECT count(*) FROM public.fabricator_positions) AS fab_positions_n,
  (SELECT max(updated_at) FROM public.fabricator_positions) AS fab_positions_max_upd,
  (SELECT count(*) FROM public.stock_movements) AS stock_movements_n,
  (SELECT max(created_at) FROM public.stock_movements) AS stock_movements_max_cre,
  -- Pillar 4b: supporting cumulative tuple fingerprint (non-auth/non-realtime)
  (SELECT stats_reset FROM pg_stat_database WHERE datname = current_database()) AS db_stats_reset,
  md5(string_agg(format('%s.%s:%s:%s:%s', schemaname, relname, n_tup_ins, n_tup_upd, n_tup_del),
                 ',' ORDER BY schemaname, relname)) AS business_write_fingerprint,
  sum(n_tup_ins + n_tup_upd + n_tup_del) AS business_write_total,
  -- Auth & platform activity separated (signups must stay flat; logins/refreshes accounted for)
  (SELECT count(*) FROM auth.users) AS auth_users_count,
  (SELECT max(created_at) FROM auth.users) AS auth_users_max_created,
  (SELECT coalesce(sum(n_tup_ins + n_tup_upd + n_tup_del), 0) FROM auth_stats) AS auth_platform_tuple_ops
FROM biz_stats;
```
