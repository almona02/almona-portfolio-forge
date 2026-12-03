#!/usr/bin/env node
/**
 * First-pilot cutover: Layer-1 SQL logic tests for the Storage write gate (Appendix A) and the
 * proposed Appendix A.1 finalization correction.
 *
 * - Runs on a throwaway embedded PostgreSQL (PGlite). No network, no Supabase, no staging/production access.
 * - Executes the Appendix A SQL extracted verbatim from the Decision Sheet and the A.1 SQL extracted
 *   verbatim from the proposal, so the tests cannot drift from the published text.
 * - Proves predicate/trigger semantics only. It does NOT prove Storage service behaviour (Layer 2).
 *
 * Usage: node scripts/ops/first-pilot-storage-gate/run-gate-logic-tests.mjs [--json-only]
 * Output: .artifacts/storage-finalization-gate/results.json (git-ignored)
 */
import { PGlite } from '@electric-sql/pglite';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const DOCS = resolve(ROOT, 'docs/operations/service-workflow');
const OUT_DIR = resolve(ROOT, '.artifacts/storage-finalization-gate');

const U1 = 'e2000000-0000-4000-8000-000000000001'; // allow-listed customer
const U2 = 'e2000000-0000-4000-8000-000000000002'; // allow-listed customer
const U3 = 'e2000000-0000-4000-8000-000000000003'; // NOT allow-listed customer
const SKEW_CODES = ['25006', '42501']; // BEFORE-ROW trigger (25006) or RLS WITH CHECK (42501)

// ---------- SQL extraction ----------
const readDoc = (name) => readFileSync(resolve(DOCS, name), 'utf8').split('\r\n').join('\n'); // Windows checkouts use CRLF

function extractAppendixA() {
  const md = readDoc('FIRST_PILOT_CUTOVER_DECISION_SHEET.md');
  const start = md.indexOf('## Appendix A');
  if (start < 0) throw new Error('Appendix A heading not found');
  const fenceStart = md.indexOf('```sql', start);
  const fenceEnd = md.indexOf('\n```', fenceStart + 6);
  const sql = md.slice(fenceStart + 6, fenceEnd);
  const smokeAt = sql.indexOf('-- SMOKE (R1');
  const resumeAt = sql.indexOf('-- RESUME (R2');
  if (smokeAt < 0 || resumeAt < 0) throw new Error('SMOKE/RESUME markers not found');
  return { pause: sql.slice(0, smokeAt), resume: sql.slice(resumeAt) };
}

function extractA1() {
  const md = readDoc('FIRST_PILOT_CUTOVER_STORAGE_FINALIZATION_PROPOSAL.md');
  const a = md.indexOf('\n-- A1-BEGIN\n') + 1; // line-anchored: prose may mention the markers
  const b = md.indexOf('\n-- A1-END\n') + 1;
  if (a < 1 || b < 1) throw new Error('A1 markers not found');
  return applyMutation(md.slice(a, b));
}

/**
 * Sensitivity self-check: `--mutate=F1..F7` deletes one guard from A.1; the suite is then expected to FAIL.
 * A suite that still passes with a guard removed does not actually test that guard.
 */
const MUTATIONS = {
  F1: /^.*mode = 'smoke'\) THEN RETURN false;.*$/m,
  F2: /^.*session_user <> 'supabase_storage_admin'.*$/m,
  F3: /^.*p_op NOT IN \('INSERT', 'UPDATE'\).*$/m,
  F4: /^.*p_new_owner_id IS NULL OR p_new_owner_id = ''.*$/m,
  F4b: /^.*IF NOT EXISTS \(SELECT 1 FROM cutover_ops\.smoke_allowlist\n.*THEN RETURN false; END IF;.*$/m,
  F5: /^.*v_role IN \('service_role', 'anon'\).*$/m,
  F6: /^.*v_sub IS NOT NULL AND v_sub <> p_new_owner_id.*$/m,
  F7: /^.*p_op = 'UPDATE' AND p_old_owner_id IS DISTINCT FROM.*$/m,
};
function applyMutation(a1) {
  const arg = process.argv.find((x) => x.startsWith('--mutate='));
  if (!arg) return a1;
  const key = arg.split('=')[1];
  const re = MUTATIONS[key];
  if (!re || !re.test(a1)) throw new Error(`unknown or unmatched mutation ${key}`);
  return a1.replace(re, '  -- (guard removed by --mutate)');
}

/** Install-time integration (proposal 3.1): replace the L2b function definition with the A1 block. */
function integrateA1(pause, a1) {
  const re = /-- L2b trigger function[\s\S]*?CREATE FUNCTION cutover_ops\.storage_write_gate_fn\(\)[\s\S]*?\n\$\$;\n/;
  if (!re.test(pause)) throw new Error('baseline L2b function block not found for integration');
  return pause.replace(re, () => `${a1}\n`);
}

// ---------- harness ----------
const results = [];
function record(phase, id, desc, pass, observed) {
  results.push({ phase, id, desc, pass, observed });
}

const STUBS = `
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE ROLE authenticator NOLOGIN;
CREATE ROLE supabase_storage_admin NOLOGIN;
GRANT anon, authenticated, service_role TO supabase_storage_admin;

CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '')::uuid
$$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role, supabase_storage_admin;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role, supabase_storage_admin;

CREATE SCHEMA storage;
CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE parts text[];
BEGIN
  parts := string_to_array(name, '/');
  RETURN parts[1:array_length(parts, 1) - 1];
END $$;
GRANT USAGE ON SCHEMA storage TO anon, authenticated, service_role, supabase_storage_admin;
GRANT EXECUTE ON FUNCTION storage.foldername(text) TO anon, authenticated, service_role, supabase_storage_admin;

CREATE TABLE storage.objects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket_id text NOT NULL, name text NOT NULL,
  owner uuid, owner_id text,
  metadata jsonb, user_metadata jsonb, version text,
  is_delete_marker boolean DEFAULT false, is_versioned boolean DEFAULT false,
  archived_at timestamptz,
  UNIQUE (bucket_id, name)
);
ALTER TABLE storage.objects OWNER TO supabase_storage_admin;
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
GRANT ALL ON storage.objects TO anon, authenticated, service_role;

-- Permissive bucket policies modelled on staging pg_policies (machine-photos own-folder rules).
CREATE POLICY mp_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'machine-photos' AND auth.uid() IS NOT NULL AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY mp_select ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'machine-photos' AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY mp_update ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'machine-photos' AND (storage.foldername(name))[1] = auth.uid()::text)
  WITH CHECK (bucket_id = 'machine-photos' AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY mp_delete ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'machine-photos' AND (storage.foldername(name))[1] = auth.uid()::text);
-- ticket-attachments: INSERT/SELECT only (no UPDATE/DELETE policy), as on staging.
CREATE POLICY ta_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'ticket-attachments');
CREATE POLICY ta_select ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'ticket-attachments');

-- Seed objects exist before PAUSE (an in-flight, pre-existing state).
INSERT INTO storage.objects (bucket_id, name, owner, owner_id, metadata, version)
VALUES ('machine-photos', '${U1}/a.txt', '${U1}', '${U1}', '{"size":1}', 'v1'),
       ('machine-photos', '${U2}/b.txt', '${U2}', '${U2}', '{"size":1}', 'v1'),
       ('ticket-attachments', 'tkt1/seed.txt', '${U3}', '${U3}', '{"size":1}', 'v1');
`;

async function freshDb(pauseSql, mode) {
  const db = new PGlite();
  await db.exec(STUBS);
  await db.exec(pauseSql);
  await db.exec(`INSERT INTO cutover_ops.smoke_allowlist (user_id) VALUES ('${U1}'), ('${U2}')`);
  if (mode === 'smoke') await db.exec(`UPDATE cutover_ops.write_gate SET mode = 'smoke', changed_at = now()`);
  return db;
}

/**
 * Executes statements in one transaction under a given session user (session_user), optional SET LOCAL ROLE
 * and JWT claims. Returns { ok, code, message, detail, rows }.
 */
async function exec(db, { session = 'postgres', role = null, claims = null, sql, params = [], commit = false }) {
  const out = { ok: true, code: null, message: null, detail: null, rows: null };
  if (session === 'postgres') await db.exec('SET SESSION AUTHORIZATION postgres');
  else await db.exec(`SET SESSION AUTHORIZATION ${session}`);
  try {
    await db.exec('BEGIN');
    if (role) await db.exec(`SET LOCAL ROLE ${role}`);
    if (claims !== null) await db.query(`SELECT set_config('request.jwt.claims', $1, true)`, [claims]);
    const r = await db.query(sql, params);
    out.rows = r.rows;
    out.rowCount = r.affectedRows ?? r.rows.length;
    await db.exec(commit ? 'COMMIT' : 'ROLLBACK');
  } catch (e) {
    out.ok = false;
    out.code = e.code ?? null;
    out.message = e.message;
    out.detail = e.detail ?? null;
    try { await db.exec('ROLLBACK'); } catch { /* already aborted */ }
  } finally {
    await db.exec('SET SESSION AUTHORIZATION postgres');
  }
  return out;
}

const count = async (db, where = 'true') =>
  Number((await db.query(`SELECT count(*)::int AS n FROM storage.objects WHERE ${where}`)).rows[0].n);

// Finalization-shaped statement, copied from the R-1 postgres_logs evidence (S4a) with a stub unique key.
const FINALIZE = `
INSERT INTO storage.objects ("name","bucket_id","owner","owner_id","metadata","user_metadata","version","is_delete_marker","is_versioned")
VALUES ($1,$2,$3::uuid,$4,'{"size":2}','{}', $5, false, false)
ON CONFLICT (bucket_id, name) DO UPDATE SET "owner"=EXCLUDED."owner","owner_id"=EXCLUDED."owner_id",
  "metadata"=EXCLUDED."metadata","user_metadata"=EXCLUDED."user_metadata","version"=EXCLUDED."version",
  "is_delete_marker"=EXCLUDED."is_delete_marker","is_versioned"=EXCLUDED."is_versioned"
RETURNING name, version`;
const fin = (name, bucket, owner, version = 'v2') => ({ sql: FINALIZE, params: [name, bucket, owner, owner, version] });
const finNullOwner = (name, bucket) => ({ sql: FINALIZE, params: [name, bucket, null, null, 'v2'] });

const claimsOf = (role, sub) => JSON.stringify(sub ? { role, sub } : { role });

function expectOk(phase, id, desc, r) { record(phase, id, desc, r.ok === true, r.ok ? 'ok' : `${r.code} ${r.message}`); }
function expectBlocked(phase, id, desc, r, codes = ['25006']) {
  record(phase, id, desc, r.ok === false && codes.includes(r.code), r.ok ? 'UNEXPECTEDLY ALLOWED' : `${r.code} ${r.message}`);
}

// ---------- phases ----------
async function phaseBaseline(a) {
  const P = 'B-baseline';
  const db = await freshDb(a.pause, 'smoke');
  expectOk(P, 'B1', 'allow-listed user-context INSERT (permission-probe analogue) passes',
    await exec(db, { session: 'supabase_storage_admin', role: 'authenticated', claims: claimsOf('authenticated', U1),
      sql: `INSERT INTO storage.objects (bucket_id,name,owner,owner_id,metadata,version) VALUES ('machine-photos','${U1}/p.txt','${U1}','${U1}','{}','v1')` }));
  const f = fin(`${U1}/new.txt`, 'machine-photos', U1);
  expectBlocked(P, 'B2', 'R1-F1 REPRODUCED: finalization INSERT for allow-listed owner, no claims, is blocked 25006',
    await exec(db, { session: 'supabase_storage_admin', ...f }));
  expectBlocked(P, 'B3', 'R1-F1 REPRODUCED: same with an internal-role claim is blocked 25006',
    await exec(db, { session: 'supabase_storage_admin', claims: claimsOf('supabase_storage_admin'), ...f }));
  await db.close();
}

/** Full control matrix, executed against a database that has A.1 installed (hot-swap or integrated). */
async function phaseMatrix(P, db) {
  const SA = 'supabase_storage_admin';

  // --- closed mode: unchanged behaviour ---
  await db.exec(`UPDATE cutover_ops.write_gate SET mode = 'closed', changed_at = now()`);
  expectBlocked(P, 'K1', 'closed: finalization for allow-listed owner, no claims -> 25006 (F1)',
    await exec(db, { session: SA, ...fin(`${U1}/k1.txt`, 'machine-photos', U1) }));
  expectBlocked(P, 'K2', 'closed: finalization with internal-role claim -> 25006 (F1)',
    await exec(db, { session: SA, claims: claimsOf(SA), ...fin(`${U1}/k2.txt`, 'machine-photos', U1) }));
  expectBlocked(P, 'K3', 'closed: allow-listed user-context INSERT -> blocked',
    await exec(db, { session: SA, role: 'authenticated', claims: claimsOf('authenticated', U1),
      sql: `INSERT INTO storage.objects (bucket_id,name,owner,owner_id,metadata,version) VALUES ('machine-photos','${U1}/k3.txt','${U1}','${U1}','{}','v1')` }), SKEW_CODES);
  expectBlocked(P, 'K4', 'closed: internal DELETE -> 25006',
    await exec(db, { session: SA, sql: `DELETE FROM storage.objects WHERE name = '${U1}/a.txt'` }));
  expectBlocked(P, 'K5', 'closed: service_role-shaped INSERT (no owner, role claim) -> 25006',
    await exec(db, { session: SA, role: 'service_role', claims: claimsOf('service_role'), ...finNullOwner('k5.txt', 'ticket-attachments') }));

  // --- smoke mode ---
  await db.exec(`UPDATE cutover_ops.write_gate SET mode = 'smoke', changed_at = now()`);
  const before = await count(db);

  const a1 = await exec(db, { session: SA, ...fin(`${U1}/upload.txt`, 'machine-photos', U1), commit: true });
  expectOk(P, 'A1', 'smoke: finalization INSERT, no claims, allow-listed owner -> COMPLETES (the fix)', a1);
  record(P, 'A1-row', 'A1 left exactly one new row owned by U1', (await count(db)) === before + 1 &&
    (await count(db, `name='${U1}/upload.txt' AND owner_id='${U1}'`)) === 1, `rows=${await count(db)}`);
  expectOk(P, 'A2', 'smoke: finalization with internal-role claim (shape B) -> completes',
    await exec(db, { session: SA, claims: claimsOf(SA), ...fin(`${U1}/shapeB.txt`, 'machine-photos', U1) }));
  expectOk(P, 'A3', 'smoke: finalization with postgres-role claim (shape C) -> completes',
    await exec(db, { session: SA, claims: claimsOf('postgres'), ...fin(`${U1}/shapeC.txt`, 'machine-photos', U1) }));
  expectOk(P, 'A4', 'smoke: finalization claiming the owner as sub -> completes',
    await exec(db, { session: SA, claims: claimsOf('authenticated', U1), ...fin(`${U1}/shapeD.txt`, 'machine-photos', U1) }));
  const ov = await exec(db, { session: SA, ...fin(`${U1}/a.txt`, 'machine-photos', U1, 'v9'), commit: true });
  expectOk(P, 'O1', 'smoke: owner overwrite of own object (INSERT..ON CONFLICT DO UPDATE) -> completes (F7 holds)', ov);
  record(P, 'O1-state', 'O1 changed version to v9 and kept owner U1',
    (await count(db, `name='${U1}/a.txt' AND version='v9' AND owner_id='${U1}'`)) === 1, '');

  // blocked: ownership / identity / role
  const n0 = await count(db);
  expectBlocked(P, 'X1', 'smoke: finalization for NON-allow-listed owner (U3) -> 25006 (F4)',
    await exec(db, { session: SA, ...fin(`${U3}/x1.txt`, 'machine-photos', U3) }));
  expectBlocked(P, 'X2', 'smoke: service_role-shaped finalization (owner NULL, no claims) -> 25006 (F4)',
    await exec(db, { session: SA, ...finNullOwner('x2.txt', 'ticket-attachments') }));
  expectBlocked(P, 'X2b', 'smoke: owner empty string -> 25006 (F4)',
    await exec(db, { session: SA, sql: FINALIZE, params: ['x2b.txt', 'ticket-attachments', null, '', 'v2'] }));
  expectBlocked(P, 'X3', 'smoke: role claim service_role even with allow-listed owner -> 25006 (F5)',
    await exec(db, { session: SA, role: 'service_role', claims: claimsOf('service_role'), ...fin(`${U1}/x3.txt`, 'machine-photos', U1) }));
  expectBlocked(P, 'X4', 'smoke: role claim anon even with allow-listed owner -> 25006 (F5)',
    await exec(db, { session: SA, claims: claimsOf('anon'), ...fin(`${U1}/x4.txt`, 'machine-photos', U1) }));
  expectBlocked(P, 'X5', 'smoke: internal-role claim carrying sub U2 != owner U1 -> 25006 (F6)',
    await exec(db, { session: SA, claims: claimsOf(SA, U2), ...fin(`${U1}/x5.txt`, 'machine-photos', U1) }));
  expectBlocked(P, 'X5b', 'smoke: malformed claims JSON fails closed (statement errors, nothing written)',
    await exec(db, { session: SA, claims: '{not json', ...fin(`${U1}/x5b.txt`, 'machine-photos', U1) }), ['22P02', '25006']);
  expectBlocked(P, 'X6', 'smoke: cross-owner overwrite (U2 finalizing over U1 object) -> 25006 (F7)',
    await exec(db, { session: SA, ...fin(`${U1}/a.txt`, 'machine-photos', U2, 'v7') }));
  record(P, 'X6-state', 'X6 left the target object untouched (owner U1, version v9)',
    (await count(db, `name='${U1}/a.txt' AND version='v9' AND owner_id='${U1}'`)) === 1, '');
  expectBlocked(P, 'X7', 'smoke: non-storage-admin session (postgres) finalization-shaped write -> 25006 (F2)',
    await exec(db, { session: 'postgres', ...fin(`${U1}/x7.txt`, 'machine-photos', U1) }));
  expectBlocked(P, 'X8', 'smoke: internal DELETE by storage admin, even for allow-listed owner -> 25006 (F3)',
    await exec(db, { session: SA, sql: `DELETE FROM storage.objects WHERE name = '${U1}/a.txt'` }));
  record(P, 'X8-state', 'X8 left the object in place', (await count(db, `name='${U1}/a.txt'`)) === 1, '');
  expectBlocked(P, 'X9', 'smoke: internal UPDATE changing owner U1 -> U2 -> 25006 (F7)',
    await exec(db, { session: SA, sql: `UPDATE storage.objects SET owner_id='${U2}', owner='${U2}' WHERE name='${U1}/a.txt'` }));
  expectBlocked(P, 'X10', 'smoke: internal UPDATE of a non-allow-listed owner\'s object -> 25006 (F4)',
    await exec(db, { session: SA, sql: `UPDATE storage.objects SET metadata='{"x":1}' WHERE name='tkt1/seed.txt'` }));
  record(P, 'X-rows', 'blocked cases created no rows (count unchanged since n0)', (await count(db)) === n0, `n0=${n0} now=${await count(db)}`);

  // caller-claim paths (probe analogues, delete, cross-tenant, anon)
  expectOk(P, 'D1', 'smoke: owner deletes own object under caller claims (caller-claim path, as Storage does)',
    await exec(db, { session: SA, role: 'authenticated', claims: claimsOf('authenticated', U1),
      sql: `DELETE FROM storage.objects WHERE name='${U1}/shapeB.txt'`, commit: true }));
  record(P, 'D1-state', 'D1 removed the row', (await count(db, `name='${U1}/shapeB.txt'`)) === 0, '');
  const d2 = await exec(db, { session: SA, role: 'authenticated', claims: claimsOf('authenticated', U2),
    sql: `DELETE FROM storage.objects WHERE name='${U1}/a.txt'`, commit: true });
  record(P, 'D2', 'smoke: non-owner (U2) delete of U1 object deletes 0 rows (RLS)', d2.ok && d2.rowCount === 0, `ok=${d2.ok} rows=${d2.rowCount}`);
  const d3 = await exec(db, { session: SA, role: 'authenticated', claims: claimsOf('authenticated', U1),
    sql: `DELETE FROM storage.objects WHERE name='tkt1/seed.txt'`, commit: true });
  record(P, 'D3', 'smoke: delete in ticket-attachments (no DELETE policy) deletes 0 rows',
    d3.ok && d3.rowCount === 0 && (await count(db, `name='tkt1/seed.txt'`)) === 1, `ok=${d3.ok} rows=${d3.rowCount}`);
  const d4 = await exec(db, { session: SA, role: 'authenticated', claims: claimsOf('authenticated', U3),
    sql: `DELETE FROM storage.objects WHERE name='${U2}/b.txt'`, commit: true });
  record(P, 'D4', 'smoke: non-allow-listed user delete deletes 0 rows or errors, object intact',
    (!d4.ok || d4.rowCount === 0) && (await count(db, `name='${U2}/b.txt'`)) === 1, `ok=${d4.ok} ${d4.code ?? ''} rows=${d4.rowCount}`);
  expectBlocked(P, 'X11', 'smoke: non-allow-listed user INSERT into own folder -> blocked',
    await exec(db, { session: SA, role: 'authenticated', claims: claimsOf('authenticated', U3),
      sql: `INSERT INTO storage.objects (bucket_id,name,owner,owner_id,metadata,version) VALUES ('machine-photos','${U3}/z.txt','${U3}','${U3}','{}','v1')` }), SKEW_CODES);
  expectBlocked(P, 'X12', 'smoke: allow-listed user INSERT into another owner\'s folder -> 42501 (bucket policy)',
    await exec(db, { session: SA, role: 'authenticated', claims: claimsOf('authenticated', U1),
      sql: `INSERT INTO storage.objects (bucket_id,name,owner,owner_id,metadata,version) VALUES ('machine-photos','${U2}/z.txt','${U1}','${U1}','{}','v1')` }), ['42501']);
  expectBlocked(P, 'X13', 'smoke: anon INSERT -> blocked',
    await exec(db, { session: SA, role: 'anon', claims: claimsOf('anon'),
      sql: `INSERT INTO storage.objects (bucket_id,name,metadata,version) VALUES ('ticket-attachments','anon.txt','{}','v1')` }), SKEW_CODES);
  expectBlocked(P, 'X14', 'smoke: service_role direct INSERT (BYPASSRLS, no owner) -> 25006',
    await exec(db, { session: SA, role: 'service_role', claims: claimsOf('service_role'),
      sql: `INSERT INTO storage.objects (bucket_id,name,metadata,version) VALUES ('ticket-attachments','sr.txt','{}','v1')` }));

  // revocation takes effect immediately (race analogue for no-orphan failure)
  const nBefore = await count(db);
  await db.exec(`DELETE FROM cutover_ops.smoke_allowlist WHERE user_id = '${U1}'`);
  expectBlocked(P, 'F1-race', 'smoke: allow-list entry removed after probe -> finalization denied, no row (F4 per row)',
    await exec(db, { session: SA, ...fin(`${U1}/late.txt`, 'machine-photos', U1) }));
  record(P, 'F1-race-rows', 'no row created by the revoked finalization', (await count(db)) === nBefore, '');
  await db.exec(`INSERT INTO cutover_ops.smoke_allowlist (user_id) VALUES ('${U1}')`);

  // direct helper checks via a harness-only shim (the helper itself is REVOKEd from PUBLIC)
  await db.exec(`CREATE FUNCTION public.t_helper(op text, o text, n text) RETURNS boolean
    LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$ SELECT cutover_ops.storage_finalization_allowed(op, o, n) $$;
    GRANT EXECUTE ON FUNCTION public.t_helper(text, text, text) TO supabase_storage_admin;`);
  const helper = async (op, o, n, session = SA) =>
    (await exec(db, { session, sql: `SELECT public.t_helper($1, $2, $3) AS v`, params: [op, o, n] })).rows?.[0]?.v;
  record(P, 'H1', 'helper: DELETE is never admitted, even for an allow-listed owner (F3)', (await helper('DELETE', U1, U1)) === false, '');
  record(P, 'H2', 'helper: NULL owner is never admitted (F4)', (await helper('INSERT', null, null)) === false, '');
  record(P, 'H3', 'helper: allow-listed owner INSERT is admitted (sanity)', (await helper('INSERT', null, U1)) === true, '');
  record(P, 'H4', 'helper: owner id compare is case-insensitive for the allow-list', (await helper('INSERT', null, U1.toUpperCase())) === true, '');
  record(P, 'H5', 'helper: non-storage-admin session is refused (F2)', (await helper('INSERT', null, U1, 'postgres')) === false, '');
  await db.exec(`DROP FUNCTION public.t_helper(text, text, text)`);

  // closing the gate again takes effect immediately
  await db.exec(`UPDATE cutover_ops.write_gate SET mode = 'closed', changed_at = now()`);
  expectBlocked(P, 'M1', 'mode flipped back to closed -> same finalization now blocked (F1)',
    await exec(db, { session: SA, ...fin(`${U1}/m1.txt`, 'machine-photos', U1) }));
  await db.exec(`UPDATE cutover_ops.write_gate SET mode = 'smoke', changed_at = now()`);

  // diagnostics: DETAIL carries role names/booleans only, never user ids
  const d = await exec(db, { session: SA, claims: claimsOf('service_role', U1), ...fin(`${U3}/det.txt`, 'machine-photos', U3) });
  record(P, 'DETAIL', 'denial DETAIL is present, names the session shape, and contains no UUIDs',
    d.ok === false && typeof d.detail === 'string' && /session_user=supabase_storage_admin/.test(d.detail) &&
    !/[0-9a-f]{8}-[0-9a-f]{4}-/.test(d.detail), String(d.detail));
}

async function phaseA(a, a1) {
  const P = 'A-hotswap';
  const db = await freshDb(a.pause, 'closed');
  await db.exec(a1); // in-place swap on an already paused database; trigger is not re-created
  const trg = (await db.query(`SELECT count(*)::int AS n FROM pg_trigger WHERE tgname='cutover_storage_write_gate'`)).rows[0].n;
  record(P, 'A-trigger', 'hot-swap leaves exactly one cutover_storage_write_gate trigger', trg === 1, String(trg));
  await phaseMatrix(P, db);
  await db.close();
}

async function phaseIT(a, a1) {
  const P = 'I-integrated';
  const integrated = integrateA1(a.pause, a1);
  const db = await freshDb(integrated, 'closed');
  await phaseMatrix(P, db);

  // ---- teardown (T): unchanged RESUME text, run from the A.1-installed state ----
  const T = 'T-teardown';
  await db.exec(a.resume);
  const q = async (sql) => (await db.query(sql)).rows[0];
  record(T, 'T1', 'schema cutover_ops absent', (await q(`SELECT count(*)::int n FROM pg_namespace WHERE nspname='cutover_ops'`)).n === 0, '');
  record(T, 'T2', 'no cutover_storage_write_gate trigger remains', (await q(`SELECT count(*)::int n FROM pg_trigger WHERE tgname='cutover_storage_write_gate'`)).n === 0, '');
  record(T, 'T3', 'no cutover_write_gate_% policies remain', (await q(`SELECT count(*)::int n FROM pg_policies WHERE schemaname='storage' AND tablename='objects' AND policyname LIKE 'cutover\\_write\\_gate\\_%'`)).n === 0, '');
  record(T, 'T4', 'neither gate function exists in any schema', (await q(`SELECT count(*)::int n FROM pg_proc WHERE proname IN ('storage_finalization_allowed','storage_write_gate_fn','smoke_actor_allowed','rest_write_gate')`)).n === 0, '');
  record(T, 'T5', 'authenticator has no pgrst.db_pre_request',
    (await q(`SELECT count(*)::int n FROM pg_db_role_setting s JOIN pg_roles r ON r.oid=s.setrole WHERE r.rolname='authenticator' AND array_to_string(s.setconfig,',') LIKE '%db_pre_request%'`)).n === 0, '');
  expectOk(T, 'T6', 'ungated finalization-shaped write by supabase_storage_admin succeeds after RESUME',
    await exec(db, { session: 'supabase_storage_admin', ...finNullOwner('post-resume.txt', 'ticket-attachments') }));
  expectOk(T, 'T7', 'ungated non-allow-listed user-context write succeeds after RESUME (bucket policy only)',
    await exec(db, { session: 'supabase_storage_admin', role: 'authenticated', claims: claimsOf('authenticated', U3),
      sql: `INSERT INTO storage.objects (bucket_id,name,owner,owner_id,metadata,version) VALUES ('machine-photos','${U3}/after.txt','${U3}','${U3}','{}','v1')` }));
  await db.close();
}

// ---------- main ----------
process.on('uncaughtException',(e)=>{console.error('UNCAUGHT after',results.at(-1)?.phase,results.at(-1)?.id,'::',e.message);process.exit(2)});
const appendixA = extractAppendixA();
const a1 = extractA1();
await phaseBaseline(appendixA);
await phaseA(appendixA, a1);
await phaseIT(appendixA, a1);

mkdirSync(OUT_DIR, { recursive: true });
const failed = results.filter((r) => !r.pass);
const summary = {
  generated_at: new Date().toISOString(),
  scope: 'Layer 1 SQL logic only (PGlite); not a Storage service test',
  total: results.length,
  passed: results.length - failed.length,
  failed: failed.length,
  by_phase: Object.fromEntries([...new Set(results.map((r) => r.phase))].map((p) => {
    const rs = results.filter((r) => r.phase === p);
    return [p, { total: rs.length, passed: rs.filter((r) => r.pass).length }];
  })),
  results,
};
if (!process.argv.some((x) => x.startsWith('--mutate='))) writeFileSync(resolve(OUT_DIR, 'results.json'), JSON.stringify(summary, null, 2));

if (!process.argv.includes('--json-only')) {
  for (const r of results) console.log(`${r.pass ? 'PASS' : 'FAIL'}  [${r.phase}] ${r.id}  ${r.desc}${r.pass ? '' : `  -> ${r.observed}`}`);
  console.log(`\n${summary.passed}/${summary.total} passed`, JSON.stringify(summary.by_phase));
}
process.exit(failed.length ? 1 : 0);
