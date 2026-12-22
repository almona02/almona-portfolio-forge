// AS-002B2 production qualification — managed Supabase acceptance tests for the
// eight account-free service customer party RPCs. Synthetic identities only;
// caller-scoped authenticated clients (admin / sales_rep / support / customer /
// technician / anon) are kept separate, and the service role is used ONLY for
// provisioning + cleanup of profiles/Auth, never as a substitute for caller
// identity. The five AS-002B2 tables (and their audit/event tables) are private
// to service_role (revoked), so positive verification of those tables is done
// via SCOPED, READ-ONLY psql against the postgres DB URL — never the service
// role. Subprocess errors are sanitized (no DB URL / secrets). Never logs
// credentials.
//
// Assertion names must match assertion-inventory.txt exactly. Results are
// written to 02_results.json for packet reconciliation.
import { createClient } from '@supabase/supabase-js';
import { writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { classifyAnonymousAuth, mapAnonymousSignIn } from '../as002b2-staging-qualification/anon-auth.mjs';
import { validateProdTargets } from './target-validate-prod.mjs';
import { classifyDirectRead, classifyStaleRevision } from '../as002b2-staging-qualification/direct-read.mjs';

const url = process.env.SUPABASE_URL;
const serviceKey = process.env.SERVICE_ROLE_KEY;
const anonKey = process.env.ANON_KEY;
const dbUrl = process.env.PROD_DB_URL;
if (!url || !serviceKey || !anonKey || !dbUrl) {
  console.error('missing SUPABASE_URL / SERVICE_ROLE_KEY / ANON_KEY / PROD_DB_URL');
  process.exit(2);
}

// Validate DB and API targets before any connection (direct invocation safety).
validateProdTargets(url, dbUrl);

const results = [];
const rec = (name, ok, detail = '') => {
  results.push({ name, ok, status: ok ? 'pass' : 'fail', detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + detail : ''}`);
};
const unverified = (name, detail = '') => {
  results.push({ name, ok: false, status: 'unverified', detail });
  console.log(`UNVERIFIED ${name} :: ${detail}`);
};

const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
const anon = createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } });
const authed = (token) => createClient(url, anonKey, {
  auth: { autoRefreshToken: false, persistSession: false },
  global: { headers: { Authorization: `Bearer ${token}` } },
});
const makeAuthClient = () => createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } });

const stamp = Date.now();
const PASSWORD = 'SyntheticOnly-1234!';
const MARKER = `as002b2-stg-${stamp}`;

const created = { userIds: [], centerIds: [], partyIds: [], anonUserIds: [] };

// Sanitized psql via the postgres DB URL (private-table scoped reads + cleanup).
function psql(sql) {
  try {
    return execFileSync('psql', [dbUrl, '-v', 'ON_ERROR_STOP=1', '-Atc', sql], { encoding: 'utf8' }).trim();
  } catch (e) {
    const raw = String(e?.stderr ?? e?.message ?? e);
    const sanitized = raw.replace(/[a-z0-9]+:\/\/[^\s"']+/gi, '[REDACTED]');
    throw new Error(`psql error: ${sanitized}`);
  }
}
function psqlCount(sql) {
  const v = psql(sql);
  const n = Number(v);
  if (v === '' || Number.isNaN(n)) throw new Error(`unexpected count result (got '${v}')`);
  return n;
}

// Bounded GET against the PostgREST REST endpoint (for direct-read denial probes).
// Returns { status, body } where a timeout / transport failure yields status 0.
async function boundedGet(path, headers) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const resp = await fetch(`${url}${path}`, { headers, signal: controller.signal });
    const body = await resp.json().catch(() => null);
    return { status: resp.status, body };
  } catch {
    return { status: 0, body: null };
  } finally {
    clearTimeout(timer);
  }
}
// A denial requires a bounded HTTP denial status AND the exact SQLSTATE 42501
// (production predicate imported from direct-read.mjs).

// Bounded POST against the PostgREST RPC endpoint (for the stale-revision HTTP
// status + body). A timeout / transport failure yields status 0.
async function boundedPost(path, body, token) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const resp = await fetch(`${url}${path}`, {
      method: 'POST',
      headers: { apikey: anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const b = await resp.json().catch(() => null);
    return { status: resp.status, body: b };
  } catch {
    return { status: 0, body: null };
  } finally {
    clearTimeout(timer);
  }
}

const code = (error) => error?.code ?? '';
const isCode = (error, c) => !!error && code(error) === c;
const rpc = (client, fn, args) => client.rpc(fn, args);

const regArgs = (centerId, name, phone, key, overrides = {}) => ({
  p_center_id: centerId,
  p_customer_type: 'individual',
  p_display_name: name,
  p_phone: phone,
  p_email: null,
  p_governorate: null,
  p_contact_consent: 'unknown',
  p_idempotency_key: key,
  p_confirmed_match_ids: null,
  p_duplicate_reason: null,
  ...overrides,
});
const hintIds = (error) => (error?.hint ?? '').split(',').map((s) => s.trim()).filter(Boolean).sort();

let fatalError = null;
let base = null;

try {
  // --- Baseline persisted state (must succeed; missing baseline -> NO-GO) ---
  base = {
    parties: psqlCount('SELECT count(*) FROM public.service_customer_parties'),
    centers: psqlCount('SELECT count(*) FROM public.service_centers'),
    memberships: psqlCount('SELECT count(*) FROM public.service_center_memberships'),
    events: psqlCount('SELECT count(*) FROM public.service_center_membership_events'),
    audits: psqlCount('SELECT count(*) FROM public.service_customer_party_audit'),
  };

  // --- Synthetic identities ---
  const mkUser = async (suffix) => {
    const email = `as002b2-${stamp}-${suffix}@example.invalid`;
    const { data, error } = await admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
    if (data?.user?.id) created.userIds.push(data.user.id);
    return { id: data?.user?.id, email, error };
  };
  const uAdmin = await mkUser('admin');
  const uSales = await mkUser('sales');
  const uSupport = await mkUser('support');
  const uCust = await mkUser('cust');
  const uTech = await mkUser('tech');
  rec('auth.create 5 synthetic users', [uAdmin, uSales, uSupport, uCust, uTech].every((u) => u.id));

  const signIn = async (email) => {
    const c = makeAuthClient();
    const { data, error } = await c.auth.signInWithPassword({ email, password: PASSWORD });
    return { token: data?.session?.access_token, error };
  };
  const [sAdmin, sSales, sSupport, sCust, sTech] = await Promise.all([
    signIn(uAdmin.email), signIn(uSales.email), signIn(uSupport.email), signIn(uCust.email), signIn(uTech.email),
  ]);
  rec('auth.signin 5 synthetic users', [sAdmin, sSales, sSupport, sCust, sTech].every((s) => s.token));

  const cAdmin = authed(sAdmin.token);
  const cSales = authed(sSales.token);
  const cSupport = authed(sSupport.token);
  const cCust = authed(sCust.token);
  const cTech = authed(sTech.token);

  // --- Provision roles ---
  const roleMap = [[uAdmin.id, 'admin'], [uSales.id, 'sales_rep'], [uSupport.id, 'support'], [uCust.id, 'customer'], [uTech.id, 'technician']];
  const ups = [];
  for (const [uid, role] of roleMap) {
    const { error } = await admin.from('profiles').upsert({ id: uid, role });
    ups.push(!error);
  }
  rec('profiles.role provisioned (5)', ups.every(Boolean), ups.map((v) => (v ? '1' : '0')).join(''));
  const rb = [];
  for (const [uid, role] of roleMap) {
    const { data, error } = await admin.from('profiles').select('role').eq('id', uid).single();
    rb.push(!error && data?.role === role);
  }
  rec('profiles.role read-back (5 roles)', rb.every(Boolean), rb.map((v) => (v ? '1' : '0')).join(''));

  // --- Centers A + B (+ C inactive) ---
  const mkCenter = async (tag) => {
    const { data, error } = await rpc(cAdmin, 'admin_create_service_center', { p_name: `Synthetic ${tag}`, p_slug: `synth-${stamp}-${tag.toLowerCase()}`, p_governorate: null });
    if (data?.id) created.centerIds.push(data.id);
    return { id: data?.id, error };
  };
  const centerA = await mkCenter('A');
  const centerB = await mkCenter('B');
  rec('rpc.admin creates center A', !!centerA.id, centerA.error?.message ?? '');
  rec('rpc.admin creates center B', !!centerB.id, centerB.error?.message ?? '');
  const badCenter = await rpc(cSales, 'admin_create_service_center', { p_name: 'X', p_slug: `bad-${stamp}`, p_governorate: null });
  rec('rpc.non-admin create center denied (42501)', isCode(badCenter.error, '42501'), `code=${code(badCenter.error)}`);
  const centerC = await mkCenter('C');
  psql(`UPDATE public.service_centers SET is_active = false WHERE id = '${centerC.id}'`);

  // --- Memberships ---
  const prov = async (centerId, profileId) => {
    const { data, error } = await rpc(cAdmin, 'admin_provision_service_center_membership', { p_center_id: centerId, p_profile_id: profileId });
    return { ok: !error, error };
  };
  const mAdmin = await prov(centerA.id, uAdmin.id);
  const mSales = await prov(centerA.id, uSales.id);
  const mSupport = await prov(centerA.id, uSupport.id);
  await prov(centerB.id, uSales.id);
  await prov(centerC.id, uAdmin.id);
  rec('rpc.admin provisions memberships (3)', mAdmin.ok && mSales.ok && mSupport.ok, `${mAdmin.error?.message ?? ''} ${mSales.error?.message ?? ''} ${mSupport.error?.message ?? ''}`);
  const badProv = await rpc(cSales, 'admin_provision_service_center_membership', { p_center_id: centerA.id, p_profile_id: uSales.id });
  rec('rpc.non-admin provision denied (42501)', isCode(badProv.error, '42501'), `code=${code(badProv.error)}`);
  const grants = psqlCount(`SELECT count(*) FROM public.service_center_membership_events WHERE service_center_id='${centerA.id}' AND action='granted'`);
  rec('membership.grant history persisted', grants >= 3, `rows=${grants}`);

  // list_employee_service_centers (positive): sales is a member of A and B.
  const listRes = await rpc(cSales, 'list_employee_service_centers', {});
  const listedIds = (listRes.data?.centers ?? []).map((c) => c.id).sort();
  rec('rpc.list centers returns A+B (sales)', !listRes.error && listedIds.includes(centerA.id) && listedIds.includes(centerB.id), `ids=${listedIds.join(',')}`);

  // --- Directory authorization matrix (members are active) ---
  const partyAdmin = await rpc(cAdmin, 'register_service_customer_party', regArgs(centerA.id, 'Admin Party', '01011110001', `p-admin-${stamp}`));
  if (partyAdmin.data?.id) created.partyIds.push(partyAdmin.data.id);
  rec('rpc.admin creates party (member)', !partyAdmin.error && !!partyAdmin.data?.id, partyAdmin.error?.message ?? '');
  const partySales = await rpc(cSales, 'register_service_customer_party', regArgs(centerA.id, 'Sales Party', '01011110002', `p-sales-${stamp}`));
  if (partySales.data?.id) created.partyIds.push(partySales.data.id);
  rec('rpc.sales creates party (member)', !partySales.error && !!partySales.data?.id, partySales.error?.message ?? '');
  const partySupport = await rpc(cSupport, 'register_service_customer_party', regArgs(centerA.id, 'Support Party', '01011110003', `p-support-${stamp}`));
  if (partySupport.data?.id) created.partyIds.push(partySupport.data.id);
  rec('rpc.support creates party (member)', !partySupport.error && !!partySupport.data?.id, partySupport.error?.message ?? '');

  // get_service_customer_party (positive, own center).
  const getRes = await rpc(cAdmin, 'get_service_customer_party', { p_party_id: partyAdmin.data?.id });
  rec('rpc.get party positive (own center)', !getRes.error && getRes.data?.id === partyAdmin.data?.id, getRes.error?.message ?? '');

  // --- Revoke support, verify history + revoked denial ---
  const revoke = await rpc(cAdmin, 'admin_revoke_service_center_membership', { p_center_id: centerA.id, p_profile_id: uSupport.id });
  rec('rpc.admin revokes membership', !revoke.error, revoke.error?.message ?? '');
  const revokes = psqlCount(`SELECT count(*) FROM public.service_center_membership_events WHERE service_center_id='${centerA.id}' AND action='revoked'`);
  rec('membership.revoke history persisted', revokes === 1, `rows=${revokes}`);
  const partySupport2 = await rpc(cSupport, 'register_service_customer_party', regArgs(centerA.id, 'Support Again', '01011110004', `p-support2-${stamp}`));
  rec('rpc.revoked membership denied (42501)', isCode(partySupport2.error, '42501'), `code=${code(partySupport2.error)}`);

  // --- Role denials (customer/technician/anon) ---
  const custRes = await rpc(cCust, 'register_service_customer_party', regArgs(centerA.id, 'Cust Party', '01011110005', `p-cust-${stamp}`));
  rec('rpc.customer denied (42501)', isCode(custRes.error, '42501'), `code=${code(custRes.error)}`);
  const techRes = await rpc(cTech, 'register_service_customer_party', regArgs(centerA.id, 'Tech Party', '01011110006', `p-tech-${stamp}`));
  rec('rpc.technician denied (42501)', isCode(techRes.error, '42501'), `code=${code(techRes.error)}`);
  const anonRes = await rpc(anon, 'register_service_customer_party', regArgs(centerA.id, 'Anon Party', '01011110007', `p-anon-${stamp}`));
  rec('rpc.anon denied (42501)', isCode(anonRes.error, '42501'), `code=${code(anonRes.error)}`);

  // --- Anonymous-auth provider evidence (PR #195 mechanism) ---
  let settingsResult;
  try {
    const resp = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: anonKey } });
    if (!resp.ok) throw new Error(`settings HTTP ${resp.status}`);
    const raw = await resp.json();
    settingsResult = { ok: true, anonymousUsers: raw?.external?.anonymous_users };
    writeFileSync('.artifacts/as002b2-staging-qualification/00_anon_settings.json', JSON.stringify(raw));
    rec('anon.settings fetch valid', typeof raw?.external?.anonymous_users === 'boolean', `anonymous_users=${raw?.external?.anonymous_users}`);
  } catch (e) {
    settingsResult = { ok: false, error: String(e?.message ?? e).replace(/https?:\/\/[^\s"']+/g, '[REDACTED]') };
    rec('anon.settings fetch valid', false, settingsResult.error);
  }

  const anonSign = await makeAuthClient().auth.signInAnonymously();
  const signInResult = mapAnonymousSignIn(anonSign);
  // Register every captured identity for cleanup BEFORE classifying the outcome.
  for (const id of signInResult.userIds) {
    if (!created.anonUserIds.includes(id)) created.anonUserIds.push(id);
  }

  const anonCls = classifyAnonymousAuth(settingsResult, signInResult);
  if (anonCls.verdict === 'unverified') {
    unverified('rpc.anon-auth denied (42501)', anonCls.detail);
  } else if (anonCls.verdict === 'fail') {
    rec('rpc.anon-auth denied (42501)', false, anonCls.detail);
  } else {
    const anonAuthed = authed(signInResult.token);
    const anonAuthRes = await rpc(anonAuthed, 'register_service_customer_party', regArgs(centerA.id, 'AnonAuth Party', '01011110008', `p-anonauth-${stamp}`));
    rec('rpc.anon-auth denied (42501)', isCode(anonAuthRes.error, '42501'), `code=${code(anonAuthRes.error)}`);
  }

  // Admin without membership in center B does not bypass isolation.
  const adminNoMem = await rpc(cAdmin, 'register_service_customer_party', regArgs(centerB.id, 'Admin NoMem', '01011110009', `p-adminnomem-${stamp}`));
  rec('rpc.admin no-membership denied (42501)', isCode(adminNoMem.error, '42501'), `code=${code(adminNoMem.error)}`);
  // Inactive center denies even with an active membership.
  const inactive = await rpc(cAdmin, 'register_service_customer_party', regArgs(centerC.id, 'Inactive Party', '01011110010', `p-inactive-${stamp}`));
  rec('rpc.inactive center denied (42501)', isCode(inactive.error, '42501'), `code=${code(inactive.error)}`);

  // Cross-center (sales is a member of center A and center B).
  const partyInB = await rpc(cSales, 'register_service_customer_party', regArgs(centerB.id, 'B Party', '01011110011', `p-b-${stamp}`));
  if (partyInB.data?.id) created.partyIds.push(partyInB.data.id);
  const crossSearch = await rpc(cAdmin, 'search_service_customer_parties', { p_center_id: centerB.id, p_query: null, p_phone: null, p_customer_type: null, p_limit: 20 });
  rec('rpc.cross-center search denied (42501)', isCode(crossSearch.error, '42501'), `code=${code(crossSearch.error)}`);
  const crossGet = await rpc(cAdmin, 'get_service_customer_party', { p_party_id: partyInB.data?.id });
  rec('rpc.cross-center retrieve denied (P0002)', isCode(crossGet.error, 'P0002'), `code=${code(crossGet.error)}`);
  const crossCorrect = await rpc(cAdmin, 'correct_service_customer_party', { p_party_id: partyInB.data?.id, p_expected_revision: 1, p_display_name: 'Hack', p_confirmed_match_ids: null, p_duplicate_reason: null });
  rec('rpc.cross-center correct denied (P0002)', isCode(crossCorrect.error, 'P0002'), `code=${code(crossCorrect.error)}`);

  // --- Direct table access denied (five private tables) ---
  // Bounded GET on a known synthetic party (no HEAD, no empty-result false-pass,
  // no arbitrary transport failure): require SQLSTATE 42501 + HTTP denial status.
  const readPath = `/rest/v1/service_customer_parties?id=eq.${partyAdmin.data.id}&select=id`;
  const anonRead = await boundedGet(readPath, { apikey: anonKey });
  rec('table.anon direct read denied', classifyDirectRead(anonRead), `status=${anonRead.status} code=${anonRead.body?.code ?? 'none'}`);
  const authRead = await boundedGet(readPath, { apikey: anonKey, Authorization: `Bearer ${sAdmin.token}` });
  rec('table.authenticated direct read denied', classifyDirectRead(authRead), `status=${authRead.status} code=${authRead.body?.code ?? 'none'}`);

  // Direct-write denials (SQLSTATE 42501) + persisted-state absence.
  const directWrite = await anon.from('service_customer_parties').insert({ service_center_id: centerA.id, customer_type: 'individual', display_name: 'Direct', created_by_employee_id: uAdmin.id });
  rec('table.anon direct write denied', directWrite.error?.code === '42501', directWrite.error?.code ?? 'no-error');
  const authWrite = await cAdmin.from('service_customer_parties').insert({ service_center_id: centerA.id, customer_type: 'individual', display_name: 'DirectAuth', created_by_employee_id: uAdmin.id });
  rec('table.authenticated direct write denied', authWrite.error?.code === '42501', authWrite.error?.code ?? 'no-error');
  const srWrite = await admin.from('service_customer_parties').insert({ service_center_id: centerA.id, customer_type: 'individual', display_name: 'DirectSR', created_by_employee_id: uAdmin.id });
  rec('table.service_role direct write denied', srWrite.error?.code === '42501', srWrite.error?.code ?? 'no-error');
  // Persisted-state absence: no denied write may have materialized a row.
  const deniedPersisted = psqlCount(`SELECT count(*) FROM public.service_customer_parties WHERE service_center_id='${centerA.id}' AND display_name IN ('Direct','DirectAuth','DirectSR')`);
  rec('table.denied write persists nothing', deniedPersisted === 0, `rows=${deniedPersisted}`);

  // Effective table + column privilege verification (inherited + PUBLIC).
  const effPriv = psql(`SELECT (
    NOT EXISTS (
      SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) r(role)
      CROSS JOIN unnest(ARRAY['service_centers','service_center_memberships','service_center_membership_events','service_customer_parties','service_customer_party_audit']) t(tbl)
      CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE']) p(priv)
      WHERE has_table_privilege(r.role, 'public.' || t.tbl, p.priv)
    )
    AND NOT EXISTS (
      SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) r(role)
      CROSS JOIN information_schema.columns c
      CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','REFERENCES']) p(priv)
      WHERE c.table_schema = 'public'
        AND c.table_name IN ('service_centers','service_center_memberships','service_center_membership_events','service_customer_parties','service_customer_party_audit')
        AND has_column_privilege(r.role, 'public.' || c.table_name, c.column_name, p.priv)
    )
  )`);
  rec('table.effective privilege denied (inherited+PUBLIC)', effPriv === 't', `got=${effPriv}`);

  // --- Account-free: no Auth user created (total persisted count, incl. any
  // unexpected account outside the synthetic email prefix) ---
  const authBefore = psqlCount('SELECT count(*) FROM auth.users');
  const partyAccount = await rpc(cAdmin, 'register_service_customer_party', regArgs(centerA.id, 'AccountFree', '01011110012', `p-acctfree-${stamp}`));
  if (partyAccount.data?.id) created.partyIds.push(partyAccount.data.id);
  const authAfter = psqlCount('SELECT count(*) FROM auth.users');
  rec('rpc.account-free persisted auth count unchanged', !partyAccount.error && authBefore === authAfter, `before=${authBefore} after=${authAfter}`);

  // --- Exact actor / revision / audit (scoped read-only psql) ---
  const partyAudit = psqlCount(`SELECT count(*) FROM public.service_customer_party_audit WHERE party_id='${partyAdmin.data.id}' AND actor_id='${uAdmin.id}' AND action='party_created'`);
  rec('rpc.party created_by = employee (no spoofing)', partyAdmin.data?.created_by_employee_id === uAdmin.id, partyAdmin.data?.created_by_employee_id);
  rec('rpc.party revision = 1', partyAdmin.data?.revision === 1, String(partyAdmin.data?.revision));
  rec('rpc.party audit actor = employee (party_created)', partyAudit >= 1, `rows=${partyAudit}`);

  // --- Idempotency + concurrency ---
  const keyIdem = `idem-${stamp}`;
  const idem1 = await rpc(cAdmin, 'register_service_customer_party', regArgs(centerA.id, 'Idem', '01011110013', keyIdem));
  if (idem1.data?.id) created.partyIds.push(idem1.data.id);
  const idem2 = await rpc(cAdmin, 'register_service_customer_party', regArgs(centerA.id, 'Idem', '01011110013', keyIdem));
  rec('rpc.identical retry returns original', !idem1.error && !idem2.error && idem1.data?.id === idem2.data?.id, `${idem1.data?.id} vs ${idem2.data?.id}`);
  const changed = await rpc(cAdmin, 'register_service_customer_party', regArgs(centerA.id, 'Idem Changed', '01011110013', keyIdem));
  rec('rpc.changed payload rejects same key (23505)', isCode(changed.error, '23505'), `code=${code(changed.error)}`);

  const dupKey = `dup-${stamp}`;
  const [d1, d2] = await Promise.all([
    rpc(cAdmin, 'register_service_customer_party', regArgs(centerA.id, 'Dup', '01011110014', dupKey)),
    rpc(cAdmin, 'register_service_customer_party', regArgs(centerA.id, 'Dup', '01011110014', dupKey)),
  ]);
  if (d1.data?.id) created.partyIds.push(d1.data.id);
  rec('rpc.concurrent duplicate collapse to one', !d1.error && !d2.error && d1.data?.id === d2.data?.id, `${d1.data?.id} vs ${d2.data?.id}`);
  const dupPersisted = psqlCount(`SELECT count(*) FROM public.service_customer_parties WHERE created_by_employee_id='${uAdmin.id}' AND creation_idempotency_key='${dupKey}'`);
  rec('rpc.concurrent persisted count = 1', dupPersisted === 1, `rows=${dupPersisted}`);

  // --- Exact duplicate match-set confirmation ---
  const dupD = await rpc(cAdmin, 'register_service_customer_party', regArgs(centerA.id, 'DupSet D', '01011110015', `dup-d-${stamp}`));
  if (dupD.data?.id) created.partyIds.push(dupD.data.id);
  const dupE1 = await rpc(cAdmin, 'register_service_customer_party', regArgs(centerA.id, 'DupSet E', '01011110015', `dup-e-${stamp}`));
  const dupEIds = hintIds(dupE1.error);
  const dupE2 = await rpc(cAdmin, 'register_service_customer_party', regArgs(centerA.id, 'DupSet E', '01011110015', `dup-e-${stamp}`, { p_confirmed_match_ids: dupEIds, p_duplicate_reason: 'shared phone' }));
  if (dupE2.data?.id) created.partyIds.push(dupE2.data.id);
  rec('rpc.duplicate confirm unchanged set succeeds', !dupE2.error && !!dupE2.data?.id, dupE2.error?.message ?? '');
  const dupF = await rpc(cAdmin, 'register_service_customer_party', regArgs(centerA.id, 'DupSet F', '01011110015', `dup-f-${stamp}`, { p_confirmed_match_ids: [dupEIds[0]], p_duplicate_reason: 'stale' }));
  rec('rpc.duplicate grown set stale confirm rejected (23505)', isCode(dupF.error, '23505'), `code=${code(dupF.error)}`);
  if (dupE2.data?.id) psql(`DELETE FROM public.service_customer_parties WHERE id = '${dupE2.data.id}'`);
  const dupG = await rpc(cAdmin, 'register_service_customer_party', regArgs(centerA.id, 'DupSet G', '01011110015', `dup-g-${stamp}`, { p_confirmed_match_ids: [dupD.data?.id, dupE2.data?.id].filter(Boolean), p_duplicate_reason: 'stale' }));
  rec('rpc.duplicate shrunk set stale confirm rejected (23505)', isCode(dupG.error, '23505'), `code=${code(dupG.error)}`);
  const dupH = await rpc(cAdmin, 'register_service_customer_party', regArgs(centerA.id, 'DupSet H', '01011110016', `dup-h-${stamp}`, { p_confirmed_match_ids: ['00000000-0000-0000-0000-000000000099'], p_duplicate_reason: 'stale' }));
  rec('rpc.duplicate empty set stale confirm rejected (23505)', isCode(dupH.error, '23505'), `code=${code(dupH.error)}`);
  const retryD = await rpc(cAdmin, 'register_service_customer_party', regArgs(centerA.id, 'DupSet D', '01011110015', `dup-d-${stamp}`));
  rec('rpc.committed retry returns original after match-set change', !retryD.error && retryD.data?.id === dupD.data?.id, retryD.error?.message ?? '');

  // --- Governed correction ---
  const corr = await rpc(cAdmin, 'correct_service_customer_party', { p_party_id: partyAdmin.data.id, p_expected_revision: 1, p_display_name: 'Admin Party Fixed', p_confirmed_match_ids: null, p_duplicate_reason: null });
  rec('rpc.correct governed (revision+1)', !corr.error && corr.data?.revision === 2 && corr.data?.display_name === 'Admin Party Fixed', `${corr.data?.revision} ${corr.data?.display_name}`);
  const partyRowBefore = psql(`SELECT to_jsonb(p) FROM public.service_customer_parties p WHERE id='${partyAdmin.data.id}'`);
  const auditTotalBefore = psqlCount(`SELECT count(*) FROM public.service_customer_party_audit WHERE party_id='${partyAdmin.data.id}'`);
  const staleRpc = await boundedPost(
    '/rest/v1/rpc/correct_service_customer_party',
    { p_party_id: partyAdmin.data.id, p_expected_revision: 1, p_display_name: 'Stale' },
    sAdmin.token,
  );
  rec(
    'rpc.correct stale revision rejected (PT409)',
    classifyStaleRevision(staleRpc, corr.data.revision),
    `status=${staleRpc.status} code=${staleRpc.body?.code} detail=${staleRpc.body?.details} hint=${staleRpc.body?.hint}`,
  );
  // The PT409 conflict is a definite rejection: the entire party row is unchanged
  // and no additional audit event is written.
  const partyRowAfter = psql(`SELECT to_jsonb(p) FROM public.service_customer_parties p WHERE id='${partyAdmin.data.id}'`);
  const auditTotalAfter = psqlCount(`SELECT count(*) FROM public.service_customer_party_audit WHERE party_id='${partyAdmin.data.id}'`);
  rec('rpc.correct stale conflict persists nothing', partyRowBefore === partyRowAfter && auditTotalAfter === auditTotalBefore, `row-changed=${partyRowBefore !== partyRowAfter} audit=${auditTotalBefore}->${auditTotalAfter}`);
  const clearCorr = await rpc(cAdmin, 'correct_service_customer_party', { p_party_id: partyAdmin.data.id, p_expected_revision: 2, p_phone: '', p_email: '', p_governorate: '', p_confirmed_match_ids: null, p_duplicate_reason: null });
  rec('rpc.correct clears optional fields', !clearCorr.error && clearCorr.data?.phone === null && clearCorr.data?.email === null && clearCorr.data?.governorate === null, `phone=${clearCorr.data?.phone} email=${clearCorr.data?.email}`);
  const corrAudit = psqlCount(`SELECT count(*) FROM public.service_customer_party_audit WHERE party_id='${partyAdmin.data.id}' AND actor_id='${uAdmin.id}' AND action='party_corrected'`);
  rec('rpc.correct audit actor = employee', corrAudit >= 1, `rows=${corrAudit}`);

  // --- Arabic-digit normalization + hard search cap ---
  const arSearch = await rpc(cAdmin, 'search_service_customer_parties', { p_center_id: centerA.id, p_query: '٠١٠١١١١٠٠١٥', p_phone: null, p_customer_type: null, p_limit: 20 });
  rec('rpc.search arabic digits normalized', !arSearch.error && (arSearch.data?.parties?.length ?? 0) >= 1, `n=${arSearch.data?.parties?.length ?? 0}`);
  psql(`INSERT INTO public.service_customer_parties (service_center_id, customer_type, display_name, created_by_employee_id) SELECT '${centerA.id}', 'individual', '${MARKER} ' || g, '${uAdmin.id}' FROM generate_series(1, 120) g`);
  const capSearch = await rpc(cAdmin, 'search_service_customer_parties', { p_center_id: centerA.id, p_query: MARKER, p_phone: null, p_customer_type: null, p_limit: 9999 });
  rec('rpc.search hard cap at 100', !capSearch.error && (capSearch.data?.parties?.length ?? 0) === 100, `n=${capSearch.data?.parties?.length ?? 0}`);
} catch (e) {
  fatalError = e;
} finally {
  // --- Exact cleanup in dependency order (never broad predicates) ---
  try {
    const partyIds = created.partyIds;
    const centerIds = created.centerIds;
    const allUserIds = [...created.userIds, ...created.anonUserIds];
    const inList = (ids) => (ids.length ? `('${ids.join("','")}')` : `('00000000-0000-0000-0000-000000000000')`);
    // gone(): the verification query MUST succeed AND return 0; a query error fails.
    const gone = (sql) => psqlCount(sql) === 0;

    psql(`DELETE FROM public.service_customer_party_audit WHERE party_id IN ${inList(partyIds)}`);
    rec('cleanup.synthetic party audits verified', gone(`SELECT count(*) FROM public.service_customer_party_audit WHERE party_id IN ${inList(partyIds)}`));
    psql(`DELETE FROM public.service_customer_parties WHERE id IN ${inList(partyIds)}`);
    psql(`DELETE FROM public.service_customer_parties WHERE service_center_id IN ${inList(centerIds)} AND display_name LIKE '${MARKER} %'`);
    rec('cleanup.synthetic parties verified', gone(`SELECT count(*) FROM public.service_customer_parties WHERE id IN ${inList(partyIds)}`) && gone(`SELECT count(*) FROM public.service_customer_parties WHERE service_center_id IN ${inList(centerIds)} AND display_name LIKE '${MARKER} %'`));
    psql(`DELETE FROM public.service_center_membership_events WHERE service_center_id IN ${inList(centerIds)}`);
    rec('cleanup.synthetic membership events verified', gone(`SELECT count(*) FROM public.service_center_membership_events WHERE service_center_id IN ${inList(centerIds)}`));
    psql(`DELETE FROM public.service_center_memberships WHERE service_center_id IN ${inList(centerIds)}`);
    rec('cleanup.synthetic memberships verified', gone(`SELECT count(*) FROM public.service_center_memberships WHERE service_center_id IN ${inList(centerIds)}`));
    psql(`DELETE FROM public.service_centers WHERE id IN ${inList(centerIds)}`);
    rec('cleanup.synthetic centers verified', gone(`SELECT count(*) FROM public.service_centers WHERE id IN ${inList(centerIds)}`));

    // Profiles + Auth users (service role); independent persisted-absence verify.
    let profilesClean = true;
    for (const uid of allUserIds) {
      const { error } = await admin.from('profiles').delete().eq('id', uid);
      if (error) profilesClean = false;
    }
    const profilesLeft = psqlCount(`SELECT count(*) FROM public.profiles WHERE id IN ${inList(allUserIds)}`);
    if (profilesLeft !== 0) profilesClean = false;
    rec('cleanup.synthetic profiles verified', profilesClean && profilesLeft === 0, `left=${profilesLeft}`);

    let usersClean = true;
    for (const uid of allUserIds) {
      const { error } = await admin.auth.admin.deleteUser(uid);
      if (error) usersClean = false;
    }
    // Independent absence by every captured ID (including anonymous identities).
    const usersLeft = psqlCount(`SELECT count(*) FROM auth.users WHERE id IN ${inList(allUserIds)}`);
    if (usersLeft !== 0) usersClean = false;
    rec('cleanup.auth users verified', usersClean && usersLeft === 0, `left=${usersLeft}`);

    // Unrelated records preserved (counts restored to baseline).
    if (!base) {
      rec('cleanup.unrelated records preserved', false, 'baseline missing');
    } else {
      const after = {
        parties: psqlCount('SELECT count(*) FROM public.service_customer_parties'),
        centers: psqlCount('SELECT count(*) FROM public.service_centers'),
        memberships: psqlCount('SELECT count(*) FROM public.service_center_memberships'),
        events: psqlCount('SELECT count(*) FROM public.service_center_membership_events'),
        audits: psqlCount('SELECT count(*) FROM public.service_customer_party_audit'),
      };
      rec('cleanup.unrelated records preserved', JSON.stringify(base) === JSON.stringify(after), `base=${JSON.stringify(base)} after=${JSON.stringify(after)}`);
    }
  } catch (cleanupErr) {
    rec('cleanup.unexpected-error', false, cleanupErr?.message ?? String(cleanupErr));
  }
}

if (fatalError) console.error('FATAL', fatalError?.message ?? String(fatalError));
const fails = results.filter((r) => r.status === 'fail');
const unverifieds = results.filter((r) => r.status === 'unverified');
const passes = results.filter((r) => r.status === 'pass');
console.log(`MANAGED_TESTS pass=${passes.length} fail=${fails.length} unverified=${unverifieds.length} total=${results.length}`);

try {
  writeFileSync('.artifacts/as002b2-staging-qualification/02_results.json', JSON.stringify(results, null, 2));
} catch (e) {
  console.error('results-json-write-failed', e?.message ?? String(e));
}

process.exit(fails.length ? 1 : 0);
