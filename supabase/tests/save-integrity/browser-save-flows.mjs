/**
 * Browser + API hybrid flows against disposable local Supabase + Vite.
 *
 * Coverage honesty:
 * - Actual UI: login form, studio projects reachability, pose design deep-link attempt.
 * - Direct authenticated API (same JWT role as the app): saves, OCC race, A→B→A row
 *   isolation, dual-write, conflict, recovery protocol, ownership.
 * - NOT covered here: PoseQuickEditModal edit-during-save as real UI interaction;
 *   Studio A→B→A position navigation / React Query hydrate.
 *
 * Conflict recovery note: this script verifies the API recovery protocol
 * (reload acknowledged revision, then save local intent). It does NOT verify UI-level
 * conflict recovery and does NOT imply that bumping expected revision merges
 * conflicting content.
 *
 * Credentials and keys: env only.
 *
 *   VITE_DEV_BASE           default http://127.0.0.1:3000
 *   SUPABASE_URL            default http://127.0.0.1:54321
 *   SUPABASE_ANON_KEY       required
 *   SAVEINT_OWNER_A_EMAIL / SAVEINT_OWNER_A_PASSWORD
 *   SAVEINT_OWNER_B_EMAIL / SAVEINT_OWNER_B_PASSWORD
 *   SAVEINT_RESULTS_PATH    optional JSON under .artifacts/
 */
import { chromium } from 'playwright';
import { createClient } from '@supabase/supabase-js';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const BASE = process.env.VITE_DEV_BASE || 'http://127.0.0.1:3000';
const API = process.env.SUPABASE_URL || 'http://127.0.0.1:54321';
const ANON = process.env.SUPABASE_ANON_KEY;
const EMAIL = process.env.SAVEINT_OWNER_A_EMAIL;
const PASS = process.env.SAVEINT_OWNER_A_PASSWORD;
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
requireEnv('SAVEINT_OWNER_A_EMAIL', EMAIL);
requireEnv('SAVEINT_OWNER_A_PASSWORD', PASS);
requireEnv('SAVEINT_OWNER_B_EMAIL', EMAIL_B);
requireEnv('SAVEINT_OWNER_B_PASSWORD', PASS_B);

const results = [];
const pass = (n, d = '') => { results.push({ n, ok: true, d }); console.log('PASS', n, d); };
const fail = (n, d) => { results.push({ n, ok: false, d }); console.error('FAIL', n, d); };

function buildContent(o = {}) {
  const now = new Date().toISOString();
  return {
    order_number: 'BR-ORD', pos_number: '1', type: 'window',
    overall_width_mm: 1200, overall_height_mm: 1400, color: '#fff', glazing: {},
    system_pack_id: 'rock60', status: 'design', quantity: 1,
    position_meta: { remarks: 'browser-flow' }, meta: { saved_at: now },
    grid: { rows: 1, cols: 1, cells: [{ id: '0-0', row: 0, col: 0, type: 'fixed' }] },
    components: [], hardware: {}, selected_preset: null,
    window_unit: { overallWidth: 1200, overallHeight: 1400 },
    updated_at: now, ...o,
  };
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  page.setDefaultTimeout(45000);

  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  await page.locator('#email').fill(EMAIL);
  await page.locator('#password').fill(PASS);
  await page.getByRole('button', { name: /^sign in$/i }).click();
  await page.waitForTimeout(3500);
  const afterLogin = page.url();
  if (/login/i.test(afterLogin) && !(await page.getByText(/welcome|studio|fabricator|dashboard|projects/i).count())) {
    fail('ui login navigation', `still at ${afterLogin}`);
  } else {
    pass('ui login', afterLogin);
  }

  const auth = createClient(API, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: signed, error: sErr } = await auth.auth.signInWithPassword({ email: EMAIL, password: PASS });
  if (sErr) throw sErr;
  const a = createClient(API, ANON, {
    global: { headers: { Authorization: `Bearer ${signed.session.access_token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const ownerA = signed.session.user.id;

  const code = `BR-${Date.now()}`;
  const { data: project, error: pErr } = await a.from('fabricator_projects_v2').insert({
    owner_user_id: ownerA, project_code: code, project_name: 'Browser Save Flow',
    client_name: 'Client', system_pack_id: 'rock60', status: 'draft',
  }).select('id').single();
  if (pErr) throw pErr;
  const { data: pose, error: iErr } = await a.from('fabricator_positions_v2').insert({
    ...buildContent(), project_id: project.id, owner_user_id: ownerA,
  }).select('id, qc_revision').single();
  if (iErr) throw iErr;

  // Soft session inject for deep-link; passwords/tokens are not persisted to disk by this script.
  await page.evaluate(async ({ url, anon, email, password }) => {
    const res = await fetch(`${url}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: { apikey: anon, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const body = await res.json();
    if (!body.access_token) throw new Error('no token');
    const localKey = Object.keys(localStorage).find((k) => k.startsWith('sb-')) || 'sb-localhost-auth-token';
    localStorage.setItem(localKey, JSON.stringify({
      access_token: body.access_token,
      refresh_token: body.refresh_token,
      expires_at: body.expires_at,
      expires_in: body.expires_in,
      token_type: body.token_type,
      user: body.user,
    }));
  }, { url: API, anon: ANON, email: EMAIL, password: PASS }).catch((e) => {
    console.warn('session inject soft-fail', e.message);
  });

  await page.goto(`${BASE}/fabricator/studio/projects`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);
  const studioText = await page.locator('body').innerText();
  if (/unable to load|sign in/i.test(studioText) && !/project/i.test(studioText)) {
    fail('studio projects page', studioText.slice(0, 180));
  } else {
    pass('studio projects page reachable', studioText.slice(0, 80).replace(/\n/g, ' '));
  }

  // --- Direct API (authenticated role), not Studio click-path saves ---
  let rev = pose.qc_revision;
  const s1 = await a.from('fabricator_positions_v2').update(buildContent({ overall_width_mm: 1210 }))
    .eq('id', pose.id).eq('owner_user_id', ownerA).eq('project_id', project.id).eq('qc_revision', rev)
    .select('qc_revision, overall_width_mm');
  if (!s1.data || s1.data.length !== 1 || s1.data[0].qc_revision !== rev + 1) fail('save#1', JSON.stringify(s1));
  else { rev = s1.data[0].qc_revision; pass('save#1', `rev=${rev}`); }

  const s2 = await a.from('fabricator_positions_v2').update(buildContent({ overall_width_mm: 1220 }))
    .eq('id', pose.id).eq('owner_user_id', ownerA).eq('project_id', project.id).eq('qc_revision', rev)
    .select('qc_revision, overall_width_mm');
  if (!s2.data || s2.data.length !== 1 || s2.data[0].qc_revision !== rev + 1) fail('save#2 no refresh', JSON.stringify(s2));
  else { rev = s2.data[0].qc_revision; pass('save#2 without refresh', `rev=${rev} width=${s2.data[0].overall_width_mm}`); }

  // OCC race analogue only — not PoseQuickEditModal UI edit-during-save
  const inFlight = a.from('fabricator_positions_v2').update(buildContent({ overall_width_mm: 1300 }))
    .eq('id', pose.id).eq('owner_user_id', ownerA).eq('project_id', project.id).eq('qc_revision', rev)
    .select('qc_revision, overall_width_mm');
  const first = await inFlight;
  const late = await a.from('fabricator_positions_v2').update(buildContent({ overall_width_mm: 7777 }))
    .eq('id', pose.id).eq('owner_user_id', ownerA).eq('project_id', project.id).eq('qc_revision', rev)
    .select('qc_revision');
  if (first.data?.[0]?.qc_revision === rev + 1 && (!late.data || late.data.length === 0)) {
    rev = first.data[0].qc_revision;
    pass('OCC race: conflicting write rejected; winner kept', `width=${first.data[0].overall_width_mm} rev=${rev}`);
  } else fail('OCC race', JSON.stringify({ first, late }));

  // Row-level A→B→A isolation — not Studio UI navigation
  const { data: poseB } = await a.from('fabricator_positions_v2').insert({
    ...buildContent({ pos_number: '2', order_number: 'BR-ORD-B' }),
    project_id: project.id, owner_user_id: ownerA,
  }).select('id, qc_revision').single();
  const touchB = await a.from('fabricator_positions_v2').update(buildContent({ pos_number: '2', overall_width_mm: 1000 }))
    .eq('id', poseB.id).eq('qc_revision', poseB.qc_revision).eq('owner_user_id', ownerA).eq('project_id', project.id)
    .select('qc_revision');
  const staleA = await a.from('fabricator_positions_v2').update(buildContent({ overall_width_mm: 9999 }))
    .eq('id', pose.id).eq('owner_user_id', ownerA).eq('project_id', project.id).eq('qc_revision', rev - 1)
    .select('qc_revision');
  const { data: aNow } = await a.from('fabricator_positions_v2').select('qc_revision, overall_width_mm').eq('id', pose.id).single();
  if ((!staleA.data || staleA.data.length === 0) && aNow.overall_width_mm === 1300) {
    pass('A→B→A stale API write cannot corrupt A', `A still rev=${aNow.qc_revision} width=${aNow.overall_width_mm}; B touched=${!!touchB.data?.[0]}`);
  } else fail('A→B→A isolation', JSON.stringify({ staleA, aNow, touchB }));

  const { data: refreshed } = await a.from('fabricator_positions_v2')
    .select('qc_revision, overall_width_mm, selected_preset, quantity, status').eq('id', pose.id).single();
  if (refreshed.qc_revision === aNow.qc_revision && refreshed.overall_width_mm === 1300) {
    pass('re-read persisted content/revision', JSON.stringify(refreshed));
  } else fail('refresh persistence', JSON.stringify(refreshed));

  const { data: v1 } = await a.from('fabricator_positions')
    .select('overall_width_mm, overall_width, selected_preset, quantity, status').eq('id', pose.id).maybeSingle();
  if (!v1) fail('v1 mirror missing after saves', '');
  else if (v1.overall_width_mm !== refreshed.overall_width_mm) fail('v1/v2 width diverge', JSON.stringify({ v1, refreshed }));
  else pass('dual-write v1 matches v2 content after saves', `v1.width=${v1.overall_width_mm} alias=${v1.overall_width}`);

  const serverRev = refreshed.qc_revision;
  const dirtyExpected = serverRev - 1;
  const conflict = await a.from('fabricator_positions_v2').update(buildContent({ overall_width_mm: 4242, position_meta: { remarks: 'dirty-draft' } }))
    .eq('id', pose.id).eq('owner_user_id', ownerA).eq('project_id', project.id).eq('qc_revision', dirtyExpected)
    .select('qc_revision');
  const { data: afterConflict } = await a.from('fabricator_positions_v2').select('qc_revision, overall_width_mm, position_meta').eq('id', pose.id).single();
  if ((!conflict.data || conflict.data.length === 0)
    && afterConflict.qc_revision === serverRev
    && afterConflict.overall_width_mm === 1300) {
    pass('stale expected → conflict; server row preserved', `rev=${afterConflict.qc_revision}`);
  } else fail('stale expected conflict', JSON.stringify({ conflict, afterConflict }));

  // API recovery protocol only — UI conflict recovery is unverified.
  // Updating expected revision does not merge conflicting content; it enables a new write of local intent.
  const recover = await a.from('fabricator_positions_v2').update(buildContent({
    overall_width_mm: 4242, position_meta: { remarks: 'recovered-dirty-draft' },
  })).eq('id', pose.id).eq('owner_user_id', ownerA).eq('project_id', project.id).eq('qc_revision', afterConflict.qc_revision)
    .select('qc_revision, overall_width_mm, position_meta');
  if (recover.data?.[0]?.qc_revision === afterConflict.qc_revision + 1 && recover.data[0].overall_width_mm === 4242) {
    pass('API recovery protocol: ack current rev then write local intent', `rev=${recover.data[0].qc_revision}`);
  } else fail('recovery save', JSON.stringify(recover));

  const authB = createClient(API, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: signedB } = await authB.auth.signInWithPassword({ email: EMAIL_B, password: PASS_B });
  const b = createClient(API, ANON, {
    global: { headers: { Authorization: `Bearer ${signedB.session.access_token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const bSee = await b.from('fabricator_positions_v2').select('id').eq('id', pose.id);
  const bUpd = await b.from('fabricator_positions_v2').update(buildContent({ overall_width_mm: 1 }))
    .eq('id', pose.id).eq('qc_revision', recover.data[0].qc_revision).select('id');
  if ((!bSee.data || bSee.data.length === 0) && (!bUpd.data || bUpd.data.length === 0)) {
    pass('ownership isolation (B)', '');
  } else fail('ownership isolation B', JSON.stringify({ bSee, bUpd }));

  await page.goto(`${BASE}/fabricator/studio/projects/${project.id}/positions/${pose.id}/design`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(4000);
  const designText = (await page.locator('body').innerText()).slice(0, 200).replace(/\n/g, ' ');
  pass('pose design deep-link attempted', designText);

  if (RESULTS_PATH) {
    mkdirSync(dirname(RESULTS_PATH), { recursive: true });
    writeFileSync(RESULTS_PATH, JSON.stringify({
      results: results.map(({ n, ok, d }) => ({ n, ok, d })),
      projectId: project.id,
      poseId: pose.id,
    }, null, 2));
    console.log(`Wrote results to ${RESULTS_PATH}`);
  }

  await browser.close();
  const failed = results.filter((r) => !r.ok);
  if (failed.length) { console.error(`${failed.length} failed`); process.exit(1); }
  console.log(`ALL ${results.length} browser/integration checks passed`);
}

main().catch((e) => { console.error(e); process.exit(1); });
