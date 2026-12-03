# First Pilot Cutover — Bounded Rehearsal Package (RC `fbced95d`)

**Status (updated 2026-12-03):** the §5A Option P staging rehearsal was **executed 2026-12-03** under the separate authorization recorded in the amendment (§7); results, findings (X-7 FAIL, not relabeled) and measured durations are in [`FIRST_PILOT_CUTOVER_STORAGE_SMOKE_DECISION_AMENDMENT.md`](./FIRST_PILOT_CUTOVER_STORAGE_SMOKE_DECISION_AMENDMENT.md) §9 and §2.10. Nothing else in this package (including `P-4`) has been executed or is authorized. Original status: READY FOR SPARK REVIEW. **Amendment D-1 (Option P)** is applied below (marked "D-1"): Railway restoration moves from the T4 simulation to the reopening validation (§5A), the Storage cases run with L2b dropped (§5), and the PILOT/REHEARSAL evidence rules and the staging candidate boot are added. Pending Spark review; **not authorized**. See [`FIRST_PILOT_CUTOVER_STORAGE_SMOKE_DECISION_AMENDMENT.md`](./FIRST_PILOT_CUTOVER_STORAGE_SMOKE_DECISION_AMENDMENT.md) §6 for the disposition map.
**Constraint:** Production (`shfsebdncjnncqqnewfj`), `main` (`e7a960f3`), PR [#159](https://github.com/almona02/almona-portfolio-forge/pull/159), and frozen RC `release/first-pilot-rc` @ `fbced95d9ba1bc71a9496324676501b2b46b4cf6` remain completely untouched. No scheduler activation, no merge, no production writes.

| Item | Target / Reference |
|---|---|
| Governing decision sheet | [`FIRST_PILOT_CUTOVER_DECISION_SHEET.md`](./FIRST_PILOT_CUTOVER_DECISION_SHEET.md) |
| Primary staging rehearsal DB | Supabase staging `apnmoevmvihfzcnttctx` (`PostgREST 14.18`; for hosted PostgREST/Storage/Auth/Edge/G-1 export + R1/R2 rehearsal; **never reset**, **preserve all `SLICE0-*` fixtures**) |
| Clean 45-step migration rehearsal DB | Disposable prod-shaped PG17 container (`80/80` base + `prod_shape_patch` + `cutover_ops` PAUSE pre-installed, for `#1 → B → #2..#44`) |
| Hosted C-2(a) restore rehearsal target | **Dedicated disposable hosted non-production Supabase project** (`eu-west-3`, PG17) provisioned only after explicit cost/target approval (§2.3) for `R_p4_measured` — **never shared staging `apnmoevmvihfzcnttctx`** |
| Staging backend / frontend | Railway `slice0-api` (`8f059e1f-6de9-43ba-a44a-d8e73bb67276` in `almona-slice0-staging`, `https://slice0-api-staging.up.railway.app`) + Vercel `almona-slice0` |
| Frozen RC tree (read-only input) | `release/first-pilot-rc` @ `fbced95d9ba1bc71a9496324676501b2b46b4cf6` |

---

## 0. Pre-rehearsal baseline checks (close assumptions before running)

Run these **before** Phase R-1:

1. **Confirm Railway DB & `VITE_*` bindings securely (never echo secrets):**
   - Already established via live logs (`16:58:56Z`–`19:46:31Z`), `network-flow`, `/health` (`19:48:14Z`), and `railway-agent`: `almona-portfolio-forge` queries/writes production Supabase `shfsebdncjnncqqnewfj.supabase.co` via `SUPABASE_URL` + `SUPABASE_SERVICE_KEY`; `DATABASE_URL` is a literal string failing DNS with `[Errno -2] Name or service not known` (`railway_postgresql: false`); no Railway Postgres service exists.
   - Operator check (Dashboard → `almona-portfolio-forge` → Variables, or local non-printing URI parser extracting only `scheme://host:port/db` with user/password/keys stripped): record in the rehearsal ticket (a) the exact unresolvable host inside `DATABASE_URL`, (b) whether `VITE_SUPABASE_DB_URL` is empty or unused, and (c) that Vercel production env vars (`almona-portfolio-forge`) do not expose any `VITE_` service-role key to client bundles.
2. **Background-writer pre-check (distinguish preload vs installed vs active jobs):**
   Run read-only on staging `apnmoevmvihfzcnttctx` (and re-run on prod at T0):
   ```sql
   SET default_transaction_read_only = on;
   SELECT name, setting FROM pg_settings
    WHERE name IN ('shared_preload_libraries', 'cron.database_name', 'wal_level');
   SELECT pid, backend_type, usename, application_name, host(client_addr) AS client_ip, state
     FROM pg_stat_activity
    WHERE backend_type <> 'client backend' OR application_name ~ '(cron|net|exporter)';
   SELECT e.extname, n.nspname AS ext_schema, e.extversion
     FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace
    WHERE e.extname IN ('pg_cron', 'pg_net', 'pgmq', 'wrappers', 'http', 'pg_graphql');
   SELECT nspname FROM pg_namespace
    WHERE nspname IN ('cron', 'net', 'pgmq', 'supabase_functions', 'wrappers');
   SELECT slot_name, plugin, active FROM pg_replication_slots;
   ```
   Pass rule: `pg_cron`/`pg_net` launcher PIDs from `shared_preload_libraries` may appear in `pg_stat_activity`, **and** `pg_extension` / `pg_namespace` must confirm whether any scheduler/HTTP/queue extension is actually installed; if `cron` or `net` exists anywhere, query `cron.job` (`active = true`) and `net.http_request_queue` directly before continuing.
3. **S3-compatible Storage read-only inventory & control-plane check:**
   - **Already verified read-only (2026-12-02):** `0` S3 SDK callers in `fbced95d`, `0` `S3_*`/`AWS_*` client env vars in `slice0-api`, `storage.s3_multipart_uploads = 0` & `storage.s3_multipart_uploads_parts = 0` on both prod and staging (`relrowsecurity = true`, `0` policies), and `0` `/storage/v1/s3` or `s3_multipart` events across `edge_logs`, `storage_logs`, and `postgres_logs` over the last 24h (`1,770 + 182 + 32` prod; `1,500 + 4 + 43` staging).
   - **Pre-rehearsal control-plane read:** Inspect Dashboard → Storage → Settings (`S3 Connection` / `S3 Access Keys`) on both `apnmoevmvihfzcnttctx` and `shfsebdncjnncqqnewfj` (or read-only Management API `GET /v1/projects/{ref}/config/storage` & `/storage/s3-access-keys`, never printing secrets) and record:
     - `s3Protocol.enabled` (`true` vs `false`)
     - `s3_access_keys` count (`0` vs `N`, since static S3 Access Keys bypass `storage.objects` RLS across all buckets)
     - Branch into R-1 probe `N8a` (always run, verifies S3 endpoint rejects session-token writes) and `N8b` (required if `s3Protocol.enabled = true` or any static keys exist: revoke/disable at pause and confirm `403`).

---

## 1. Phase R-1 — Write pause, multi-pillar quiescence & signed denial probes

**Target:** Staging `apnmoevmvihfzcnttctx` + `slice0-api` (`almona-slice0-staging`).

### 1.1 Install L1–L4 pause controls & collect explicit mechanism evidence

1. Record T-1 staging Auth signup toggle value, `s3Protocol.enabled` / key count (§0.3), and the active `slice0-api` deployment ID (`64673eff-c8aa-46a6-ad15-48a5f6cf754c` or current ID) + baseline `GET https://slice0-api-staging.up.railway.app/health` (`200`).
2. Connect as `postgres` (direct/Session pooler) and execute Decision Sheet **Appendix A (`PAUSE`)**, capturing stdout/errors and timing separately for **three mandatory evidence items**:
   - **Check R-1.A (`supautils` + PostgREST `db_pre_request` + `v_path` capture):** Verify `ALTER ROLE authenticator SET pgrst.db_pre_request = 'cutover_ops.rest_write_gate'` succeeds and takes effect after `NOTIFY pgrst, 'reload config'`. Also record the **literal `current_setting('request.path', true)` string** observed on staging (`PostgREST 14.18` vs prod `12.2.12`) for `/rest/v1/rpc/record_ticket_share_attachment_access` (e.g., via `postgres_logs` or a read-only rehearsal probe check), verifying normalized `v_path = ltrim(..., '/')` matches `'rpc/record_ticket_share_attachment_access'`.
   - **Pooled-connection pickup latency sweep:** Immediately after `NOTIFY pgrst, 'reload config'` (start `t = 0`), fire a burst of **`>= 15` concurrent authenticated `POST /rest/v1/service_tickets` requests** (exercising PostgREST's connection pool) at `t = +0s, +5s, +15s, +30s, +60s` (up to `120s` max). Record the exact elapsed seconds **`measured_pickup_latency_pause`** until **`15/15` (100%)** fail specifically with **HTTP `405`, `"code": "25006"`** (zero pass-throughs, zero generic `500`s).
   - **Check R-1.B (L2b `supautils` + `CREATE TRIGGER ON storage.objects` outcome) — D-1 erratum: R-1 recorded this as ACCEPTED on staging** (trigger created and enforcing in closed mode). Re-record it in any later run: record explicitly as a pinned verdict (`ACCEPTED` vs `REFUSED` + exact SQLSTATE/message) whether hosted `postgres` can execute `CREATE TRIGGER cutover_storage_write_gate BEFORE INSERT OR UPDATE OR DELETE ON storage.objects`.
     - If **ACCEPTED**: L2b trigger blocks even `service_role` and `supabase_storage_admin` writes to `storage.objects` (`N6c` returns `25006`).
     - If **REFUSED**: record the exact SQLSTATE/message; W5 (`service_role` Storage) is closed in cutover by removing the Railway deployment T0→T4 (L4), verifying Edge Functions perform zero Storage writes, locking down `service_role` keys (L6), and auditing `storage.objects` + Railway HTTP logs T4→T6.
3. Dashboard (staging): set "Allow new users to sign up" = **OFF** (L3); if any static S3 Access Keys exist (§0.3), revoke them or disable S3 protocol.
4. Railway (`almona-slice0-staging` → `slice0-api`): remove/stop active deployment (L4), record UTC timestamp. **D-1 (A6/B5):** first record the staging writer inventory (every web/worker/beat process, deploy trigger, Redis wiring and scheduled work, direct DB connections; amendment §2.5) and the stopped-state evidence for each process; absence of traffic is not containment.

### 1.2 Multi-pillar quiescence check (`Q-a`, wait ≥5 min, `Q-b`)

Wait `max(2 min, 2 × measured_pickup_latency_pause)` after step 4, run Decision Sheet **Appendix B** in a read-only session (`SET default_transaction_read_only = on`) for **Q-a**, execute all probes in §1.3, wait ≥5 minutes (performing **normal read-only browser browsing + one existing-user login/token refresh** during the 5 minutes to deliberately exercise Auth/platform activity!), then run **Q-b**.

**Pass criteria (all 4 pillars must hold):**
1. **Enforcement state:** `gate_mode = 'closed'`, `authenticator_config` contains `pgrst.db_pre_request=cutover_ops.rest_write_gate`, `storage_gate_policies = 3`, `storage_gate_trigger` matches Check R-1.B (`1` if accepted, `0` if refused), `bg_ext_installed = 0`, `bg_schemas = 0`, `repl_slots = 0`.
2. **Active/open transactions & zero blind session exemptions:** `open_write_xacts = 0`, `idle_in_tx_count = 0`, `non_loopback_client_sessions = 0`, and `unexpected_client_sessions = 0` (no exemption by `application_name` alone; no blanket `supabase_admin`/`postgres` exemption), plus observer inspection of the full `non_self_client_sessions` JSON list.
3. **Signed denial probes + P1:** pre-flight auth sanity passes (`200`), every probe in §1.3 fails with its specific enforcement code + `0` writes (never `500`/`401`/`404`-on-valid-target/`502`), and `P1` succeeds (`200`).
4. **Business stability vs Auth/platform accounting:**
   - All **11** direct business watermarks (`service_tickets`, `ticket_messages`, `ticket_shares`, `machines`, `profiles`, `storage.objects`, `quotes`, `orders`, `fabricator_projects`, `fabricator_positions`, `stock_movements`) and `business_write_fingerprint` / `business_write_total` (`db_stats_reset` unchanged) are **identical** between `Q-a` and `Q-b`.
   - `auth_users_count` and `auth_users_max_created` are **identical** (zero signups), while `auth_platform_tuple_ops` incrementing from the deliberate login/refresh test is **expected and recorded** separately.

### 1.3 Signed denial probe matrix (staging execution record)

**Mandatory pre-flight auth & endpoint sanity (run before probes):** confirm `STG-CUST-1` & `STG-SUPPORT-1` pass `P1` (`GET /rest/v1/service_tickets?select=id&limit=1` → HTTP `200`), `STG-ADMIN-1` passes `POST /functions/v1/admin-users` (`operation: 'list'` → HTTP `200`), and `service_role` passes `GET /rest/v1/service_tickets?select=id&limit=1` → HTTP `200`. **Any `401` invalid JWT, generic `500`, `404` missing endpoint/bucket, or `502` invalidates a denial probe.** Record exact `Observed HTTP Status`, `Observed JSON/Error Code & Message`, and `Row/Object Delta (= 0)` for every row:

| Probe | Actor / Channel | Request | Required enforcement proof (observed code + 0 writes) |
|---|---|---|---|
| **N1** | Valid `STG-CUST-1` JWT | `POST /rest/v1/service_tickets` (`title: 'REHEARSAL-N1'`) | **HTTP `405`**, `"code": "25006"`, `"ALMONA maintenance: writes are paused"`; `tickets_n` delta = `0` |
| **N1b** | Valid `anon` key | `POST /rest/v1/service_tickets` | **HTTP `405`**, `"code": "25006"`; `tickets_n` delta = `0` |
| **N2** | Valid `STG-SUPPORT-1` JWT | `POST /rest/v1/rpc/govern_ticket_assign` | **HTTP `405`**, `"code": "25006"` (gate fires pre-RPC); `0` writes |
| **N2b** | Valid `STG-CUST-1` JWT | `POST /graphql/v1` (or `/rest/v1/rpc/graphql`) mutation | **HTTP `405`** (`"code": "25006"`) if `pg_graphql` installed; if `pg_graphql` is uninstalled on staging, record exact `404`/`PGRST202` state separately (never cite uninstalled `404` as L1 proof) |
| **N3** | Valid `STG-CUST-1` JWT | Storage upload to `ticket-attachments` (`REHEARSAL-N3.txt`) | **HTTP `400`/`403`** with RLS `"new row violates row-level security policy"` (or `25006` if L2b fires first); `storage_obj_n` delta = `0` (not `401`/`404`/`500`) |
| **N3b** | Valid `STG-CUST-1` JWT | Storage `DELETE` / `PUT` on existing `REHEARSAL-` object | Denied (`400`/`403` RLS or `25006` trigger, or documented existing-object ownership policy + `0` delta) |
| **N4** | Anonymous | `POST /auth/v1/signup` (`rehearsal+<ts>@example.com`) | **HTTP `400`/`403`/`422`** containing `"Signups not allowed"`; `auth_users_count` delta = `0` |
| **N5** | Unauthenticated | `GET https://slice0-api-staging.up.railway.app/health` | Railway deployment state confirmed `REMOVED` **and** `/health` returns non-200 (`404`/`502`) |
| **N6a** | Valid `STG-ADMIN-1` JWT (`list` verified `200` first) | `POST /functions/v1/admin-users` (`operation: 'change-role'`) | **HTTP `503`** (`"Role change failed..."`) **paired with `postgres_logs` / `N6b` confirming SQLSTATE `25006`** on `admin_change_user_role`; `profiles.role` & `admin_audit_log` delta = `0` |
| **N6b** | Valid `service_role` key (`GET` verified `200` first) | `POST /rest/v1/service_tickets` (`REHEARSAL-N6b`) | **HTTP `405`**, `"code": "25006"` (proves `service_role` PostgREST is blocked); `0` rows |
| **N6c** | Valid `service_role` key | Storage upload to `ticket-attachments` or `profile-thumbnails` on staging (`REHEARSAL-N6c.txt`; `reports` on prod — `reports` does not exist on staging `apnmoevmvihfzcnttctx`) | If **Check R-1.B ACCEPTED**: rejected with `25006` `"ALMONA maintenance: storage writes are paused"` & `0` objects. If **Check R-1.B REFUSED**: record refusal SQLSTATE, delete test object, document W5 reliance on L4 + L6 |
| **N7** | Backup verifier (`postgres` in `default_transaction_read_only = on`) | `INSERT INTO public.service_tickets ...` | SQLSTATE **`25006`**: `cannot execute INSERT in a read-only transaction`; `0` rows |
| **N8a** | S3 Session Token (`project_ref` + `anon` + `STG-CUST-1` JWT) | S3 `PutObject` & `CreateMultipartUpload` to `https://apnmoevmvihfzcnttctx.storage.supabase.co/storage/v1/s3` | Denied (`403 AccessDenied`/RLS or disabled S3 response, **not** `500`/network typo); `storage.objects` & `storage.s3_multipart_uploads` delta = `0` |
| **N8b** | Static S3 Access Key (ONLY if §0.3 found `s3Protocol.enabled = true` or `>0` keys) | S3 `PutObject` & `CreateMultipartUpload` after T0 key revocation / S3 disable | **HTTP `403`** (`InvalidAccessKeyId` / `AccessDenied`); `storage.objects` & `storage.s3_multipart_uploads` delta = `0` |
| **P1** | Valid `STG-CUST-1` JWT | `GET /rest/v1/service_tickets?select=id&limit=1` | **HTTP `200`** (reads preserved while writes blocked) |

### 1.4 Separate fallback track (`R-1-FALLBACK` — ONLY if Check R-1.A fails)

Do **not** improvise removing `public` from Data API exposed schemas during cutover. If Check R-1.A (`pgrst.db_pre_request`) fails on hosted Supabase:
1. **Abort this rehearsal track** (execute **§6.1 Failure-exit handling** and stop).
2. Author and execute a dedicated separate rehearsal covering: (i) maintenance page / read degradation handling when `public` is unexposed, (ii) independent Storage + S3 + Auth blocking, (iii) how T5 smoke runs without exposing `public` to general customers, and (iv) re-exposing `public` + `NOTIFY pgrst, 'reload schema'` verification.

---

## 2. Phase R-2 — Fresh recovery capture, DB↔Storage consistency & hosted restore timing (`P-2` & `P-4`)

### 2.1 Parametrize G-1 scripts (before running)

Before executing R-2, update `.artifacts/g1-backup/` scripts (not part of the RC tree) so they accept run-time parameters with **no hard-coded `20261202-185851-12fed1` paths**:
- Parameterize `ProjectRef`, `PoolerHost`, `BackupDir`, `OutDir`, and `GrantSupplementDir` across `run-g1-backup-restore.ps1`, `run-g1-acl-recheck.ps1`, and `derive-supplement-v4.ps1`.
- Consolidate T1's read-only DB capture (`01_globals_roles.sql`, `02_prod_full.dump`, baseline metrics, v2 `aclexplode` grant query, canonical `::text` ACL/owner recheck, and G-4 logical counts) into **one** DPAPI-authenticated `SET default_transaction_read_only = on` session (with `N7` executed first) so credentials are entered once and deleted in `finally`.
- Add the automated **DB ↔ Storage consistency check** step comparing the dump's `storage.objects` inventory against the Storage API download manifest.

### 2.2 Staging capture & isolated Docker verification (`P-2`)

1. Run **Q-c** on staging `apnmoevmvihfzcnttctx` (must match `Q-b`).
2. Run the consolidated single-session staging DB export + Storage API export + G-4 logical counts (`service_tickets`, `machines`, `ticket_shares`, NULL serials, per-bucket object counts).
3. Run the **DB ↔ Storage consistency check** (0 missing files, 0 extra files, per-bucket counts equal, byte sizes equal, single-part eTags = MD5).
4. Run **Q-d** immediately after Storage export (`Q-d` must match `Q-c` across all 4 pillars).
5. Derive offline `v3 → v4` grant/ownership supplement.
6. Run isolated `--internal` Docker restore (`almona-g1-iso-*`) + full canonical parity (100% equal owner, ACL, full identity, schemas, extensions, publications, event triggers, roles, 0 invalid indexes, permission assertions pass, protected manifest unchanged) + Storage filesystem round-trip (`N/N` equal). Delete DPAPI credentials in `finally`.

### 2.3 Hosted C-2(a) restore rehearsal (`P-4` — dedicated disposable target ONLY)

**Hard constraint:** **NEVER reset shared staging `apnmoevmvihfzcnttctx` and NEVER delete or modify retained `SLICE0-*` fixtures.** P-4 rehearses the proposed C-2(a) in-place recovery procedure exclusively on a **dedicated, disposable hosted non-production Supabase project** using the **staging** recovery set captured in §2.2 (zero production PII).

| Requirement | Verified details / constraints (2026-12-02) |
|---|---|
| **Target** | Dedicated disposable Supabase project `<p4_disposable_ref>` in **`eu-west-3`** on **Postgres 17** (matching `shfsebdncjnncqqnewfj` & `apnmoevmvihfzcnttctx`). **Not** `shfsebdncjnncqqnewfj`, **not** `apnmoevmvihfzcnttctx`, and **not** a development branch (branches require Pro + do not mirror standalone Storage+DB project restore parity cleanly). |
| **Cost & billable approval gate** | Read-only check (`list_organizations`, `list_projects`, `get_cost`): `almona02's Org` (`iuhujuoejbfydldnbqac`) is on the **`free` plan** and already uses **2/2 active Free project slots** (`almona02` and `almona02-staging`). `get_cost(project)` = `$0/mo`, `get_cost(branch)` = `$0.01344/hr`. Creating a 3rd active project inside `almona02's Org` therefore requires upgrading `almona02's Org` to **Pro (`$25/mo` + `$0.01344/hr` micro compute above the `$10` credit)**; a `$0` disposable Free project is only possible in a separate Free account/org with an unused Free quota slot (never pause prod or shared staging). **Mandatory gate: request and record explicit user/approver approval before provisioning any billable project or plan upgrade.** |
| **Access** | Disposable project direct/Session pooler `postgres` password (entered via DPAPI at runtime, deleted on exit); disposable project URL + `service_role`/`anon` keys for Storage upload/round-trip verification & PostgREST check; optional disposable Vercel preview / Railway rollback timing run against non-prod target IDs. |
| **Execution (`R_p4_measured`)** | Seed `<p4_disposable_ref>` to pre-T2 staging state, then run the exact **C-2(a) in-place recovery** from the §2.2 staging recovery set: terminate client backends, restore app schemas + data + `v4` supplement + event triggers (`ON_ERROR_STOP=1`), run canonical parity against §2.2 recheck, run Storage round-trip, verify PostgREST/Storage health & smoke check, and add measured Vercel/Railway rollback time. Record **`R_p4_measured`**, **`R_total = max(45 min, 1.5 × R_p4_measured)`**, **`T2_start_latest = W_end − (75 min + R_total)`**, and **`T_rollback_latest = W_end − R_total`**. If `125 min + R_total > 180 min`, record extended window duration for **C-3**. |
| **Disposal (mandatory exit gate)** | Immediately after recording `R_p4_measured` and parity receipts, **delete `<p4_disposable_ref>`** (`supabase projects delete` or Dashboard → Delete Project) to halt any hourly compute billing, confirm via `list_projects` that only `shfsebdncjnncqqnewfj` and `apnmoevmvihfzcnttctx` remain, confirm `apnmoevmvihfzcnttctx` `SLICE0-*` fixtures are untouched, and wipe temporary DPAPI files. |

---

## 3. Phase R-3 — Exact migration sequence (`#1 → Package B → #2..#44`) & staging object parity

Because staging `apnmoevmvihfzcnttctx` uses earlier chunked stamps (`67` stamps `20261110233314`–`20261121212744`, without `#44` prod-compat), Phase R-3 separates **Track A** (disposable prod-shaped PG17 clone for the exact 45-step RC chain + `cutover_ops` coexistence) from **Track B** (shared staging verification by approved stamp mapping and deployed objects — **never** an artificial 124-row assertion on staging).

### 3.1 Exact 45-step frozen RC manifest (`fbced95d`, LF-normalized SHA-256)

Every file below is applied **file-by-file** via `psql -v ON_ERROR_STOP=1` as `postgres` on the Track A disposable prod-shaped PG17 clone (`80/80` base + `prod_shape_patch` + `cutover_ops` PAUSE pre-installed). Exactly **`32` of the `45` files** contain explicit top-level `BEGIN; ... COMMIT;` transaction blocks outside dollar-quoted bodies (`13` are single-statement / autocommit), so `psql -1` cannot wrap the whole chain atomically; any failure requires T1 restore. Each migration step (`1` and `3..45`) inserts `(version, name)` into `supabase_migrations.schema_migrations` (`80 -> 124` rows); step `2` (`OPS-B`) is logged in the release ticket with its `lf_sha256` without creating an unnumbered migration row.

| Seq | Version / Tag | Frozen RC file (`fbced95d`) | `lf_sha256` | Internal tx |
|--:|---|---|---|---|
| 1 | `20261111010000` | `supabase/migrations/20261111010000_service_slice0_security_boundary.sql` | `b49a439bff6c94388167e820ee42dfbe32bf1ae162853abbbd1206569d00ac40` | `BEGIN/COMMIT` |
| 2 | `OPS-B` | `docs/operations/slice0/staging_service_tickets_rls.sql` | `3d1ebb991d7c9364293d4fb7e9bf298f8d050394bbb63f8cbcced2e905ea526f` | `BEGIN/COMMIT` |
| 3 | `20261111180000` | `supabase/migrations/20261111180000_machine_identity_pr1.sql` | `c66362e49eb49a89eb0486cca587c3a3de559b136d3035b5c5644d4ae8903f78` | single-stmt/autocommit |
| 4 | `20261111190000` | `supabase/migrations/20261111190000_machine_identity_missing_serial_plate_evidence.sql` | `878561f05a81ce867601397f058f5f3a3c7801b0beb6299ec4ca5834a7de2e4c` | single-stmt/autocommit |
| 5 | `20261111200000` | `supabase/migrations/20261111200000_staging_machine_photos_and_ticket_number.sql` | `0c240878845b8ad0bd13372903779518cc44f24e10ae898c53984e1ab577beef` | single-stmt/autocommit |
| 6 | `20261111210000` | `supabase/migrations/20261111210000_service_workflow_b1_data_contract.sql` | `5629fa455fac240eb4a5051e264cf10f482a409ad1a3c53768c20eaa411dae62` | `BEGIN/COMMIT` |
| 7 | `20261111220000` | `supabase/migrations/20261111220000_service_workflow_b2_assignment.sql` | `5cc58fce6cd1788e0243dedadf602b74a708174d83a005860c3bc6382b604cf1` | single-stmt/autocommit |
| 8 | `20261112150000` | `supabase/migrations/20261112150000_service_workflow_security_remediation.sql` | `23384c52bc1b9bdd85efc305c10e54d563f7b76857f4e3d445916216eabaec3a` | `BEGIN/COMMIT` |
| 9 | `20261112170000` | `supabase/migrations/20261112170000_service_tickets_staff_select_via_caller_role.sql` | `b3e56fe558dbef9a3d09fa29883a3b9cd52d6e1a9d668cbbd1c55eacf0ac528f` | `BEGIN/COMMIT` |
| 10 | `20261112171000` | `supabase/migrations/20261112171000_profiles_select_own_for_role_routing.sql` | `3abc821ab39c76c96d86217a66b20e9b3926d0cfc4a5763fe1380744ae22247b` | single-stmt/autocommit |
| 11 | `20261112171100` | `supabase/migrations/20261112171100_profiles_select_staff_directory_for_assignment.sql` | `e74b5d0566b3b2716bdd236cba8075f97fd9539616918e40cf398db131c49297` | single-stmt/autocommit |
| 12 | `20261112180000` | `supabase/migrations/20261112180000_service_workflow_b3_visit_execution.sql` | `3248d40a9d1c3a5f6ab1c0f7a30dafefd25c190cdc032dbfb6e6c328c4166172` | `BEGIN/COMMIT` |
| 13 | `20261112190000` | `supabase/migrations/20261112190000_service_workflow_b3_visit_corrections.sql` | `ea8100304af2de4a4725a9d6ab91049e4b992735d025d3d7919191d8ac0e771e` | `BEGIN/COMMIT` |
| 14 | `20261112194500` | `supabase/migrations/20261112194500_service_workflow_b3_safety_path_final.sql` | `227840626ef2aaf32f71aba5e2daf2a9922f904a0b75c6ad54fa064508122f35` | `BEGIN/COMMIT` |
| 15 | `20261112200000` | `supabase/migrations/20261112200000_service_workflow_b3_f_b3_02_ack_binding.sql` | `55e704410dd322ce57759fbe797ff4fdc785ee75b8d1d561a3fa36dd364a1f95` | `BEGIN/COMMIT` |
| 16 | `20261112201500` | `supabase/migrations/20261112201500_service_workflow_b3_f_b3_03_lock_order.sql` | `49304afcf469ba6d9bce1545b1d8b140393e83a82b70508fd2cac21efc0ca5f7` | `BEGIN/COMMIT` |
| 17 | `20261112210000` | `supabase/migrations/20261112210000_service_workflow_b4_report_submission.sql` | `4f04d4da09f5152b5aea27f2613f8d64d7219224714997a6643d12a9529e6433` | `BEGIN/COMMIT` |
| 18 | `20261113013000` | `supabase/migrations/20261113013000_service_workflow_b4_attachment_insert_definer.sql` | `6ddbf845f717bcebfd3489a650658bac105546d443871185c83f4eb6e18c1ab6` | `BEGIN/COMMIT` |
| 19 | `20261115120000` | `supabase/migrations/20261115120000_service_workflow_b5_manager_review.sql` | `1417c23a0f8a6d9762333f61764a125dcdfbbb867b02fe996f1239a8cf420693` | `BEGIN/COMMIT` |
| 20 | `20261115140000` | `supabase/migrations/20261115140000_service_workflow_b5_f_b5_01_02_correction.sql` | `544dd5c8cca2f3731d754b8a27e9aca4b4d02c7a5eda213bfaac55f0e46dbe89` | `BEGIN/COMMIT` |
| 21 | `20261115150000` | `supabase/migrations/20261115150000_service_workflow_b5_staging_b5_01_review_select.sql` | `18d75014c8ad118b59b1f002004b8bde5198b38240f5ef9ce3cece4600b4d12b` | `BEGIN/COMMIT` |
| 22 | `20261115160000` | `supabase/migrations/20261115160000_service_workflow_b6_acknowledgment_closure.sql` | `48c8b2f34adcaae2510ed16733f94db4d073a5c44fcf42837160ea8144672af1` | `BEGIN/COMMIT` |
| 23 | `20261115170000` | `supabase/migrations/20261115170000_service_workflow_b6_f_b6_03_05_correction.sql` | `7aec3d9396472fed8515f7b1b23ec25e3fbdec6e6ec8141ec5aa82b96e837828` | `BEGIN/COMMIT` |
| 24 | `20261115171000` | `supabase/migrations/20261115171000_service_workflow_b6_integrity_targeting.sql` | `8c0ac6f6730eb6ad116f6f71e79217bc07d6a8fbf4f9f22f929a3785873e21b3` | `BEGIN/COMMIT` |
| 25 | `20261115171100` | `supabase/migrations/20261115171100_service_workflow_b6_f_b6_08_reclose_auth.sql` | `97933727cbaf11937a1fb91e14a5753130cf2d95258a0c0e863a7278f4f92326` | single-stmt/autocommit |
| 26 | `20261115171200` | `supabase/migrations/20261115171200_service_workflow_b6_f_b6_09_event_seq_order.sql` | `c099f51ee612a768f11804f0a14e0fc4c69d22fb28e07e2be41bd46e0a2e0eec` | single-stmt/autocommit |
| 27 | `20261115180000` | `supabase/migrations/20261115180000_service_workflow_b7_share_audit.sql` | `5bd815922d1e841c6d4f5d8adb763c925165c255aab593baa993279c2a9d7a28` | `BEGIN/COMMIT` |
| 28 | `20261115181000` | `supabase/migrations/20261115181000_service_workflow_b7_f_b7_04_null_auth.sql` | `21c7352cbbe09df3c984622662150bf230f71ad4e448cdf0161bfaa0f5768fe1` | `BEGIN/COMMIT` |
| 29 | `20261116180000` | `supabase/migrations/20261116180000_service_routines_lane_a_authoring.sql` | `62255ac2329864f11aa19bf66eb72ff5a491935c8fd586820ea3c0cb9ccbbc1b` | `BEGIN/COMMIT` |
| 30 | `20261116213000` | `supabase/migrations/20261116213000_service_routines_lane_a_stg01_stale_conflict.sql` | `9ac82cd81a818874ec76f54a77cea0589941019afde2e310da8e04256093f13e` | single-stmt/autocommit |
| 31 | `20261117190000` | `supabase/migrations/20261117190000_service_routines_lane_b_job_pins.sql` | `3d39d6a2741a3519bbb5e144c1d4ff201048b224d1877b138f4b3c1423b223a0` | single-stmt/autocommit |
| 32 | `20261118120000` | `supabase/migrations/20261118120000_service_tickets_rls_enable_and_tech_header.sql` | `aaa139b258499c628afd1acce129200515385c3ece7e857467913a930d0ff3f9` | `BEGIN/COMMIT` |
| 33 | `20261118130000` | `supabase/migrations/20261118130000_service_routines_lane_c_checklist_execution.sql` | `f478689fc326a00e2ee1d1c5425404a8021becbe82fffedd6ddbb2fac581f21d` | `BEGIN/COMMIT` |
| 34 | `20261118140000` | `supabase/migrations/20261118140000_service_routines_lane_c_checklist_history_reader.sql` | `00e28a9145d261e66745e94c66ac5da10490fbee4cb532671afb11e0443f6415` | `BEGIN/COMMIT` |
| 35 | `20261118210000` | `supabase/migrations/20261118210000_service_coverage_recurrence.sql` | `226d4245ca806cc1cfa8e501c37881a7409fa8c1b07c43e9122ffe030239220d` | `BEGIN/COMMIT` |
| 36 | `20261118220000` | `supabase/migrations/20261118220000_service_coverage_f_cov_cap_1.sql` | `7f463441037eb83f3e6125870dd0d5849c8db47c59ef6dfe4c8bc06b2ad8e336` | `BEGIN/COMMIT` |
| 37 | `20261118230000` | `supabase/migrations/20261118230000_service_daily_ops_do1_staff_workspace.sql` | `cbb48f7a91eac61b9a5c2de716c951d625e3065acf9288c31764e20774e97e7b` | single-stmt/autocommit |
| 38 | `20261119190000` | `supabase/migrations/20261119190000_service_daily_ops_do2_technician_workspace.sql` | `fa9db26a4b3a7d8d6595c1eaeaa9d89b95c5303b2e417de875a95f9bdd81406f` | single-stmt/autocommit |
| 39 | `20261119200000` | `supabase/migrations/20261119200000_service_daily_ops_do3_customer_workspace.sql` | `55b02c37e82a89ed8dfe203718181b45215a8af419a791b1fabe22f5408e6e7c` | single-stmt/autocommit |
| 40 | `20261121003000` | `supabase/migrations/20261121003000_service_coverage_auto_generation_scheduler.sql` | `aeedf9ce1be9fe36f713b766daa640622f1ce63958869260e14e1dde995d0e70` | `BEGIN/COMMIT` |
| 41 | `20261121003100` | `supabase/migrations/20261121003100_service_coverage_scheduler_continuation_selection.sql` | `37b92a58fc866aca07cb404f78521228d9f19bf487732f51ca0d82acc561faf6` | `BEGIN/COMMIT` |
| 42 | `20261121220000` | `supabase/migrations/20261121220000_service_coverage_clock_triggered_wake_host.sql` | `dc6681a3454e13e34c6d67817540025a04c28fa031aae3cc13efab852ed66779` | `BEGIN/COMMIT` |
| 43 | `20261121223000` | `supabase/migrations/20261121223000_service_coverage_clock_wake_service_actor.sql` | `b8038880d741f4506cb0bae4e56e29146fba718c600aa05350353cc33c08d747` | `BEGIN/COMMIT` |
| 44 | `20261121224000` | `supabase/migrations/20261121224000_service_coverage_clock_wake_actor_binding.sql` | `aac9492646b3276eea3d035c9dd087f74a41faba819bc97688a3bf623308b131` | `BEGIN/COMMIT` |
| 45 | `20261121230000` | `supabase/migrations/20261121230000_service_prod_compatibility_p1_p6.sql` | `86f684bd43beae4570b4ded254204d5d710f036fd81517adb2b0f8716d3075f0` | `BEGIN/COMMIT` |

### 3.2 Track A vs Track B verification (GO-3 equivalent)

**Track A — Disposable prod-shaped PG17 clone (exact 45-step RC chain):**
- `supabase_migrations.schema_migrations` count = **`124`** (`80` base + `44` numbered RC migrations; `OPS-B` recorded in manifest without unnumbered row), latest version = `20261121230000_service_prod_compatibility_p1_p6`.
- `storage.buckets`: `ticket-attachments`, `machine-photos`, `profile-thumbnails` have `public = false`; `layout-thumbnails`, `service-visit-photos`, `used-machine-images` remain `public = true`.
- `public.service_coverage_scheduler_settings`: `enabled = false`, `execution_actor_id IS NULL`; `service_coverage_generation_runs` = `0`; `cron`/`net` schemas = `0`.
- `cutover_ops` (`mode = 'closed'`) remained intact through all 45 steps.

**Track B — Shared staging `apnmoevmvihfzcnttctx` (chunked stamp mapping + deployed objects; NEVER require 124 rows):**
- Verify `supabase_migrations.schema_migrations` against the **approved staging stamp mapping** (`80` pre-service stamps `< '20261110'` + **`67`** accepted chunked stamps `20261110233314_service_slice0_security_boundary_p1` through `20261121212744_service_coverage_clock_wake_actor_binding`, total `147` rows, `0` unexpected stamps; `#44` prod-compat `20261121230000` is intentionally prod-only). Map staging stamps against [`B7_RELEASE_READINESS_PACKET.md`](./B7_RELEASE_READINESS_PACKET.md) §4.1 and [`FIRST_PILOT_RELEASE_PROPOSAL.md`](./FIRST_PILOT_RELEASE_PROPOSAL.md) §4 / §13.
- Verify **deployed objects & state** directly on `apnmoevmvihfzcnttctx`:
  - All `27` service tables (`service_tickets`, `ticket_shares`, `service_jobs`, `service_visits`, `service_reports`, `service_acknowledgments`, `service_routines`, `service_machine_coverages`, `service_coverage_scheduler_settings`, `service_coverage_generation_runs`, etc.) exist with governed RLS enabled.
  - Core routines exist (`public.govern_ticket_transition`, `public.govern_ticket_assign`, `public.record_ticket_share_attachment_access`, `public.admin_change_user_role`, `public.invoke_coverage_generation_wake`, `public.run_coverage_generation_wake` [procedure], `admin_private.coverage_scheduler_clock_wake`).
  - `S3`: `ticket-attachments`, `machine-photos`, `profile-thumbnails`, `yilmaz-export-artifacts` = `public = false`; `service-visit-photos`, `used-machine-images` = `public = true` (`reports` bucket is prod-only and absent on staging).
  - `S12`: `service_coverage_scheduler_settings.enabled = false`, retained `execution_actor_id = 'b5000000-a611-4000-8000-00000000a611'` preserved unchanged (do not clear retained staging fixture; Track A / prod expects `IS NULL`), `0` unintended `generation_runs`, `0` `cron`/`net` schemas.
- Capture **Q-f** (Appendix B) on staging `apnmoevmvihfzcnttctx` as the pre-R-4 baseline.

---

## 4. Phase R-4 — App & Edge deployment order (while gate stays CLOSED)

Exercise the exact T3 → T4 sequence against **staging** targets (never production or PR #159):

1. **T3 (Edge first):** Deploy `ticket-share-attachment` from frozen RC `fbced95d` to staging `apnmoevmvihfzcnttctx` (`supabase functions deploy ticket-share-attachment --project-ref apnmoevmvihfzcnttctx`, `--no-verify-jwt` matching `verify_jwt: false` in staging). Confirm function version incremented and `admin-users` untouched.
2. **T4 pre-merge check:** Open both Supabase Dashboard GitHub Integration pages (`shfsebdncjnncqqnewfj` and `apnmoevmvihfzcnttctx`), reload (`Ctrl+R`), and confirm `Deploy to production = OFF`.
3. **T4 deploy simulation (staging) — D-1: Vercel only.** Verify/redeploy staging frontend `almona-slice0` (leaving `main` and `release/first-pilot-rc` untouched) and wait for READY. **Do not redeploy or start `slice0-api` here:** it stays stopped (L4) through the Storage smoke and is restored only at RO-2 (§5A). Re-run `N5` (non-200).
4. **Post-T4 closed-gate verification (`Q-g`, Vercel only):** Run Appendix B **before** enabling `'smoke'` mode. Confirm `Q-g = Q-f` across all 4 pillars, proving the newly deployed frontend produced zero business writes while the gate remained `'closed'` and the backend stayed stopped.

---

## 5. Phase R-5 — Smoke-user exception (`mode = 'smoke'`) & non-bypass proofs

**D-1 — SR-open (amendment §2.3).** Step 1 below (populate the allow-list, set smoke mode) is performed **inside** this order as SR-2/SR-4, not separately. In order, on staging with `slice0-api` still stopped: **SR-1** freshly re-read the staging S3 posture (`s3Protocol.enabled`, static key count `0`; pin it, equal to the T0 value); **SR-2** confirm `smoke_allowlist` equals the roster below; **SR-3** snapshot all `storage.objects` rows with `created_at < t_SR-open` (all columns, per-row and whole hash) and take **Q-s** (must equal `Q-g`); **SR-4** `mode = 'smoke'`; **SR-5** `DROP TRIGGER cutover_storage_write_gate ON storage.objects`, record `t_SR-open`, confirm `storage_gate_trigger = 0` and `storage_gate_policies = 3`; **SR-6** with L2b absent, re-run `X-1`, `X-2`, `X-5`, `O-2`, **SR-6a** a non-allow-listed S3 session-token `PutObject` + `CreateMultipartUpload` (denial from RLS if S3 enabled; if disabled, record the disabled-endpoint response and state that L2a was not exercised for S3), and **SR-6b** a non-allow-listed TUS create (denial with `0` rows, or proof that TUS is unavailable, or the separate control; otherwise record an explicit coverage limitation). Each denial needs its specific enforcement code and `0` delta in `storage.objects` (and `storage.s3_multipart_uploads`). Then the cases in amendment §2.9 item 1 (`U-1`…`F-2`, Edge `U-3`, the `service_role` canary and its detective query).

1. Populate `cutover_ops.smoke_allowlist` with designated staging smoke UUIDs (`STG-CUST-1`, `STG-CUST-2`, `STG-SUPPORT-1`, `STG-TECH-1`, `STG-TECH-2`, `STG-ADMIN-1`) and execute Appendix A **SMOKE** (`mode = 'smoke'`).
2. Run **S1a** (frontend) and **S2–S12** (D-1: `S1b`, Railway `/health` on the new start command, moves to RO-3 in §5A because `slice0-api` is stopped through the smoke) using `REHEARSAL-` prefixed staging tickets/machines, including explicit **`v_path` verification in S5**: confirm `ticket-share-attachment` calls `POST /rpc/record_ticket_share_attachment_access` as `service_role`, record the exact `current_setting('request.path', true)` value observed on PostgREST (`14.18`), and confirm a 60s signed URL is returned while L1 is in `'smoke'` mode.
3. Run the **mandatory 6-part Non-Bypass Matrix (`SB-1`–`SB-6`)**:
   - **SB-1 (Tenant isolation):** `STG-CUST-1` (allow-listed) tries `SELECT`/`UPDATE` on `STG-CUST-2`'s ticket → 0 rows / RLS denied.
   - **SB-2 (Governance triggers):** `STG-CUST-1` & `STG-TECH-1` (allow-listed) try direct `PATCH /rest/v1/service_tickets` on `status`/`assigned_to`/`priority` → rejected by `enforce_governed_ticket_columns`.
   - **SB-3 (Role escalation):** `STG-CUST-1` (allow-listed) tries `PATCH /rest/v1/profiles` setting `role = 'admin'` → **D-1 (A7): accept either** RLS (`200` with `[]`; staging `public.profiles` has no `UPDATE` policy for `authenticated`) **or** rejection by `protect_profile_privileges`; in both cases the role is **independently confirmed unchanged** by a separate read before and after. Record which mechanism fired.
   - **SB-4 (Unassigned tech & internal notes):** `STG-TECH-2` (allow-listed, unassigned) tries reading/inserting `internal_note` on `STG-TECH-1`'s ticket → denied.
   - **SB-5 (Storage permissive RLS):** `STG-CUST-1` (allow-listed) tries uploading into `STG-CUST-2`'s ticket folder or unauthorized `machine-photos` path → denied by permissive bucket policy (`cutover_write_gate_*` is `AS RESTRICTIVE`).
   - **SB-6 (Unrelated controls stay closed):**
     - Non-allow-listed staging user `POST /rest/v1/service_tickets` → **HTTP `405`**, `"code": "25006"`.
     - Allow-listed `STG-ADMIN-1` calls `admin-users` (`change-role`) → **HTTP `503`** (paired with Postgres `25006` log) **and** direct `service_role` `POST /rest/v1/rpc/govern_ticket_assign` → **HTTP `405` `25006`** (proves `service_role` is blocked outside normalized `rpc/record_ticket_share_attachment_access`).
     - `POST /auth/v1/signup` → rejected (L3 still OFF).
     - `service_coverage_scheduler_settings.enabled` = `false`, retained staging `execution_actor_id = 'b5000000-a611-4000-8000-00000000a611'` unchanged (or `IS NULL` on prod/Track A), `service_coverage_generation_runs` untouched (L5/S12).

---

## 5A. Phase R-5A — SR-close, reopening validation and staging candidate boot (Amendment D-1; A4, A8, B1, B2, B4, B6)

Runs after R-5's smoke and before R-6, with `slice0-api` still stopped.

**SR-close.** (1) Detective query: `storage.objects` rows with `created_at`/`updated_at ≥ t_SR-open` whose `owner_id` is `NULL` or outside the allow-list, plus `storage_logs` writes/deletes against the observer ledger; a hit other than the deliberate canary is a FAIL. (2) Full pre-existing-row comparison against the SR-3 snapshot, with reads, listing and signing performed on pre-existing objects in between; record **exactly which columns changed for which operation** (this fixes the permitted access-metadata table; until then the permitted set is empty and any change fails). (3) **Share revocation:** every `REHEARSAL-` share is revoked through the application's own path and the replay attempt is refused (ledger the refusal and any event row it writes). (4) **Object cleanup:** `machine-photos` objects removed by their allow-listed owner; `ticket-attachments` objects removed by one ledgered release-owner `service_role` `DELETE`; afterwards `storage.objects` equals the SR-3 snapshot. (5) **Evidence ledger:** append-only rows (`ticket_share_access_events`, `service_workflow_audit`, any `admin_audit_log`) are listed by ID with a canonical-row SHA-256, labelled `REHEARSAL-`, **retained** and excluded from "exact cleanup equals baseline", which becomes **baseline plus enumerated retained evidence rows**. No secrets, JWTs, passwords or signed-URL tokens in any record.

**Reopening validation.** In order:

1. **RO-1:** re-create L2b with the Appendix A `CREATE TRIGGER` statement; `UPDATE cutover_ops.write_gate SET mode = 'closed', changed_at = now();`; re-run `N3`, `N3b`, `N6c` (refused `25006`, `0` writes); take **Q-h0** (`storage_gate_trigger = 1`, `gate_mode = 'closed'`); repeat the pre-existing-row comparison.
2. **RO-2 — actual staging candidate boot (B2).** Deploy to `slice0-api` the **actual RC backend built from `fbced95d`**. Record the new deployment ID, the build commit SHA and `SUCCESS`; start a timer for `D_cand`. The mechanism used to point `slice0-api` at `fbced95d` (and to return its source linkage afterwards) is recorded.
3. **RO-3 — `S1b`:** `GET https://slice0-api-staging.up.railway.app/health` and **one representative read-only backend endpoint** (chosen and recorded here for the production sheet). Record the **full per-check `/health` table** and compare it with the baseline in amendment N-2 (`redis` degraded, `railway_services` unhealthy, others healthy as of 2026-12-03T15:14:44Z). **Observed results are recorded as found; a failing or worse-than-baseline check is a finding to be dispositioned (fix or named per-check waiver), never silently waived or passed because the baseline was already degraded.**
4. **RO-4:** soak (not less than 5 minutes; record the interval), take **Q-h**, review `postgres_logs` and Railway logs from RO-2 for `25006` rejections; every rejection must be explained by recorded probes. Q-h must equal Q-h0 on pillars 2–4 and the pre-existing rows must be unchanged except the characterized columns.
5. **Baseline restoration (rehearsal-only step; also the failure-path rehearsal).** Redeploy the recorded baseline deployment (`64673eff-c8aa-46a6-ad15-48a5f6cf754c` unless re-recorded), wait for `SUCCESS`, re-run `/health` and record `D_fb`. **Redeploying the old build is not candidate verification:** RO-2/RO-3 count only from the candidate's own deployment ID, SHA, health and endpoint results.
6. Then proceed to R-6 (`R2`), with L1, L2a and L2b still installed until R-6 step 3.

Outputs for the Decision Sheet: `D_cand`, `D_fb`, `D_soak`, `D_L2b` (so P-6 can be computed; **none is estimated in the docs**), the permitted access-metadata table, the representative endpoint, the observed health table, and the SR-6a/SR-6b outcomes or recorded coverage limitations.

---

## 6. Phase R-6 — Write resumption (`R2`), `slice0-api` restoration & rehearsal exit

Execute Decision Sheet **Appendix A (`RESUME`)** in strict sequence on staging:

1. `ALTER ROLE authenticator RESET pgrst.db_pre_request; NOTIFY pgrst, 'reload config';`
2. **Pooled-connection pickup latency sweep & non-smoke REST verification:** immediately after `NOTIFY pgrst, 'reload config'` (`t = 0`), run a burst of `>= 15` concurrent REST write probes (`REHEARSAL-R2` by a non-allow-listed staging account) at `t = +0s, +5s, +15s, +30s, +60s` (up to `120s` max). Record **`measured_pickup_latency_resume`** until **`15/15` (100%)** succeed without `25006` (HTTP `201`), proving all pooled PostgREST connections cleared `db_pre_request`.
3. Drop `cutover_storage_write_gate` trigger (if Check R-1.B installed it) and all three `cutover_write_gate_*` policies on `storage.objects`; verify a non-allow-listed staging account uploads `REHEARSAL-R2.txt` → HTTP `200`.
4. Restore staging Auth signup setting (and S3 protocol state if changed in §1.1) to its exact T-1 value and verify signup behaves as before.
5. `DROP SCHEMA cutover_ops CASCADE;` (strictly **after** steps 1–3 pass).
6. **Restore & verify `slice0-api` on Railway (`almona-slice0-staging`)** (D-1: normally already done by R-5A step 5; here it is the final confirmation, and the unconditional restore if R-5A was not reached):
   - Ensure `slice0-api` (`8f059e1f-6de9-43ba-a44a-d8e73bb67276`) is running the recorded pre-rehearsal deployment ID (e.g. `64673eff-c8aa-46a6-ad15-48a5f6cf754c` — redeploy that ID if R-4 deployed a test build or if recovering from pause), wait for status `SUCCESS`, run `GET https://slice0-api-staging.up.railway.app/health`, and record **HTTP `200`** with `database: healthy` and `external_services.supabase: healthy`.
7. Post-resumption DB hygiene query (`0` everywhere expected):
   ```sql
   SELECT (SELECT count(*) FROM pg_namespace WHERE nspname = 'cutover_ops') AS leftover_schemas,
          (SELECT count(*) FROM pg_policies WHERE schemaname = 'storage' AND policyname LIKE 'cutover\_%') AS leftover_policies,
          (SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'storage' AND c.relname = 'objects' AND t.tgname = 'cutover_storage_write_gate') AS leftover_triggers,
          (SELECT count(*) FROM pg_db_role_setting s JOIN pg_roles r ON r.oid = s.setrole
            WHERE r.rolname = 'authenticator' AND array_to_string(s.setconfig, ',') LIKE '%cutover_ops%') AS leftover_role_cfg;
   ```
8. Clean up only `REHEARSAL-*` test rows/objects on staging (D-1: immutable append-only evidence rows are **retained and listed by ID**, not deleted; the cleanup comparison is "baseline plus enumerated retained evidence rows"), **preserve all retained `SLICE0-*` fixtures** per runbook §5, verify disposable P-4 project deletion (§2.3), record `R_p4_measured` / `measured_pickup_latency_*` / `v_path` / Check R-1.B outcome in Decision Sheet §4.1 & §9, and return the signed rehearsal record to Spark for final G-7 clearance.

### 6.1 Failure-exit handling (mandatory if R-1..R-5 aborts early)

If **any** check in Phases R-1 through R-5 fails or triggers an abort before Phase R-6 completes:
1. **Do NOT reset staging `apnmoevmvihfzcnttctx` and do NOT touch `SLICE0-*` fixtures.**
2. **Reverse DB gate cleanly (if installed):** run R-6 steps 1 → 2 (`RESET` + verify unblocked across pooled connections) → 3 (drop trigger/policies) → 5 (`DROP SCHEMA cutover_ops CASCADE`) → 7 (confirm `0` leftovers in DB).
3. **Restore staging Auth & S3 toggles:** revert Dashboard Auth signup toggle (and S3 protocol setting if modified) to the recorded T-1 baseline.
4. **Restore `slice0-api` unconditionally:** if `slice0-api` (`8f059e1f-6de9-43ba-a44a-d8e73bb67276`) was stopped at R-1.1 step 4 or altered in R-4 or R-5A (candidate boot), trigger Railway `redeploy` on the T-1 recorded deployment ID (`64673eff-c8aa-46a6-ad15-48a5f6cf754c`), wait for `SUCCESS`, and verify `GET https://slice0-api-staging.up.railway.app/health` returns **HTTP `200`**. If `slice0-api` fails healthcheck after redeploy, keep a staging incident open, capture Railway deploy/runtime logs, and escalate before ending the session.
5. **Disposable target & credential hygiene:** delete `<p4_disposable_ref>` if provisioned in R-2 (§2.3), delete temporary DPAPI credentials, clean up only `REHEARSAL-*` staging rows/objects, and log `REHEARSAL_ABORTED` with the failed step, observed HTTP/SQLSTATE codes, and verified clean-exit evidence.
