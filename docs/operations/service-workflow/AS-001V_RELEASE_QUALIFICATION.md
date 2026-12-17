# AS-001V · Security and release qualification

**Decision: NO-GO for AS-002 and for applying the candidate to a connected database.** The local replay is reproducible, but the legacy service-key messaging authorization check and the browser artifact credential check both failed. Full Storage and release-path qualification remains open. The worktree is `feat/as-001-security-reconciliation`, based on RC `fbced95d9ba1bc71a9496324676501b2b46b4cf6`. Use the local candidate commit containing this report and `git diff --name-status fbced95d..HEAD` to identify the exact tested package. The [AS-001 reconciliation and runbook](AS-001_SECURITY_RECONCILIATION.md) retains the schema and migration ledger inventories.

## Replay and warranty

Run `python scripts/service-workflow/run_disposable_as001.py` with PostgreSQL 17 binaries `initdb`, `pg_ctl`, `pg_dump`, `psql` on PATH. It creates a new loopback-only cluster and two databases from the same synthetic baseline. In the first, it replays the three migrations in order. In the second, for each migration it aborts before commit, compares dumps of schema and synthetic data before and after, and applies the original migration successfully. It then runs the same assertions again. **68 functional assertions passed across two fresh replays and all three rollback assertions passed.** These are repeatable fresh replays through a migration ledger, not instructions to rerun already recorded migration versions. The runner shuts down its database in a finally block.

The fixture uses the audited production ticket status, type and priority enums, a machine foreign key, representative warranty rows, the actual production warranty date and machine sync function bodies, and real candidate migration SQL. It models production ownership grants and selected historic permissive policies. Supabase Auth and Storage catalog shapes and job/visit assignment dependencies are fixtures. This was a production-shaped subset, not a full production-schema restore. Production ticket, message and warranty rows were never copied.

Sales confirmation preserved the existing machine owner and ticket-machine link and created a missing machine under the warranty customer instead of the employee. The captured production triggers computed and propagated the 12-month expiry. The same-sale retry retained the first actor. Customer and anonymous confirmation were denied. The SQL did not test employee registration UI with a walk-in or reconcile production serial ownership conflicts. I also reran the existing scripts/machine-identity/run_disposable_pr1.py battery in a fresh loopback PostgreSQL 17 cluster, overriding only its PSQL connection port. The production-shaped and staging-shaped variants each passed 19 assertions with no failures.

## Authorization evidence

Counts below are SQL-visible rows under `SET ROLE authenticated` plus the named synthetic session, with the actual candidate policies. Column counts refer to two tickets, a public and an internal message on one ticket, two same-owner assets/warranties, two ticket attachments, and a retained Shield fixture. The unrelated customer owns the other ticket. These are local database sessions, not hosted Auth or PostgREST proof.

| Actor | Tickets read | Internal notes read | Machines read | Warranties read | Ticket assets read | Approval and write observations |
|---|---:|---:|---:|---:|---:|---|
| Anonymous | Denied | Denied | Denied by fixture grants | Denied by fixture grants | 0 | Warranty confirmation and Shield access denied. Ordinary HTTP reads and intake also reject missing bearer. Public token and warranty lookup contracts are separate and unverified in this run. |
| Unrelated customer | 1 own, 0 foreign | 0 | 0 | 0 | 0 | Foreign HTTP read/write denied. |
| Machine owner | 1 | 0 | 2 | 2 | 1 | Own public HTTP message and intake work. SQL denies internal-note insertion, foreign upload, and direct status update. Legacy service-key HTTP **fails** the internal-note creation restriction. |
| Sales employee | 0 | 0 | 0 | 0 | 0 | Authorized warranty confirmation passed. Foreign HTTP reads denied. |
| Reception employee | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | Distinct reception role is not deployed. The legacy support role was exercised separately. |
| Assigned technician | 1 | 1 | 0 | 0 | 2 | Assigned HTTP read and public message passed. |
| Unassigned technician | 0 | 0 | 0 | 0 | 0 | Foreign HTTP read denied. |
| Spare parts employee | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | Distinct parts role is not deployed. |
| Service manager | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | Distinct manager role is not deployed. The legacy support role was exercised separately. |
| Administrator | 2 | 1 | 0 | 0 | 2 | Profile-based admin check and warranty retry passed. Shield read yielded one row and client write was denied. An administrative manufacturer approval action is absent and was not tested. |
| Legacy support, diagnostic reference | 2 | 1 | 0 | 0 | 2 | Profile-backed HTTP read passed, but this broad role does not qualify separately constrained reception or manager duties. |

The SQL also denied an anonymous Auth-style session even when the test profile was admin. The [HTTP probe](../../../python_backend/tests/as001v_ticket_http.py) uses the registered FastAPI router and real JWT verification with a synthetic signing key. A fake repository replaces the service-key Supabase transport. Run from `python_backend` with `python -m pytest -q -p no:cacheprovider tests/as001v_ticket_http.py`. **13 passed, 1 failed.** It is an explicit qualification command and the authorization failure remains visible. The existing `test_ticket_service.py`, `test_ticket_assign_authorization.py`, and `test_ticket_access_scope.py` separately passed **13 tests**. No real service credentials were used. Deployment configuration and the complete fleet of service-key endpoints are unverified. The separate synthetic browser build credential check failed, as recorded below.

## Private media

- **SQL PASS:** Scoped uploads and denied unauthorized uploads, cross-customer read isolation, denial of customer disclosure of internal-note media, owner-scoped machine photos, and visit-photo scope. The admin can recover a linked unscoped legacy photo. Customers cannot read an unscoped legacy reference after cutover. Unrelated buckets remain outside the candidate's restriction.
- **Client PASS:** `npm exec -- vitest run src/lib/serviceContractApi.test.ts` passed two tests. A referenced legacy URL is converted to an object path for a five-minute signing request. Rejected signing returns no image. Simulated connection interruption produces a new scoped upload key and returns a reference only after success. A real Storage object accepted before a disconnect may require orphan reconciliation.
- **Storage API BLOCKED:** Signed URL creation, follow-through, expiry, actual private uploads, old URL behavior, and interrupted transfer recovery cannot be certified from SQL or mocks. Docker Desktop's local engine pipe was unavailable, and the host had no Supabase or PostgREST CLI executable. Minimum next step is an authorized disposable Supabase stack with working Auth, PostgREST and Storage, synthetic identities, and local-only keys. Connected staging requires separate approval.

## Remaining findings

| Severity | Finding and acceptance condition |
|---|---|
| **Critical · confirmed with synthetic input** | Node 22.22 completed the production build, but the generated asset contained the synthetic privileged environment value under its public variable name. Vite logged that the variable was excluded. This is a build-time credential isolation failure if such a variable is configured. No real credential exposure or deployed configuration was observed. The Vite env guard and build scripts are unchanged from the RC. A separate full baseline artifact reproduction was not run. Block any deploy, qualify browser and worker emission, and verify deployment configuration through authorized secret-inventory metadata. |
| **High · confirmed** | An authenticated ticket owner can create a staff-classified message through the legacy FastAPI service-key path. Ticket visibility is checked, while the authoring operation does not separately enforce the internal-note permission. The failing HTTP assertion is the evidence. Align the backend with the SQL rule and rerun the complete test. |
| **High · unqualified** | Production-shaped replay depends on prior RC ticket, machine and job/visit helpers and their grants. The full RC graph and promotion compatibility against production-only triggers were not restored. Capture a sanitized schema-only baseline and dry-run the ordered service slice and AS-001 against it. Verify the Slice 0 role helper and st_assigned_or_staff, B1/B4 can_read_ticket_workflow and attachment helpers, service_jobs and service_job_visits, and actual storage.objects.owner_id and storage.foldername behavior. The harness installs the real B4 helper bodies with fixture-managed assignment and historical attendance predicates. |
| **High · review required** | The captured warranty sync function resolves an existing machine by serial. Same-owner and missing-machine behavior passed. Conflicting customer/serial reconciliation and production operator ownership remain unverified. Resolve conflicts before staff intake and preserve warranty continuity. |
| **High · unqualified** | Actual private delivery, legacy URL expiry, and remaining service-key paths need local stack or separately approved staging evidence. Do not classify Storage request expiry configuration as a successful expiration test. |
| **Medium · design gap** | Reception, parts and service manager roles are not distinct deployed principals. Verify the intended least-privilege mappings before pilot acceptance. Shield remains isolated; manufacturer approval is not implemented here. |

## Release and recovery

Keep connected environments unchanged while the no-go is open. Remediate the existing backend authorization gap only after authorization. Reconcile the approved RC dependency subset and capture target migration versions, policy and grant definitions, historical media mappings, and procedure bodies. Rehearse with synthetic data, then verify named authenticated roles, approved share projections, manual and interrupted Storage flows, and warranty/asset reconciliation. Pair an approved DB promotion with compatible readers. A failed migration rolls back transactionally as demonstrated locally. For a post-commit mismatch, pause affected writes, recover via a forward compatibility migration or the paired app revision, and keep sensitive buckets and access policies restricted. Do not restore public media or broad ticket grants as routine recovery.

### Application gates

- `npm ci --no-audit --no-fund` completed in the isolated worktree using the existing lockfile.
- The focused Vitest selection passed **65 tests** across ticketing integration and constitutional checks, ticket messaging and permissions, machine registration and identity, visit media, and public environment scrubbing. Seven tests in the connected Supabase suite were not run because live mutations were out of scope and an authorized disposable Supabase stack was unavailable.
- `npm run type-check` exited 0 with both app and Node projects type-clean. No baseline, compiler configuration, or test exclusion was changed.
- The first `npm run build` on Node 22.17 completed Vite bundling and service-worker generation but failed in the existing catalogue post-build import of `yilmazMachines.ts`. That runtime is below the unchanged repository requirement of Node 22.19 or later. A checksum-verified, isolated Node 22.22.0 build then completed Vite, service worker generation, both catalogue outputs, 94 machine documents, and asset retention. **Compilation/build PASS; artifact credential qualification FAIL.** The build used only a synthetic value for `VITE_SUPABASE_SERVICE_ROLE_KEY`. The build log reported excluding it, but a literal scan of all `dist` assets still found one occurrence as that property in `dist/assets/main-C_1eVuSA.js`. Compare the build log and output locally. No real service credential was used or exposed by this validation.

### Changed-file inventory

| Purpose | Files |
|---|---|
| Prepared database change | `supabase/migrations/20261216100000_as001_service_access_boundary.sql`, `20261216101000_as001_private_service_media.sql`, `20261216102000_as001_service_rpc_and_warranty_authority.sql` |
| Prepared media compatibility | `src/lib/serviceContractApi.ts`, `src/components/admin/panels/ServiceContractsAdminPanel.tsx` |
| Validation fixtures and runner | `scripts/service-workflow/disposable_as001_base.sql`, `disposable_as001_battery.sql`, `disposable_as001_assertions.sql`, `run_disposable_as001.py` |
| App and HTTP qualification tests | `src/lib/serviceContractApi.test.ts`, `python_backend/tests/as001v_ticket_http.py` |
| Audit and release record | `docs/operations/service-workflow/AS-001_SECURITY_RECONCILIATION.md`, `AS-001V_RELEASE_QUALIFICATION.md` |
