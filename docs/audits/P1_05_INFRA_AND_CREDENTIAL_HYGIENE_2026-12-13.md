# P1-05 infrastructure and credential hygiene (cycle 2)

No secret values are recorded here.

## Docker image

```
docker info
```

Exit **1**. Engine pipe `//./pipe/dockerDesktopLinuxEngine` is missing (daemon down). `docker compose --env-file <private> -f Docker-Compose.yml build backend` was not re-run as a successful build; a compose config check is not an image build.

## pip-audit

```
python -m pip_audit -r python_backend/requirements-prod.txt --progress-spinner off
```

Exit **0**: `No known vulnerabilities found`. Interpreter: CPython **3.13.5**, pip-audit 2.10.0. Brief asked for a disposable 3.11 env; that was not created. Findings are therefore for 3.13.5 resolution of the pinned prod file, not a 3.11 venv.

No expiring exceptions (zero advisories on this run).

## Production schema apply (P0-03) — BLOCKED

Project `almona02` (`shfsebdncjnncqqnewfj`).

Confirmed by MCP `list_migrations` (read-only): last applied version `20261211221333` (`p1_derive_required_cuts_physical_contract`). No `2026121214xxxx`–`2026121217xxxx` FP-029 versions. Tables `fabricator_material_reservations` / `fabricator_profile_stock_availability` are absent from `list_tables`.

`20261011190000_enable_rls_core_tenant_tables` **is** in the applied list (live RLS migration applied ≠ two-account isolation proven).

**No backup timestamp/artifact was confirmed** (no PITR snapshot id, no `pg_dump` file). P0-03 requires a confirmed backup before `supabase db push`. **STOP: no DDL applied.**

## RLS two-account isolation

Still BLOCKED on secrets (do not invent JWTs):

| Secret | Inject where | Purpose |
| --- | --- | --- |
| `RLS_USER_A_JWT` | GitHub Actions `rls-two-account.yml` (PR #173) and local env | User A access token |
| `RLS_USER_B_JWT` | same | User B access token |
| `STAGING_SUPABASE_URL` | same | Staging project URL |
| `STAGING_SUPABASE_ANON_KEY` | same | anon/publishable; **not** service_role |

Never put these in `VITE_*`. Isolation remains unproven until a green run with A→B and B→A probes on all tenant tables covered by the migration.

## VITE_* dashboard hygiene (names only)

### Vercel project `almona-portfolio-forge` (`decrypt=false`)

VITE names present: `VITE_API_BASE`, `VITE_API_BASE_URL`, `VITE_API_URL`, `VITE_APP_ENV`, `VITE_SUPABASE_ANON_KEY`, `VITE_SUPABASE_KEY`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_URL`, `VITE_YDT_API_URL`.

Not present: `VITE_SENDGRID_API_KEY`, `VITE_SMS_API_KEY`, `VITE_GEMINI_KEY`, `VITE_SUPABASE_DB_URL`.

`SUPABASE_SECRET_KEY` exists as a **non-VITE** project env (server). Keep it out of `VITE_*`.

`VITE_SUPABASE_KEY` is redundant with anon/publishable. Confirm it is the anon JWT (role `anon`), not service_role; if service_role, rotate and remove immediately. Frontend legitimately needs URL + anon/publishable only (`src/lib/supabase.ts`).

### Railway service `almona-portfolio-forge` (production)

Browser-secret **names** set on this service: `VITE_GEMINI_KEY`, `VITE_SENDGRID_API_KEY`, `VITE_SMS_API_KEY`, `VITE_SUPABASE_DB_URL`. Also `VITE_AR_API_KEY` (no `src/` consumer).

| Name | Consumed by frontend bundle? | Recommendation |
| --- | --- | --- |
| `VITE_GEMINI_KEY` | yes, `src/lib/ai/gemini.ts` | Remove from Railway **and** never add to Vercel. Move Gemini calls behind the FastAPI process using a non-`VITE_` secret. Rotate the key after removal. |
| `VITE_SMS_API_KEY` | yes, `src/lib/smsService.ts`; `vite.clientEnv.ts` strips the name at build | Remove from dashboards. SMS must be server-side. Rotate. |
| `VITE_SENDGRID_API_KEY` | no `src/` `import.meta.env` hit; listed in `.env.production.template` | Remove from Railway. SendGrid belongs on the API. Rotate if this key was ever a real secret. |
| `VITE_SUPABASE_DB_URL` | no `src/` consumer; `vite.clientEnv.ts` treats `DB_URL` as privileged | Remove. Database URLs must not be `VITE_*`. Rotate DB credentials if this ever held a real URL. |
| `VITE_AR_API_KEY` | no `src/` consumer | Remove. |
| `VITE_STRIPE_PUBLISHABLE_KEY` | yes, `PaymentForm.tsx` | Publishable Stripe keys are designed for browser; keep. Never add `STRIPE_SECRET`. |
| `VITE_MAPS_API_KEY` | allowed by `clientEnv` sanitizer | Restrict HTTP referrers; not a service-role class secret. |
| `VITE_SUPABASE_ANON_KEY` / `URL` | yes | Keep. |

Vercel currently does **not** contain the four high-risk names. Railway does. Prefer deleting those Railway `VITE_*` rows so they cannot be copied into a frontend build.

## Remaining blocker

P0-03 production FP-029 apply: **no confirmed backup**. Docker image: **engine down**. Concurrent reserve live probe and RLS two-account: **missing user JWTs**.
