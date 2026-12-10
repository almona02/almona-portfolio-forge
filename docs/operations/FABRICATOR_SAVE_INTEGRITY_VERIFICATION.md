# Fabricator save-integrity — disposable verification

Tracked companion for the save-integrity patch. Run only against **disposable local** Supabase. Never production.

## Pre-deployment checks (outstanding real-browser gaps)

These were **not** verified as Studio UI interactions and should be checked before production deploy:

1. **PoseQuickEditModal edit-during-save** — type into the modal while a save is in flight; confirm local form edits remain and the parent acknowledges the save receipt without closing over stale form state.
2. **Studio A→B→A navigation** — switch positions in Project Studio (A → B → A) with dirty/in-flight state; confirm React Query cache / workflow hydrate cannot clobber A with a stale B response.

## Conflict recovery (scope of evidence)

- **Verified (API / SQL / Vitest):** stale `expected.revision` matches 0 rows; winning server content is preserved; an API client can re-read the current revision and issue a **new** write of local intent.
- **Unverified at UI level:** conflict toasts, reload/ack UX, and any in-browser recovery flow.
- **Do not infer a merge:** updating the acknowledged/expected revision does **not** safely merge conflicting content. It only allows a subsequent write. Local unsaved edits are kept only if the client still holds them; they are not three-way-merged onto the server row.

## Disposable stack

```bash
supabase start
# API: http://127.0.0.1:54321
# DB:  postgresql://postgres:postgres@127.0.0.1:54322/postgres
```

Point Vite at local only via a **gitignored** overlay (do not commit):

```bash
# .env.development.local
VITE_SUPABASE_URL=http://127.0.0.1:54321
VITE_SUPABASE_ANON_KEY=<from `supabase status` — never commit>
VITE_FABRICATOR_READ_V2=true
```

```bash
npm run dev -- --host 127.0.0.1 --port 3000
cd python_backend && python -m uvicorn api.prestige_endpoints:app --host 127.0.0.1 --port 8000
```

## Migrations for full dual-write verification

Apply on disposable DB if not already present (order):

1. `migrations/059_add_fabricator_positions_columns.sql` — **required** for dual-write (`components` / `grid` / …).
2. `migrations/073_fabricator_v2_constitutional_chain.sql`
3. `migrations/075_fabricator_v2_dual_write_triggers.sql`

QC revision bump trigger must exist (e.g. `supabase/migrations/20260926000000_fabricator_qc_approval.sql` or equivalent).

## Fixture users (local Auth only)

Create two disposable users in local Auth (emails illustrative). Export passwords via env — **do not commit passwords, JWTs, session JSON, or overlays**.

```bash
export SUPABASE_URL=http://127.0.0.1:54321
export SUPABASE_ANON_KEY="$(supabase status -o env | sed -n 's/^ANON_KEY=//p')"   # or paste from status
export SAVEINT_OWNER_A_EMAIL=saveint-owner-a@example.com
export SAVEINT_OWNER_A_PASSWORD='<local-only>'
export SAVEINT_OWNER_B_EMAIL=saveint-owner-b@example.com
export SAVEINT_OWNER_B_PASSWORD='<local-only>'
export SUPABASE_DB_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres
```

SQL tests in-repo use owner UUID `00000000-0000-0000-0000-000000000001`. For a real Auth user, substitute that user's UUID into a disposable copy under `.artifacts/` (gitignored).

## Locale workaround (pre-existing boot issue)

`import.meta.glob('../../locales/*/*.json')` requests `/locales/...`, but root `locales/` is not served as static files → 404 → boot error. Disposable workaround: ensure `public/locales/**` exists so Vite serves those paths. Not a save-integrity defect.

## Tracked scripts and tests

| Path | Role |
|------|------|
| `supabase/tests/fabricator_save_integrity_test.sql` | Predicate + revision trigger |
| `supabase/tests/fabricator_save_concurrency_test.sh` | Two-session lock / ROW_COUNT |
| `supabase/tests/save-integrity/authenticated-save-integration.mjs` | Authenticated PostgREST |
| `supabase/tests/save-integrity/browser-save-flows.mjs` | UI login/reachability + API save scenarios |
| Vitest `*.integrity.test.*` / related suites under `src/` | Client/unit regressions |

Excluded from git (keep excluded): `.env*.local`, session JSON, `*-results.json`, `*-run.log`, and anything under `.artifacts/`.

## Commands

```bash
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/fabricator_save_integrity_test.sql
bash supabase/tests/fabricator_save_concurrency_test.sh

# Optional evidence under gitignored .artifacts/
mkdir -p .artifacts/save-integrity-full
export SAVEINT_RESULTS_PATH=.artifacts/save-integrity-full/authenticated-save-results.json
node supabase/tests/save-integrity/authenticated-save-integration.mjs

export SAVEINT_RESULTS_PATH=.artifacts/save-integrity-full/browser-save-results.json
node supabase/tests/save-integrity/browser-save-flows.mjs
```

## Coverage method (short)

| Layer | What it proves |
|-------|----------------|
| Actual UI | Login; studio projects reachable; design deep-link attempted |
| Direct API | OCC saves, dual-write, ownership, stale expected, API recovery protocol |
| Vitest | Modal live-form ref, call-site snapshot, monotonic cache, dirty hydrate guard |
| SQL | Predicate + bump + concurrency harness |
