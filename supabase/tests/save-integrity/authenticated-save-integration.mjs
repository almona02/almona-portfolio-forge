/**
 * Full-stack authenticated save-integrity integration (disposable local Supabase).
 * Exercises RLS-authenticated writes, ownership isolation, revision conflicts,
 * dual-write side effects, and row-vs-write-payload comparison.
 *
 * Credentials and keys: env only. Never commit overlays, JWTs, or result logs.
 *
 *   SUPABASE_URL          default http://127.0.0.1:54321
 *   SUPABASE_ANON_KEY     required (from `supabase status`)
 *   SAVEINT_OWNER_A_EMAIL / SAVEINT_OWNER_A_PASSWORD
 *   SAVEINT_OWNER_B_EMAIL / SAVEINT_OWNER_B_PASSWORD
 *
 * Optional: SAVEINT_RESULTS_PATH (default stdout-only; write JSON if set under .artifacts/)
 */
import { createClient } from '@supabase/supabase-js';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const API = process.env.SUPABASE_URL || 'http://127.0.0.1:54321';
const ANON = process.env.SUPABASE_ANON_KEY;
const EMAIL_A = process.env.SAVEINT_OWNER_A_EMAIL;
const PASS_A = process.env.SAVEINT_OWNER_A_PASSWORD;
const EMAIL_B = process.env.SAVEINT_OWNER_B_EMAIL;
const PASS_B = process.env.SAVEINT_OWNER_B_PASSWORD;
const RESULTS_PATH = process.env.SAVEINT_RESULTS_PATH || '';

function requireEnv(name, value) {
  if (!value) {
    console.error(`Missing required env ${name}. See docs/operations/FABRICATOR_SAVE_INTEGRITY_VERIFICATION.md`);
    process.exit(2);
  }
  return value;
}

requireEnv('SUPABASE_ANON_KEY', ANON);
requireEnv('SAVEINT_OWNER_A_EMAIL', EMAIL_A);
requireEnv('SAVEINT_OWNER_A_PASSWORD', PASS_A);
requireEnv('SAVEINT_OWNER_B_EMAIL', EMAIL_B);
requireEnv('SAVEINT_OWNER_B_PASSWORD', PASS_B);

const results = [];
const pass = (name, detail = '') => { results.push({ name, ok: true, detail }); console.log(`PASS: ${name}${detail ? ' — ' + detail : ''}`); };
const fail = (name, detail) => { results.push({ name, ok: false, detail }); console.error(`FAIL: ${name} — ${detail}`); };

function clientFor(session) {
  return createClient(API, ANON, {
    global: { headers: { Authorization: `Bearer ${session.access_token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function signIn(email, password) {
  const c = createClient(API, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await c.auth.signInWithPassword({ email, password });
  if (error || !data.session) throw new Error(`signIn ${email}: ${error?.message || 'no session'}`);
  return data.session;
}

/** Build content-only payload (mirrors app: no project_id/owner_user_id/qc_revision). */
function buildContent(overrides = {}) {
  const now = new Date().toISOString();
  return {
    order_number: 'SAVEINT-ORD',
    pos_number: '1',
    type: 'window',
    overall_width_mm: 1200,
    overall_height_mm: 1400,
    color: '#ffffff',
    glazing: {},
    system_pack_id: 'rock60',
    status: 'design',
    quantity: 1,
    position_meta: { remarks: 'save-integrity-fixture' },
    meta: { saved_at: now },
    grid: { rows: 1, cols: 1, cells: [{ id: '0-0', row: 0, col: 0, type: 'fixed' }] },
    components: [],
    hardware: {},
    selected_preset: null,
    window_unit: { overallWidth: 1200, overallHeight: 1400 },
    updated_at: now,
    ...overrides,
  };
}

async function main() {
  const sessionA = await signIn(EMAIL_A, PASS_A);
  const sessionB = await signIn(EMAIL_B, PASS_B);
  const a = clientFor(sessionA);
  const b = clientFor(sessionB);
  const ownerA = sessionA.user.id;
  const ownerB = sessionB.user.id;

  const projectCode = `SAVEINT-${Date.now()}`;
  const { data: project, error: pErr } = await a.from('fabricator_projects_v2').insert({
    owner_user_id: ownerA,
    project_code: projectCode,
    project_name: 'Save Integrity Full',
    client_name: 'Fixture Client',
    system_pack_id: 'rock60',
    status: 'draft',
  }).select('id').single();
  if (pErr) throw new Error(`create project: ${pErr.message}`);

  const content1 = buildContent();
  const { data: pos, error: iErr } = await a.from('fabricator_positions_v2').insert({
    ...content1,
    project_id: project.id,
    owner_user_id: ownerA,
  }).select('id, qc_revision, overall_width_mm, selected_preset, project_id, owner_user_id, updated_at').single();
  if (iErr) throw new Error(`create position: ${iErr.message}`);
  if (pos.qc_revision !== 1) fail('create revision default', `got ${pos.qc_revision}`);
  else pass('create under authenticated role', `pose=${pos.id} rev=${pos.qc_revision}`);

  const { data: v1, error: v1Err } = await a.from('fabricator_positions').select('id, overall_width_mm, owner_user_id').eq('id', pos.id).maybeSingle();
  if (v1Err) fail('dual-write v1 read', v1Err.message);
  else if (!v1) fail('dual-write v1 mirror after insert', 'no v1 row');
  else pass('dual-write mirrored insert to v1', `width=${v1.overall_width_mm}`);

  const write1 = buildContent({ overall_width_mm: 1250, selected_preset: 'sliding-2s', window_unit: { overallWidth: 1250, overallHeight: 1400, presetId: 'sliding-2s' } });
  const { data: upd1, error: u1Err } = await a.from('fabricator_positions_v2')
    .update(write1)
    .eq('id', pos.id)
    .eq('owner_user_id', ownerA)
    .eq('project_id', project.id)
    .eq('qc_revision', 1)
    .select('id, qc_revision, overall_width_mm, selected_preset, status, quantity, position_meta, grid, components, updated_at');
  if (u1Err) fail('save#1 update', u1Err.message);
  else if (!upd1 || upd1.length !== 1 || upd1[0].qc_revision !== 2) fail('save#1 exactly-one + bump', JSON.stringify(upd1));
  else pass('save then revision bump (1→2)', `width=${upd1[0].overall_width_mm} preset=${upd1[0].selected_preset}`);

  const row1 = upd1[0];
  const cacheLike = { ...write1, qc_revision: row1.qc_revision };
  const mismatches = [];
  for (const key of ['overall_width_mm', 'selected_preset', 'status', 'quantity']) {
    if (JSON.stringify(row1[key]) !== JSON.stringify(cacheLike[key])) mismatches.push(`${key}: row=${JSON.stringify(row1[key])} cache=${JSON.stringify(cacheLike[key])}`);
  }
  if (mismatches.length) fail('row vs write-payload content fields', mismatches.join('; '));
  else pass('row matches write payload on content fields (revision from DB)', `qc_revision=${row1.qc_revision}`);

  const { data: v1u } = await a.from('fabricator_positions').select('overall_width_mm').eq('id', pos.id).maybeSingle();
  if (!v1u || v1u.overall_width_mm !== 1250) fail('dual-write mirror after update', JSON.stringify(v1u));
  else pass('dual-write mirrored update to v1', `width=${v1u.overall_width_mm}`);

  const write2 = buildContent({ overall_width_mm: 1300, selected_preset: 'sliding-2s', quantity: 2 });
  const { data: upd2, error: u2Err } = await a.from('fabricator_positions_v2')
    .update(write2)
    .eq('id', pos.id).eq('owner_user_id', ownerA).eq('project_id', project.id).eq('qc_revision', 2)
    .select('qc_revision, overall_width_mm, quantity');
  if (u2Err || !upd2 || upd2.length !== 1 || upd2[0].qc_revision !== 3) fail('save#2 without refresh', JSON.stringify({ u2Err, upd2 }));
  else pass('second save without refresh using ack revision', `rev=${upd2[0].qc_revision} qty=${upd2[0].quantity}`);

  const stale = await a.from('fabricator_positions_v2')
    .update(buildContent({ overall_width_mm: 9999 }))
    .eq('id', pos.id).eq('owner_user_id', ownerA).eq('project_id', project.id).eq('qc_revision', 2)
    .select('qc_revision');
  if (stale.error) fail('stale conflict query', stale.error.message);
  else if (stale.data && stale.data.length !== 0) fail('stale expected-revision must match 0 rows', JSON.stringify(stale.data));
  else {
    const { data: still } = await a.from('fabricator_positions_v2').select('qc_revision, overall_width_mm').eq('id', pos.id).single();
    if (still.qc_revision !== 3 || still.overall_width_mm !== 1300) fail('conflict preserved row', JSON.stringify(still));
    else pass('dirty/older expected revision → clear conflict, edits preserved on server', `still rev=${still.qc_revision} width=${still.overall_width_mm}`);
  }

  const cross = await b.from('fabricator_positions_v2')
    .update(buildContent({ overall_width_mm: 1111 }))
    .eq('id', pos.id).eq('qc_revision', 3)
    .select('id');
  if (cross.error && /policy|permission|RLS/i.test(cross.error.message)) {
    pass('owner B update denied by RLS', cross.error.message);
  } else if (!cross.error && (!cross.data || cross.data.length === 0)) {
    pass('owner B update matches 0 rows (isolation)', 'empty result under RLS');
  } else {
    fail('owner B must not mutate owner A pose', JSON.stringify(cross));
  }

  const { data: afterB } = await a.from('fabricator_positions_v2').select('overall_width_mm, qc_revision').eq('id', pos.id).single();
  if (afterB.overall_width_mm !== 1300 || afterB.qc_revision !== 3) fail('row unchanged after B attempt', JSON.stringify(afterB));
  else pass('ownership isolation: A row unchanged after B attempt');

  const { data: bSee, error: bSeeErr } = await b.from('fabricator_positions_v2').select('id').eq('id', pos.id);
  if (bSeeErr) fail('owner B select', bSeeErr.message);
  else if (bSee && bSee.length > 0) fail('owner B must not see A pose', JSON.stringify(bSee));
  else pass('owner B cannot select owner A pose');

  if (RESULTS_PATH) {
    mkdirSync(dirname(RESULTS_PATH), { recursive: true });
    writeFileSync(RESULTS_PATH, JSON.stringify({
      ownerA, ownerB, projectId: project.id, poseId: pos.id,
      results: results.map(({ name, ok, detail }) => ({ name, ok, detail })),
    }, null, 2));
    console.log(`Wrote results to ${RESULTS_PATH}`);
  }

  const failed = results.filter((r) => !r.ok);
  if (failed.length) {
    console.error(`\n${failed.length} FAILED`);
    process.exit(1);
  }
  console.log(`\nALL ${results.length} CHECKS PASSED`);
}

main().catch((e) => { console.error(e); process.exit(1); });
