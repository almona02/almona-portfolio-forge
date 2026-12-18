# AS-001R Cutover — Database Reconciliation & Migration Candidate

**Date:** 2026-12-18 (Africa/Cairo)
**Candidate:** `59570cb19d6601de686db5255f561a9bcccbbfd2`
**Live evidence:** `AS-001R-OPERATOR_LIVE_METADATA.md` (metadata-only MCP capture, 2026-12-18)

## Remediation lineage

| Commit | Purpose |
| --- | --- |
| `870c8139` | origin/main (PR #192 merge) — audit baseline |
| `c1643c2b` | AS-001R-FIX — G-7 VITE_ allowlist + G-8 ERP dispatch/status |
| `c97f2015` | AS-001R-FIX2 — G-8 `/quotes/lookup` authorization |
| `4d3f08b9` | AS-001R-FINAL — as001v probe import fix + sentinel CI gate |
| `59570cb1` | **AS-001R-CUTOVER — this reconciliation + cutover candidate** |

Immutable Muse Spark review packets (SHA-256, preserved verbatim):
`a04259ca…cd06`, `121029f2…ba2c`, `0a0dba76…672ac`, `e52f4908…aaab9`, `1f11a8d3…2a53`.

## Live findings reconciled

- **OP-01** `portal_quote_lookup` (production): SECURITY INVOKER, `q.user_id = auth.uid()`, `SETOF quotes`, definition MD5 `6e434722…`.
- **OP-02** staging `quotes`: RLS disabled, broad anon/authenticated grants.
- **OP-03/04** production `service_tickets`/`ticket_messages`: permissive SELECT (no owner/assignment) and no internal-note exclusion.
- **OP-05** storage: production `ticket-attachments`/`machine-photos`/`service-visit-photos` public.
- **OP-06** ledgers: 91 production, 158 staging; 80 common, 11 production-only, 78 staging-only.
- **OP-07** serial: production `machines.serial_number` UNIQUE + `auth.users` FK.

## Cutover candidate (ordered migration sequence)

1. `20261121230000_service_prod_compatibility_p1_p6.sql` — reuse (prod enums/triggers/sequence)
2. `20261218000000_as001r_portal_quote_lookup.sql` — new (version RPC + tighten grants)
3. `20261218010000_as001r_quotes_rls_owner_scoped.sql` — new (staging quotes RLS + owner policies)
4. `20261216100000_as001_service_access_boundary.sql` — reuse (ticket/message restrictive policies)
5. `20261216101000_as001_private_service_media.sql` — reuse (private storage)
6. `20261216102000_as001_service_rpc_and_warranty_authority.sql` — reuse (RPC grants + warranty)

## Verification runner and acceptance tests

- Runner: `scripts/service-workflow/run_disposable_as001r.py`
- Fixtures: `scripts/service-workflow/disposable_as001r_quotes_base.sql`, `disposable_as001r_assertions.sql`
- Reused acceptance battery: `scripts/service-workflow/disposable_as001_assertions.sql`

Rehearsal (isolated PostgreSQL 17, synthetic identities only): **all 6 migrations rc=0; 41 PASS / 0 FAIL** (34 AS-001 + 7 AS-001R: quotes RLS owner A/B, `portal_quote_lookup` owner A/B + grants, serial-conflict rejection).

## Rollback plan

1. Pre-cutover capture of function/policy/bucket/ACL definitions.
2. Transactional `BEGIN…COMMIT` per migration (atomic rollback verified).
3. Post-commit regression: forward-compat fix or object-level restore from saved definitions (never re-flip buckets public / re-grant broad `anon`).
4. Storage migration performs no object deletion; preserve metadata/mappings.

## GO / NO-GO

- Candidate: **GO for independent Muse Spark verification.**
- Connected staging / production apply: **NO-GO** pending operator authorization + independent review + connected synthetic rehearsal.
