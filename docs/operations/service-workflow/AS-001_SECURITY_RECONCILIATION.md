# AS-001 · Security, release and database reconciliation

## Release baseline

Verified on 2026-12-16. The audited local checkout is `3ba8055ffbde598bc06d0fe07f3cf5541fa15793`. Local and advertised remote main matched `0a9e423bca9140bcbb210e49a72343b7a6635cda`, and local and advertised remote service RC matched `fbced95d9ba1bc71a9496324676501b2b46b4cf6`. No pin drift. The AS-001 branch is based on the RC and retains the RC's existing changes. The original working tree was left in place.

Live metadata sources were `almona02` (P, 91 recorded migrations) and `almona02-staging` (S, 158 recorded migrations). Queries inspected catalogs and configuration metadata. No application records were read. Presence and column names come from `pg_class` and `pg_attribute`; RLS comes from `relrowsecurity`; policies and execution grants were inspected separately. A dash means absent in that project's public schema. Matching column names do not establish matching types, constraints, triggers or authorization. Links point to relation definitions in the RC migration directory, with subsequent changes summarized below. Historical production DDL without a corresponding checked-in definition is a restore/rehearsal dependency.

## Relation reconciliation

| Relation | P | S | RC definition | Column drift, P or S only |
|---|---|---|---|---|
| `customers` | view | — | Legacy DDL not located in RC migrations | — |
| `fabricator_customers` | RLS | RLS | [20261016001111](../../../supabase/migrations/20261016001111_backfill_legacy_dependency_tables.sql) | same column names |
| `inventory_consumption` | RLS | RLS | [20260116000000](../../../supabase/migrations/20260116000000_execution_workflow_tables.sql) | same column names |
| `inventory_locations` | RLS | RLS | [20260113400000](../../../supabase/migrations/20260113400000_empty_db_prerequisites.sql) | same column names |
| `inventory_logs` | RLS | RLS | [20261016001111](../../../supabase/migrations/20261016001111_backfill_legacy_dependency_tables.sql) | P: change_type, P: reference_id, P: user_id |
| `inventory_reservations` | RLS | RLS | [20261016001111](../../../supabase/migrations/20261016001111_backfill_legacy_dependency_tables.sql) | P: reference_id, P: expires_at, P: updated_at |
| `machine_components` | RLS | — | Legacy DDL not located in RC migrations | — |
| `machine_duplicate_cases` | — | RLS | [20261111180000](../../../supabase/migrations/20261111180000_machine_identity_pr1.sql) | — |
| `machine_faults` | RLS | — | Legacy DDL not located in RC migrations | — |
| `machine_identity_events` | — | RLS | [20261111180000](../../../supabase/migrations/20261111180000_machine_identity_pr1.sql) | — |
| `machine_parts_diagram` | RLS | — | Legacy DDL not located in RC migrations | — |
| `machines` | RLS | RLS | [20261111180000](../../../supabase/migrations/20261111180000_machine_identity_pr1.sql) | S: brand, S: catalog_model_id, S: catalog_uncertain, S: catalog_link_status, S: serial_number_raw, S: serial_canonical, S: serial_normalization_version, S: provisional_asset_ref, S: identity_lifecycle, S: identity_review_status, S: identity_confidence, S: manufacturer_validation_status, S: legacy_gaps, S: registration_source, S: registration_idempotency_key, S: site_label |
| `profiles` | RLS | RLS | [20260113400000](../../../supabase/migrations/20260113400000_empty_db_prerequisites.sql), [20261111180000](../../../supabase/migrations/20261111180000_machine_identity_pr1.sql) | P: thumbnail_url |
| `service_acknowledgment_dispositions` | — | RLS | [20261115160000](../../../supabase/migrations/20261115160000_service_workflow_b6_acknowledgment_closure.sql) | — |
| `service_acknowledgments` | — | RLS | [20261111210000](../../../supabase/migrations/20261111210000_service_workflow_b1_data_contract.sql) | — |
| `service_contracts` | RLS | RLS | [20261018183000](../../../supabase/migrations/20261018183000_service_contracts.sql) | same column names |
| `service_coverage_generation_runs` | — | RLS | [20261121003000](../../../supabase/migrations/20261121003000_service_coverage_auto_generation_scheduler.sql) | — |
| `service_coverage_scheduler_settings` | — | RLS | [20261121003000](../../../supabase/migrations/20261121003000_service_coverage_auto_generation_scheduler.sql) | — |
| `service_job_assignment_history` | — | RLS | [20261111220000](../../../supabase/migrations/20261111220000_service_workflow_b2_assignment.sql) | — |
| `service_job_routine_pins` | — | RLS | [20261117190000](../../../supabase/migrations/20261117190000_service_routines_lane_b_job_pins.sql) | — |
| `service_job_visit_safety_checks` | — | RLS | [20261112190000](../../../supabase/migrations/20261112190000_service_workflow_b3_visit_corrections.sql) | — |
| `service_job_visit_schedule_history` | — | RLS | [20261112180000](../../../supabase/migrations/20261112180000_service_workflow_b3_visit_execution.sql) | — |
| `service_job_visits` | — | RLS | [20261111210000](../../../supabase/migrations/20261111210000_service_workflow_b1_data_contract.sql) | — |
| `service_jobs` | — | RLS | [20261111210000](../../../supabase/migrations/20261111210000_service_workflow_b1_data_contract.sql) | — |
| `service_machine_coverages` | — | RLS | [20261118210000](../../../supabase/migrations/20261118210000_service_coverage_recurrence.sql) | — |
| `service_maintenance_occurrences` | — | RLS | [20261118210000](../../../supabase/migrations/20261118210000_service_coverage_recurrence.sql) | — |
| `service_packages` | RLS | RLS | [20261018250000](../../../supabase/migrations/20261018250000_service_packages.sql) | same column names |
| `service_report_reviews` | — | RLS | [20261111210000](../../../supabase/migrations/20261111210000_service_workflow_b1_data_contract.sql) | — |
| `service_report_revisions` | — | RLS | [20261111210000](../../../supabase/migrations/20261111210000_service_workflow_b1_data_contract.sql) | — |
| `service_reports` | — | RLS | [20261111210000](../../../supabase/migrations/20261111210000_service_workflow_b1_data_contract.sql) | — |
| `service_routine_applicability` | — | RLS | [20261116180000](../../../supabase/migrations/20261116180000_service_routines_lane_a_authoring.sql) | — |
| `service_routine_reviews` | — | RLS | [20261116180000](../../../supabase/migrations/20261116180000_service_routines_lane_a_authoring.sql) | — |
| `service_routine_versions` | — | RLS | [20261116180000](../../../supabase/migrations/20261116180000_service_routines_lane_a_authoring.sql) | — |
| `service_routines` | — | RLS | [20261116180000](../../../supabase/migrations/20261116180000_service_routines_lane_a_authoring.sql) | — |
| `service_tickets` | RLS | RLS | [20260113400000](../../../supabase/migrations/20260113400000_empty_db_prerequisites.sql) | P: scheduled_for, P: maintenance_metadata, P: created_via, S: workflow_activated_at, S: workflow_activated_by |
| `service_visit_checklist_answer_history` | — | RLS | [20261118130000](../../../supabase/migrations/20261118130000_service_routines_lane_c_checklist_execution.sql) | — |
| `service_visits` | RLS | RLS | [20261018183000](../../../supabase/migrations/20261018183000_service_contracts.sql) | same column names |
| `service_workflow_audit` | — | RLS | [20261111210000](../../../supabase/migrations/20261111210000_service_workflow_b1_data_contract.sql) | — |
| `shield_anomalies` | RLS | RLS | [20261104000000](../../../supabase/migrations/20261104000000_shield_events_append_only.sql), [20261104001437](../../../supabase/migrations/20261104001437_shield_events_reset_genesis.sql) | same column names |
| `shield_approvals` | RLS | RLS | [20261104000000](../../../supabase/migrations/20261104000000_shield_events_append_only.sql) | same column names |
| `shield_events` | RLS | RLS | [20261104000000](../../../supabase/migrations/20261104000000_shield_events_append_only.sql), [20261104001437](../../../supabase/migrations/20261104001437_shield_events_reset_genesis.sql) | same column names |
| `spare_parts` | RLS | RLS | [20261016001111](../../../supabase/migrations/20261016001111_backfill_legacy_dependency_tables.sql) | same column names |
| `ticket_assignments_history` | RLS | — | Legacy DDL not located in RC migrations | — |
| `ticket_escalations` | RLS | — | Legacy DDL not located in RC migrations | — |
| `ticket_governance_audit` | — | RLS | [20261111010000](../../../supabase/migrations/20261111010000_service_slice0_security_boundary.sql) | — |
| `ticket_messages` | RLS | RLS | [20261016001111](../../../supabase/migrations/20261016001111_backfill_legacy_dependency_tables.sql) | same column names |
| `ticket_share_access_events` | — | RLS | [20261115180000](../../../supabase/migrations/20261115180000_service_workflow_b7_share_audit.sql) | — |
| `ticket_shares` | RLS | RLS | [20261018200000](../../../supabase/migrations/20261018200000_ticket_messaging_sharing.sql) | S: revoked_at, S: revoked_by |
| `ticket_sla_daily_metrics` | RLS | — | Legacy DDL not located in RC migrations | — |
| `ticket_summary` | view | — | Legacy DDL not located in RC migrations | — |
| `tickets` | RLS | — | Legacy DDL not located in RC migrations | — |
| `unified_ticket_overview` | view | — | Legacy DDL not located in RC migrations | — |
| `warranty_plans` | RLS | — | Legacy DDL not located in RC migrations | — |
| `warranty_registrations` | RLS | — | Legacy DDL not located in RC migrations | — |
| `yilmaz_machines` | RLS | RLS | [20261016001111](../../../supabase/migrations/20261016001111_backfill_legacy_dependency_tables.sql) | same column names |

### Promotion decisions and contracts

- **Tickets and messages.** Retain existing production enum, legacy ticket number function/triggers, audit trigger, direct feedback columns and customer links. Stage the RC governance migrations and the production compatibility replacements. Production has nine ticket statuses, including `pending_approval` and `awaiting_parts`; staging's status is not the production enum. Validate the cast and transition matrix on a production-shaped fixture. The RC already supplies the governed transition, assignment, priority, escalation, bulk operations and machine-link contracts. AS-001 adds restrictive policies that also cover surviving permissive policies and removes client grants to directly update governed ticket fields.
- **Shares.** Production has `get_shared_ticket` and legacy shares. Staging adds revocation metadata, access events and governed share operations. Preserve the explicit, expiring token-reader contract, which is separate from anonymous table access. Test revoked/expired tokens and customer-visible-only payloads and signed downloads using the matching Edge Function revision before enabling external shares.
- **Machines, warranty and profiles.** Production machine ownership uses the authenticated customer, and the existing registration path and evidence scope remain supported. Staging identity adds provisional asset references, canonical serials, review and duplicate events. Preserve production warranty plans, registrations, computation and machine-sync triggers, and public warranty validation. AS-001 keeps the production sale-confirmation RPC signature and row result, resolves sales/admin through the profile role, and preserves the original actor and dates on same-sale retries. Different serial/duration is a correction requiring a separate reviewed operation. Staging has neither production warranty table and stays compatible with the migration's explicit absent-schema branch. Never use staging as the warranty restore source.
- **Jobs, routines and reports.** Staging has governed service jobs, visits, checklist history, reviewed report revisions and acknowledgments. These are the reuse baseline. Promote the required service slice with its role helpers and prerequisites, after reconciling production drift. Coverage scheduling and automated wake remain outside AS-001 rollout.
- **Storage.** Production ticket, machine and visit evidence buckets are public. Staging has private ticket and machine buckets and public visit photos. AS-001 prepares restrictive bucket/object rules and private visibility for those three identifiers. It leaves other buckets outside the policy boundary. Visit uploads use a visit-scoped key, and authorized reads are signed for five minutes. Legacy unscoped visit photos are admin-only after cutover; an audited mapping to the original visit is required before restoring customer visibility. Existing machine-path ownership is preserved. Inventory existing machine links and previously issued long-lived signed URLs before cutover; verify expiry/revocation behavior and stale URLs in rehearsal.
- **Shield and SLA.** Both projects had the same permissive Shield approval policy. AS-001 removes client writes and gives admin-only read access to retained records. It does not introduce an approval workflow. The production SLA view tracks operational metrics; its table policy used the JWT transport role. AS-001 uses the protected profile role for admin/support access. Keep analytics role-scoped and read-only.
- **Parts and catalog.** Keep production catalog and unique part-number contract. Existing manufacturing inventory movement/consumption tables keep their Fabricator meanings. Service case parts approval, issue and cost ledgers are a later phase.
- **RPC grants.** Live metadata found several callable-by-anon governed RPC signatures in staging and legacy warranty, assignment and SLA functions in production. AS-001 revokes anonymous grants from targeted write RPCs, closes legacy direct assignment/SLA writers for authenticated callers and retains the explicit token reader and public warranty lookup. Verify actual grant inheritance and service-account schedules before release.

## Authority and write contracts

Supabase service records and reviewed RPCs own the operational workflow. FastAPI and the browser are transports to the same database authority for governed operations. Reuse existing RPCs and their audit entries. YDT provides advisory observations. RealityOS consumes downstream events. ShieldOS does not authorize service actions.

| Operation | Authority for AS-001 or approved next implementation |
|---|---|
| Existing account-based intake | `service_tickets` INSERT under one database intake policy for browser sessions. RC compatibility also has service-role FastAPI inserts. Move all intake to one authenticated idempotent RPC before enabling employee account-free intake; verify backend actor binding and revoke remaining privileged compatibility writes when switched. |
| Case status, assignment, priority, escalation | Existing `govern_ticket_*` RPCs, including bulk operations. Reuse the RC guard for privileged backend routing. Direct browser updates are narrowed to own resolved/closed feedback. |
| Case messages and evidence | Actor-bound `ticket_messages` INSERT with visibility classification and owner/ticket-scoped attachment paths. Same-ticket confidential media cannot be made public by an unrelated uploader referencing its key. Media uploads use Storage RLS, reads use scoped signed URLs. Backend service-role messaging still needs endpoint-level parity checks. |
| Shares | `create_ticket_share`, `revoke_ticket_share`, restricted projection via `get_shared_ticket` and matching signed attachment service. |
| Asset registration and linkage | Preserve the owner-scoped machine contract and legacy fallback for existing owners. Reuse `register_machine_identity` and `link_ticket_machine` on the RC. A future staff intake transaction links the customer party, asset and case once and records the employee separately. |
| Warranty sale | `confirm_warranty_sale` owns confirmation. Preserve warranty calculation/sync triggers and existing public lookup. Warranty corrections are separate; staff customer ownership is a later schema change. |
| Service execution | Existing job creation and assignment, visit scheduling/start/complete, routine pinning, checklist submission, report revision/submission/review and acknowledgment RPCs. Legacy contract visits are a separate compatibility route. Do not treat legacy contract completion as governed service job closure. |
| Parts, quote approval and manufacturer dispatch | Future purpose-specific, idempotent RPCs with actor/generation checks and audit in the same transaction. Approval refers to exact quote/dossier revision. No generic browser writes or Shield approval records. |

## Staff authorization design

This is the target pilot role model. Existing production `profiles.role` stays authoritative for deployed legacy roles. Add a service-center membership/capability mapping in the approved intake phase. Never infer reception or manager privileges from free-text titles, a user-controlled JWT claim, or the generic authenticated transport role. Admin grants must be managed by a privileged process and audited. Scope access by center and assignment once membership exists.

| Actor | Allowed service actions | Boundary |
|---|---|---|
| Sales employee | Register a sale/customer/asset, confirm warranty, view assigned commercial records | No internal service notes, technician actions or manufacturer dispatch |
| Reception employee | Find/create customer and provisional asset at own center; create case and private evidence | No warranty confirmation, QC or manufacturer approval |
| Technician | Read assigned jobs and relevant case details; record diagnosis, work, evidence and test results | No peer/unassigned work, own-report approval, or manufacturer dispatch |
| Spare parts employee | Review case demand and authorized part identifiers; record stock issue/return/cost | No unnecessary customer PII, internal notes, or case closure |
| Service manager | Manage center queue, assignment and exceptions; review report and handover | No role grants or external manufacturer dispatch approval |
| Administrator | Manage roles and center configuration; approve exact external dossier revision through the future governed service action | No anonymous or browser-direct administrative database mutations |
| Customer | Own customer-visible case, messages and approved media; record allowed acknowledgment/feedback | No internal notes, unrelated cases or workflow controls |
| Anonymous user | Public catalog/warranty lookup as separately authorized and explicit expiring token projection if enabled | No service tables, object listing, sensitive media, writes, or staff functions |

## Account-free identity design

Create a service-owned customer party with a stable UUID, center scope, display name, minimal contact fields, and contact consent where needed. Keep contact values separate from staff login identity. Model an optional verified `party_user_link` for later portal access; there is no required auth user or synthetic identity for a walk-in. Model effective-dated `asset_party_relationship` for owner/operator and retain canonical asset identity, serial and existing `machines.owner_id` compatibility fields. A service case points to the customer party and asset while recording `created_by_employee_id` independently. Warranty history preserves its original legacy foreign keys and receives a party link only after a documented backfill and reconciliation. Reception receives the minimum contact permissions required for the center. Do not copy Fabricator customers or assign their owner IDs to service staff identities.

## Migration order and recovery

1. Pin the reviewed RC and acquire a schema-only production baseline, exact applied migration ledger and role/grant export. Validate required historical objects, track production-only definitions, and run the RC's reviewed dependency slice and its production-compatibility migration through `20261121230000`. Never replay by timestamp alone against a target where a version already exists with different content. Review scheduler and unrelated migrations separately.
2. Apply `20261216100000` for service access, `20261216101000` for private media, then `20261216102000` for RPC grants and warranty authority, following explicit approval on a disposable production-shaped restore before any connected environment. Pair private media activation with the compatible reader release. Preserve a copy of existing object metadata and source-to-record mappings. The migrations contain no object deletion or warranty data backfill.
3. Before cutover, export relevant policies, ACLs, function definitions, bucket flags and dependency versions. Rehearse restore and verify storage API authorization, sign/expiry, legacy photo support and warranty calculation/sync. Time-box the change window and pause service writes if app and database versions diverge.
4. On transactional apply failure, keep the failed migration unapplied and investigate the exact baseline. After successful apply, prefer a forward compatibility fix or restore of the paired application revision under the narrower database permissions. If reads or attachments fail, pause the affected workflow and provide authorized recovery via audited access. Do not republish sensitive buckets, restore broad service reads, or reopen Shield writes as routine rollback. An approved recovery migration can restore a specific safe previous function or grant using saved definitions. Verify ticket/message counts, ownership, objects, warranty sync and ledger continuity before reopening.

## Acceptance and blockers

Local test results are recorded below. This package has no connected migration replay, Storage API signing verification, or deployed app/DB role matrix. Check actual PostgreSQL table/column ACLs, inherited EXECUTE, role-scoped JWTs and RLS, cross-user records, private media signed delivery, warranty triggers, scheduler/service-role call sites, and legacy share paths on a production-shaped restore. The new visit reader renders authorized URLs only and leaves unsigned/unmapped historical photos unavailable to customers. Review data linkage before migration. Request approval for staging replay and an independent Muse Spark security verification on this exact diff. **AS-002 recommendation: hold implementation dependent on new authority until the AS-001 migration and compatibility sequence passes replay, role verification and independent review.**

### Executed verification

- PostgreSQL 17 disposable AS-001 battery: 25 assertions passed. It used the real three AS-001 migrations, the Slice 0 migration and B4 helper bodies with a minimal schema, synthetic actors, and fixture job-assignment/attendance functions. Checks included owner isolation, assigned versus unassigned technician, internal notes, scoped attachment reads and inserts, protection against republishing, direct protected ticket update denial, anonymous denial, profile-based admin authorization, Shield client write denial, and production-shaped warranty sale and retry behavior.
- Existing machine-identity PostgreSQL battery: 19 passed / 0 failed on each of the production-shaped and staging-shaped variants. It uses a separate disposable cluster. Machine evidence owner reads were also tested with the AS-001 storage boundary.
- The Windows sandbox denied a dependency junction for the new checkout. The two edited TypeScript files transpiled with zero syntax diagnostics. Full Vitest and application type-check were not run in this worktree. No dependency was installed.
- A manufacturer dossier approval action is not implemented in AS-001. The tests verify the admin predicate, Shield denial, and the existing warranty approval boundary. A future revision-bound dossier action needs its own positive admin and negative non-admin integration tests.

### Proposed approved-environment verification

- Replay and rollback rehearsal using a disposable production-shaped restore with actual enums, triggers, grants, Storage API and representative metadata. Verify existing ticket ownership, public warranty lookup, sales confirmation and production machine-warranty sync.
- Exercise the existing authenticated app and FastAPI paths with distinct staff/customer accounts, including direct requests under anon/authenticated and task-scoped backend credentials. Check private Storage API uploads and short signed URLs, pre-cutover URL behavior, note visibility, and attachment reads through the separate sharing projection.
- Reconcile existing schedules and any legacy writer that still uses a service key. Credential-bound backend operations skip browser RLS and must be verified before enabling the pilot. The app compatibility changes here cover service visit media; remaining legacy intake and machine media clients need release-path testing.

## Recorded migration versions

This table cross-checks the service-related RC filenames against the two live migration ledgers. A tracked version marks a ledger entry. It does not establish that the SQL body applied there matches the current RC file. Several service objects on staging have live catalog evidence even where the release lineage records a different apply version.

| RC migration | Production ledger | Staging ledger |
|---|---|---|
| [20260908000000_fix_profile_subscription_and_ticket_insert.sql](../../../supabase/migrations/20260908000000_fix_profile_subscription_and_ticket_insert.sql) | recorded | recorded |
| [20261018131227_admin_profile_read_access.sql](../../../supabase/migrations/20261018131227_admin_profile_read_access.sql) | recorded | recorded |
| [20261018183000_service_contracts.sql](../../../supabase/migrations/20261018183000_service_contracts.sql) | recorded | recorded |
| [20261018190000_service_visit_recurrence.sql](../../../supabase/migrations/20261018190000_service_visit_recurrence.sql) | recorded | recorded |
| [20261018200000_ticket_messaging_sharing.sql](../../../supabase/migrations/20261018200000_ticket_messaging_sharing.sql) | recorded | recorded |
| [20261018250000_service_packages.sql](../../../supabase/migrations/20261018250000_service_packages.sql) | recorded | recorded |
| [20261104000000_shield_events_append_only.sql](../../../supabase/migrations/20261104000000_shield_events_append_only.sql) | recorded | recorded |
| [20261104001437_shield_events_reset_genesis.sql](../../../supabase/migrations/20261104001437_shield_events_reset_genesis.sql) | recorded | recorded |
| [20261111010000_service_slice0_security_boundary.sql](../../../supabase/migrations/20261111010000_service_slice0_security_boundary.sql) | absent | absent |
| [20261111180000_machine_identity_pr1.sql](../../../supabase/migrations/20261111180000_machine_identity_pr1.sql) | absent | absent |
| [20261111190000_machine_identity_missing_serial_plate_evidence.sql](../../../supabase/migrations/20261111190000_machine_identity_missing_serial_plate_evidence.sql) | absent | absent |
| [20261111200000_staging_machine_photos_and_ticket_number.sql](../../../supabase/migrations/20261111200000_staging_machine_photos_and_ticket_number.sql) | absent | absent |
| [20261111210000_service_workflow_b1_data_contract.sql](../../../supabase/migrations/20261111210000_service_workflow_b1_data_contract.sql) | absent | absent |
| [20261111220000_service_workflow_b2_assignment.sql](../../../supabase/migrations/20261111220000_service_workflow_b2_assignment.sql) | absent | absent |
| [20261112150000_service_workflow_security_remediation.sql](../../../supabase/migrations/20261112150000_service_workflow_security_remediation.sql) | absent | absent |
| [20261112170000_service_tickets_staff_select_via_caller_role.sql](../../../supabase/migrations/20261112170000_service_tickets_staff_select_via_caller_role.sql) | absent | absent |
| [20261112180000_service_workflow_b3_visit_execution.sql](../../../supabase/migrations/20261112180000_service_workflow_b3_visit_execution.sql) | absent | absent |
| [20261112190000_service_workflow_b3_visit_corrections.sql](../../../supabase/migrations/20261112190000_service_workflow_b3_visit_corrections.sql) | absent | absent |
| [20261112194500_service_workflow_b3_safety_path_final.sql](../../../supabase/migrations/20261112194500_service_workflow_b3_safety_path_final.sql) | absent | absent |
| [20261112200000_service_workflow_b3_f_b3_02_ack_binding.sql](../../../supabase/migrations/20261112200000_service_workflow_b3_f_b3_02_ack_binding.sql) | absent | absent |
| [20261112201500_service_workflow_b3_f_b3_03_lock_order.sql](../../../supabase/migrations/20261112201500_service_workflow_b3_f_b3_03_lock_order.sql) | absent | absent |
| [20261112210000_service_workflow_b4_report_submission.sql](../../../supabase/migrations/20261112210000_service_workflow_b4_report_submission.sql) | absent | absent |
| [20261113013000_service_workflow_b4_attachment_insert_definer.sql](../../../supabase/migrations/20261113013000_service_workflow_b4_attachment_insert_definer.sql) | absent | absent |
| [20261115120000_service_workflow_b5_manager_review.sql](../../../supabase/migrations/20261115120000_service_workflow_b5_manager_review.sql) | absent | absent |
| [20261115140000_service_workflow_b5_f_b5_01_02_correction.sql](../../../supabase/migrations/20261115140000_service_workflow_b5_f_b5_01_02_correction.sql) | absent | absent |
| [20261115150000_service_workflow_b5_staging_b5_01_review_select.sql](../../../supabase/migrations/20261115150000_service_workflow_b5_staging_b5_01_review_select.sql) | absent | absent |
| [20261115160000_service_workflow_b6_acknowledgment_closure.sql](../../../supabase/migrations/20261115160000_service_workflow_b6_acknowledgment_closure.sql) | absent | absent |
| [20261115170000_service_workflow_b6_f_b6_03_05_correction.sql](../../../supabase/migrations/20261115170000_service_workflow_b6_f_b6_03_05_correction.sql) | absent | absent |
| [20261115171000_service_workflow_b6_integrity_targeting.sql](../../../supabase/migrations/20261115171000_service_workflow_b6_integrity_targeting.sql) | absent | absent |
| [20261115171100_service_workflow_b6_f_b6_08_reclose_auth.sql](../../../supabase/migrations/20261115171100_service_workflow_b6_f_b6_08_reclose_auth.sql) | absent | absent |
| [20261115171200_service_workflow_b6_f_b6_09_event_seq_order.sql](../../../supabase/migrations/20261115171200_service_workflow_b6_f_b6_09_event_seq_order.sql) | absent | absent |
| [20261115180000_service_workflow_b7_share_audit.sql](../../../supabase/migrations/20261115180000_service_workflow_b7_share_audit.sql) | absent | absent |
| [20261115181000_service_workflow_b7_f_b7_04_null_auth.sql](../../../supabase/migrations/20261115181000_service_workflow_b7_f_b7_04_null_auth.sql) | absent | absent |
| [20261116180000_service_routines_lane_a_authoring.sql](../../../supabase/migrations/20261116180000_service_routines_lane_a_authoring.sql) | absent | absent |
| [20261116213000_service_routines_lane_a_stg01_stale_conflict.sql](../../../supabase/migrations/20261116213000_service_routines_lane_a_stg01_stale_conflict.sql) | absent | absent |
| [20261117190000_service_routines_lane_b_job_pins.sql](../../../supabase/migrations/20261117190000_service_routines_lane_b_job_pins.sql) | absent | absent |
| [20261118120000_service_tickets_rls_enable_and_tech_header.sql](../../../supabase/migrations/20261118120000_service_tickets_rls_enable_and_tech_header.sql) | absent | absent |
| [20261118130000_service_routines_lane_c_checklist_execution.sql](../../../supabase/migrations/20261118130000_service_routines_lane_c_checklist_execution.sql) | absent | absent |
| [20261118140000_service_routines_lane_c_checklist_history_reader.sql](../../../supabase/migrations/20261118140000_service_routines_lane_c_checklist_history_reader.sql) | absent | absent |
| [20261118210000_service_coverage_recurrence.sql](../../../supabase/migrations/20261118210000_service_coverage_recurrence.sql) | absent | absent |
| [20261118220000_service_coverage_f_cov_cap_1.sql](../../../supabase/migrations/20261118220000_service_coverage_f_cov_cap_1.sql) | absent | absent |
| [20261118230000_service_daily_ops_do1_staff_workspace.sql](../../../supabase/migrations/20261118230000_service_daily_ops_do1_staff_workspace.sql) | absent | absent |
| [20261119190000_service_daily_ops_do2_technician_workspace.sql](../../../supabase/migrations/20261119190000_service_daily_ops_do2_technician_workspace.sql) | absent | absent |
| [20261119200000_service_daily_ops_do3_customer_workspace.sql](../../../supabase/migrations/20261119200000_service_daily_ops_do3_customer_workspace.sql) | absent | absent |
| [20261121003000_service_coverage_auto_generation_scheduler.sql](../../../supabase/migrations/20261121003000_service_coverage_auto_generation_scheduler.sql) | absent | absent |
| [20261121003100_service_coverage_scheduler_continuation_selection.sql](../../../supabase/migrations/20261121003100_service_coverage_scheduler_continuation_selection.sql) | absent | absent |
| [20261121220000_service_coverage_clock_triggered_wake_host.sql](../../../supabase/migrations/20261121220000_service_coverage_clock_triggered_wake_host.sql) | absent | absent |
| [20261121223000_service_coverage_clock_wake_service_actor.sql](../../../supabase/migrations/20261121223000_service_coverage_clock_wake_service_actor.sql) | absent | absent |
| [20261121224000_service_coverage_clock_wake_actor_binding.sql](../../../supabase/migrations/20261121224000_service_coverage_clock_wake_actor_binding.sql) | absent | absent |
| [20261121230000_service_prod_compatibility_p1_p6.sql](../../../supabase/migrations/20261121230000_service_prod_compatibility_p1_p6.sql) | absent | absent |
