// AS-002B1 staging qualification — managed Supabase acceptance tests for the
// canonical create_service_ticket RPC. Synthetic identities only; anonymous /
// customer A / customer B / admin / support / technician / sales_rep clients are
// kept separate, and sign-in never uses the anonymous client. The service role is
// used ONLY for provisioning + cleanup, never as a substitute for caller identity.
// Cleanup runs in try/finally and verifies deletion. Never logs credentials.
//
// Assertion names must match assertion-inventory.txt exactly. Results are written
// to 02_results.json for packet reconciliation.
import { createClient } from '@supabase/supabase-js';
import { writeFileSync } from 'node:fs';

const url = process.env.SUPABASE_URL;
const serviceKey = process.env.SERVICE_ROLE_KEY;
const anonKey = process.env.ANON_KEY;
if (!url || !serviceKey || !anonKey) {
  console.error('missing SUPABASE_URL / SERVICE_ROLE_KEY / ANON_KEY');
  process.exit(2);
}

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
const MARKER = `as002b1-stg-${stamp}`;
const created = { userIds: [], machineIds: [], ticketIds: [], anonUserId: null };

const rpc = (client, args) => client.rpc('create_service_ticket', args);
const base = (overrides = {}) => ({
  p_title: 'Synthetic qualification ticket',
  p_description: 'synthetic',
  p_type: 'general',
  p_priority: 'medium',
  p_source: MARKER,
  p_idempotency_key: `key-${stamp}-${Math.random().toString(36).slice(2, 10)}`,
  ...overrides,
});
const code = (error) => error?.code ?? '';
const isCode = (error, c) => !!error && code(error) === c;
// Count query: returns null on ANY query error or absent count (never 0).
const countTickets = async (field, value) => {
  const r = await admin.from('service_tickets').select('id', { count: 'exact', head: true }).eq(field, value);
  if (r.error) return null;
  if (typeof r.count !== 'number') return null;
  return r.count;
};
const trackTicket = (data) => { if (data?.id) created.ticketIds.push(data.id); };

let fatalError = null;

try {
  const mkUser = async (suffix) => {
    const email = `as002b1-${stamp}-${suffix}@example.invalid`;
    const { data, error } = await admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
    if (data?.user?.id) created.userIds.push(data.user.id);
    return { id: data?.user?.id, email, error };
  };
  const userA = await mkUser('a');
  const userB = await mkUser('b');
  const userAdmin = await mkUser('admin');
  const userSupport = await mkUser('support');
  const userTech = await mkUser('tech');
  const userSales = await mkUser('sales');
  rec('auth.create 6 synthetic users', [userA, userB, userAdmin, userSupport, userTech, userSales].every((u) => u.id));

  const signIn = async (email) => {
    const c = makeAuthClient();
    const { data, error } = await c.auth.signInWithPassword({ email, password: PASSWORD });
    return { token: data?.session?.access_token, error };
  };
  const sa = await signIn(userA.email);
  const sb = await signIn(userB.email);
  const sAdmin = await signIn(userAdmin.email);
  const sSupport = await signIn(userSupport.email);
  const sTech = await signIn(userTech.email);
  const sSales = await signIn(userSales.email);
  rec('auth.signin 6 synthetic users', [sa, sb, sAdmin, sSupport, sTech, sSales].every((s) => s.token));

  const clientA = authed(sa.token);
  const clientB = authed(sb.token);
  const clientAdmin = authed(sAdmin.token);
  const clientSupport = authed(sSupport.token);
  const clientTech = authed(sTech.token);
  const clientSales = authed(sSales.token);

  const roleMap = [
    [userA.id, 'customer'], [userB.id, 'customer'], [userAdmin.id, 'admin'],
    [userSupport.id, 'support'], [userTech.id, 'technician'], [userSales.id, 'sales_rep'],
  ];
  const roleUpserts = [];
  for (const [uid, role] of roleMap) {
    const { error } = await admin.from('profiles').upsert({ id: uid, role });
    roleUpserts.push(!error);
  }
  rec('profiles.role provisioned (6)', roleUpserts.every(Boolean), roleUpserts.map((v) => (v ? '1' : '0')).join(''));
  const roleReadBack = [];
  for (const [uid, role] of roleMap) {
    const { data, error } = await admin.from('profiles').select('role').eq('id', uid).single();
    roleReadBack.push(!error && data?.role === role);
  }
  rec('profiles.role read-back (6 roles)', roleReadBack.every(Boolean), roleReadBack.map((v) => (v ? '1' : '0')).join(''));

  const mkMachine = async (ownerId, tag) => {
    const { data, error } = await admin.from('machines')
      .insert({ name: `Synthetic ${tag}`, model: 'SYNTH', serial_number: `SYN-${stamp}-${tag}`, serial_number_raw: `SYN-RAW-${stamp}-${tag}`, owner_id: ownerId })
      .select('id').single();
    if (data?.id) created.machineIds.push(data.id);
    return { id: data?.id, error };
  };
  const machineA = await mkMachine(userA.id, 'A');
  const machineB = await mkMachine(userB.id, 'B');
  rec('seed machines A + B', !!machineA.id && !!machineB.id, (machineA.error?.message ?? '') + (machineB.error?.message ?? ''));
  const moA = await admin.from('machines').select('owner_id').eq('id', machineA.id).single();
  const moB = await admin.from('machines').select('owner_id').eq('id', machineB.id).single();
  rec('machines.owner read-back', !moA.error && !moB.error && moA.data?.owner_id === userA.id && moB.data?.owner_id === userB.id);

  // T: anon denial (exact 42501).
  const anonRes = await rpc(anon, base());
  rec('rpc.anon denied (42501)', isCode(anonRes.error, '42501'), `code=${code(anonRes.error)}`);

  // T: anonymous-auth session denial (unverified if disabled).
  const anonSign = await makeAuthClient().auth.signInAnonymously();
  if (anonSign.data?.session?.access_token && anonSign.data?.user?.id) {
    created.anonUserId = anonSign.data.user.id;
    const anonAuthed = authed(anonSign.data.session.access_token);
    const anonAuthRes = await rpc(anonAuthed, base());
    rec('rpc.anon-auth session denied (42501)', isCode(anonAuthRes.error, '42501'), `code=${code(anonAuthRes.error)}`);
  } else {
    unverified('rpc.anon-auth session denied (42501)', 'anonymous sign-in unavailable: ' + (anonSign.error?.message ?? 'unknown'));
  }

  // T: expected 22023 cases.
  const noKey = await rpc(clientA, { p_title: 'X' });
  rec('rpc.missing key rejected (22023)', isCode(noKey.error, '22023'), `code=${code(noKey.error)}`);
  const blankTitle = await rpc(clientA, { p_title: '   ', p_idempotency_key: `bt-${stamp}` });
  rec('rpc.blank title rejected (22023)', isCode(blankTitle.error, '22023'), `code=${code(blankTitle.error)}`);
  const badPrio = await rpc(clientA, { p_title: 'X', p_priority: 'urgent_typo', p_idempotency_key: `bp-${stamp}` });
  rec('rpc.invalid priority rejected (22023)', isCode(badPrio.error, '22023'), `code=${code(badPrio.error)}`);

  // T: customer self-service (A) + B self-service (genuine ownership).
  const keySelf = `self-${stamp}`;
  const selfRes = await rpc(clientA, base({ p_title: 'Self A ticket', p_idempotency_key: keySelf }));
  const selfId = selfRes.data?.id; if (selfId) trackTicket(selfRes.data);
  rec('rpc.customer self-service create', !selfRes.error && !!selfId, selfRes.error?.message ?? '');
  rec('rpc.customer owner = A (no spoofing)', selfRes.data?.user_id === userA.id, selfRes.data?.user_id);
  rec('rpc.full-width ticket numbering', /^TKT-\d{4}-\d{6,}$/.test(selfRes.data?.ticket_number ?? ''), selfRes.data?.ticket_number ?? '');
  rec('rpc.server-side SLA set', !!selfRes.data?.sla_response_due && !!selfRes.data?.sla_resolution_due);

  const keySelfB = `self-b-${stamp}`;
  const selfBRes = await rpc(clientB, base({ p_title: 'Self B ticket', p_idempotency_key: keySelfB }));
  const selfBId = selfBRes.data?.id; if (selfBId) trackTicket(selfBRes.data);

  // T: exact creation actor/owner audit for self (A).
  const auditSelf = await admin.from('ticket_governance_audit').select('actor_id, action').eq('ticket_id', selfId);
  const selfAuditRows = auditSelf.data ?? [];
  rec('rpc.customer self audit actor = A (ticket_created)', !auditSelf.error && selfAuditRows.length === 1 && selfAuditRows[0]?.actor_id === userA.id && selfAuditRows[0]?.action === 'ticket_created', `${selfAuditRows.length}`);

  // T: admin + support on-behalf of A (exact owner + audit).
  const obAdmin = await rpc(clientAdmin, base({ p_title: 'OB admin', p_idempotency_key: `ob-a-${stamp}`, p_on_behalf_of_customer_id: userA.id }));
  if (obAdmin.data?.id) trackTicket(obAdmin.data);
  rec('rpc.admin on-behalf of A (owner = A)', !obAdmin.error && obAdmin.data?.user_id === userA.id, obAdmin.error?.message ?? obAdmin.data?.user_id);
  const obSupport = await rpc(clientSupport, base({ p_title: 'OB support', p_idempotency_key: `ob-s-${stamp}`, p_on_behalf_of_customer_id: userA.id }));
  if (obSupport.data?.id) trackTicket(obSupport.data);
  rec('rpc.support on-behalf of A (owner = A)', !obSupport.error && obSupport.data?.user_id === userA.id, obSupport.error?.message ?? obSupport.data?.user_id);

  const auditObAdmin = await admin.from('ticket_governance_audit').select('actor_id, action').eq('ticket_id', obAdmin.data?.id ?? '00000000-0000-0000-0000-000000000000');
  rec('rpc.admin on-behalf audit actor = admin', !auditObAdmin.error && (auditObAdmin.data ?? []).some((r) => r.actor_id === userAdmin.id && r.action === 'ticket_created'));
  const auditObSupport = await admin.from('ticket_governance_audit').select('actor_id, action').eq('ticket_id', obSupport.data?.id ?? '00000000-0000-0000-0000-000000000000');
  rec('rpc.support on-behalf audit actor = support', !auditObSupport.error && (auditObSupport.data ?? []).some((r) => r.actor_id === userSupport.id && r.action === 'ticket_created'));

  // T: on-behalf denial (customer/technician/sales_rep, exact 42501).
  const obCust = await rpc(clientA, base({ p_idempotency_key: `obc-${stamp}`, p_on_behalf_of_customer_id: userB.id }));
  rec('rpc.customer on-behalf denied (42501)', isCode(obCust.error, '42501'), `code=${code(obCust.error)}`);
  const obTech = await rpc(clientTech, base({ p_idempotency_key: `obt-${stamp}`, p_on_behalf_of_customer_id: userA.id }));
  rec('rpc.technician on-behalf denied (42501)', isCode(obTech.error, '42501'), `code=${code(obTech.error)}`);
  const obSales = await rpc(clientSales, base({ p_idempotency_key: `obs-${stamp}`, p_on_behalf_of_customer_id: userA.id }));
  rec('rpc.sales_rep on-behalf denied (42501)', isCode(obSales.error, '42501'), `code=${code(obSales.error)}`);

  // T: customer A/B isolation (genuine A + B tickets, four operations).
  const readAA = await clientA.from('service_tickets').select('id').eq('id', selfId);
  rec('rpc.customer A reads own ticket (positive)', !readAA.error && (readAA.data ?? []).some((r) => r.id === selfId), readAA.error?.code ?? '');
  const readBB = await clientB.from('service_tickets').select('id').eq('id', selfBId);
  rec('rpc.customer B reads own ticket (positive)', !readBB.error && (readBB.data ?? []).some((r) => r.id === selfBId), readBB.error?.code ?? '');
  const readAB = await clientA.from('service_tickets').select('id').eq('id', selfBId);
  rec('rpc.customer A cannot read B ticket (isolation)', !readAB.error && (readAB.data ?? []).length === 0, `err=${readAB.error?.code ?? 'none'} rows=${(readAB.data ?? []).length}`);
  const readBA = await clientB.from('service_tickets').select('id').eq('id', selfId);
  rec('rpc.customer B cannot read A ticket (isolation)', !readBA.error && (readBA.data ?? []).length === 0, `err=${readBA.error?.code ?? 'none'} rows=${(readBA.data ?? []).length}`);

  // T: machine linkage (self + cross-customer + on-behalf).
  const machRes = await rpc(clientA, base({ p_title: 'Machine ticket', p_idempotency_key: `mach-${stamp}`, p_machine_id: machineA.id }));
  if (machRes.data?.id) trackTicket(machRes.data);
  rec('rpc.customer links own machine', !machRes.error && machRes.data?.machine_id === machineA.id, machRes.error?.message ?? '');
  const before = await countTickets('source', MARKER);
  const badMach = await rpc(clientA, base({ p_title: 'Foreign machine', p_idempotency_key: `badmach-${stamp}`, p_machine_id: machineB.id }));
  rec('rpc.customer cross-customer machine denied (42501)', isCode(badMach.error, '42501'), `code=${code(badMach.error)}`);
  const after = await countTickets('source', MARKER);
  rec('rpc.cross-customer machine atomic rollback (no partial ticket)', before !== null && after !== null && after === before, `before=${before} after=${after}`);
  const obMach = await rpc(clientAdmin, base({ p_title: 'OB machine', p_idempotency_key: `obm-${stamp}`, p_machine_id: machineB.id, p_on_behalf_of_customer_id: userB.id }));
  if (obMach.data?.id) trackTicket(obMach.data);
  rec('rpc.admin on-behalf own-machine linkage', !obMach.error && obMach.data?.machine_id === machineB.id && obMach.data?.user_id === userB.id, obMach.error?.message ?? '');
  const obMachBad = await rpc(clientAdmin, base({ p_title: 'OB machine bad', p_idempotency_key: `obmb-${stamp}`, p_machine_id: machineA.id, p_on_behalf_of_customer_id: userB.id }));
  rec('rpc.staff on-behalf cross-customer machine denied (42501)', isCode(obMachBad.error, '42501'), `code=${code(obMachBad.error)}`);

  // T: support on-behalf machine linkage (B6).
  const supMach = await rpc(clientSupport, base({ p_title: 'Support OB machine', p_idempotency_key: `supm-${stamp}`, p_machine_id: machineB.id, p_on_behalf_of_customer_id: userB.id }));
  if (supMach.data?.id) trackTicket(supMach.data);
  const supMachAudit = await admin.from('ticket_governance_audit').select('actor_id').eq('ticket_id', supMach.data?.id ?? '00000000-0000-0000-0000-000000000000');
  rec('rpc.support on-behalf own-machine linkage', !supMach.error && supMach.data?.user_id === userB.id && supMach.data?.machine_id === machineB.id && !supMachAudit.error && (supMachAudit.data ?? []).some((r) => r.actor_id === userSupport.id), supMach.error?.message ?? '');

  const supMachBefore = await countTickets('source', MARKER);
  const supMachBad = await rpc(clientSupport, base({ p_title: 'Support OB bad machine', p_idempotency_key: `supmb-${stamp}`, p_machine_id: machineA.id, p_on_behalf_of_customer_id: userB.id }));
  const supMachAfter = await countTickets('source', MARKER);
  rec('rpc.support on-behalf cross-customer machine denied (42501)', isCode(supMachBad.error, '42501') && supMachBefore !== null && supMachAfter !== null && supMachAfter === supMachBefore, `code=${code(supMachBad.error)} before=${supMachBefore} after=${supMachAfter}`);

  // T: governance audit persisted (self ticket exactly one row).
  const auditSelfCount = await admin.from('ticket_governance_audit').select('id').eq('ticket_id', selfId);
  rec('rpc.governance audit persisted', !auditSelfCount.error && (auditSelfCount.data ?? []).length === 1, `rows=${(auditSelfCount.data ?? []).length}`);

  // T: server-side SLA (high/technical -> 4h/24h).
  const slaRes = await rpc(clientA, base({ p_title: 'SLA', p_type: 'technical', p_priority: 'high', p_idempotency_key: `sla-${stamp}` }));
  if (slaRes.data?.id) trackTicket(slaRes.data);
  const respDelta = slaRes.data?.sla_response_due ? new Date(slaRes.data.sla_response_due) - new Date(slaRes.data.created_at) : null;
  const resDelta = slaRes.data?.sla_resolution_due ? new Date(slaRes.data.sla_resolution_due) - new Date(slaRes.data.created_at) : null;
  rec('rpc.SLA high/technical response=4h', respDelta === 4 * 3600 * 1000, `delta_ms=${respDelta}`);
  rec('rpc.SLA high/technical resolution=24h', resDelta === 24 * 3600 * 1000, `delta_ms=${resDelta}`);

  // T: idempotency (identical retry, changed payload/context/owner).
  const retryRes = await rpc(clientA, base({ p_title: 'Self A ticket', p_idempotency_key: keySelf }));
  rec('rpc.identical retry returns original', !retryRes.error && retryRes.data?.id === selfId, retryRes.error?.message ?? '');
  const changedPayload = await rpc(clientA, base({ p_title: 'CHANGED title', p_idempotency_key: keySelf }));
  rec('rpc.changed payload rejects same key (23505)', isCode(changedPayload.error, '23505'), `code=${code(changedPayload.error)}`);
  const changedContext = await rpc(clientA, base({ p_title: 'Self A ticket', p_idempotency_key: keySelf, p_context: { changed: true } }));
  rec('rpc.changed context rejects same key (23505)', isCode(changedContext.error, '23505'), `code=${code(changedContext.error)}`);
  const changedOwner = await rpc(clientAdmin, base({ p_title: 'OB admin', p_idempotency_key: `ob-a-${stamp}`, p_on_behalf_of_customer_id: userB.id }));
  rec('rpc.changed owner-only rejects same key (23505)', isCode(changedOwner.error, '23505'), `code=${code(changedOwner.error)}`);

  // T: concurrency (duplicate same key + distinct actors).
  const dupKey = `dup-${stamp}`;
  const [d1, d2] = await Promise.all([
    rpc(clientA, base({ p_title: 'Dup', p_idempotency_key: dupKey })),
    rpc(clientA, base({ p_title: 'Dup', p_idempotency_key: dupKey })),
  ]);
  rec('rpc.concurrent duplicate both succeed + same id', !d1.error && !d2.error && d1.data?.id && d1.data.id === d2.data?.id, `d1=${d1.data?.id} d2=${d2.data?.id}`);
  if (d1.data?.id) trackTicket(d1.data);
  const dupCount = await countTickets('creation_idempotency_key', dupKey);
  rec('rpc.concurrent duplicate creates exactly one ticket', dupCount === 1, `count=${dupCount}`);

  const sharedKey = `shared-${stamp}`;
  const s1 = await rpc(clientA, base({ p_title: 'Shared A', p_idempotency_key: sharedKey }));
  const s2 = await rpc(clientB, base({ p_title: 'Shared B', p_idempotency_key: sharedKey }));
  if (s1.data?.id) trackTicket(s1.data); if (s2.data?.id) trackTicket(s2.data);
  rec('rpc.different actors same key independent (distinct tickets)', !s1.error && !s2.error && s1.data?.id && s2.data?.id && s1.data.id !== s2.data.id, `s1=${s1.data?.id} s2=${s2.data?.id}`);
  const sharedCount = await countTickets('creation_idempotency_key', sharedKey);
  rec('rpc.different actors same key count = 2', sharedCount === 2, `count=${sharedCount}`);

  const n1 = await rpc(clientA, base({ p_title: 'N1', p_idempotency_key: `n1-${stamp}` }));
  const n2 = await rpc(clientA, base({ p_title: 'N2', p_idempotency_key: `n2-${stamp}` }));
  if (n1.data?.id) trackTicket(n1.data); if (n2.data?.id) trackTicket(n2.data);
  rec('rpc.different keys unique numbers', !n1.error && !n2.error && !!n1.data?.ticket_number && !!n2.data?.ticket_number && n1.data.ticket_number !== n2.data.ticket_number, `${n1.data?.ticket_number} vs ${n2.data?.ticket_number}`);

  // T: rollback leaves no audit.
  const badAudit = await admin.from('ticket_governance_audit').select('id').eq('details->>idempotency_key', `badmach-${stamp}`);
  rec('rpc.cross-customer machine rollback leaves no audit', !badAudit.error && (badAudit.data ?? []).length === 0, `rows=${(badAudit.data ?? []).length}`);
} catch (e) {
  fatalError = e;
  rec('fatal.unexpected-exception', false, e?.message ?? String(e));
} finally {
  try {
    // Delete synthetic tickets (cascades governance audit via FK).
    const delTickets = await admin.from('service_tickets').delete().eq('source', MARKER);
    const remainingTickets = await countTickets('source', MARKER);
    rec('cleanup.synthetic tickets verified', !delTickets.error && remainingTickets === 0, `remaining=${remainingTickets} err=${delTickets.error?.message ?? ''}`);

    // Verify governance audit rows for synthetic tickets are gone (cascade).
    const auditLeft = await admin.from('ticket_governance_audit').select('id').in('ticket_id', created.ticketIds.length ? created.ticketIds : ['00000000-0000-0000-0000-000000000000']);
    rec('cleanup.audit rows verified', !auditLeft.error && (auditLeft.data ?? []).length === 0, `rows=${(auditLeft.data ?? []).length} err=${auditLeft.error?.message ?? ''}`);

    // Delete synthetic machines (cascades machine_identity_events via FK).
    let machinesClean = true;
    if (created.machineIds.length) {
      const delMachines = await admin.from('machines').delete().in('id', created.machineIds);
      if (delMachines.error) machinesClean = false;
      const { data: machinesLeft, error: machinesLeftErr } = await admin.from('machines').select('id').in('id', created.machineIds);
      if (machinesLeftErr) machinesClean = false;
      if ((machinesLeft ?? []).length > 0) machinesClean = false;
    }
    rec('cleanup.synthetic machines verified', machinesClean);

    // Verify machine_identity_events for synthetic machines are gone (cascade).
    const evLeft = await admin.from('machine_identity_events').select('id').in('machine_id', created.machineIds.length ? created.machineIds : ['00000000-0000-0000-0000-000000000000']);
    rec('cleanup.machine identity events verified', !evLeft.error && (evLeft.data ?? []).length === 0, `rows=${(evLeft.data ?? []).length} err=${evLeft.error?.message ?? ''}`);

    // Delete + verify profiles and Auth users.
    const allUserIds = [...created.userIds, ...(created.anonUserId ? [created.anonUserId] : [])];
    let profilesClean = true;
    for (const uid of allUserIds) {
      const { error } = await admin.from('profiles').delete().eq('id', uid);
      if (error) profilesClean = false;
    }
    const { data: profilesLeft, error: profilesLeftErr } = await admin.from('profiles').select('id').in('id', allUserIds);
    if (profilesLeftErr) profilesClean = false;
    if ((profilesLeft ?? []).length > 0) profilesClean = false;
    rec('cleanup.synthetic profiles verified', profilesClean);

    let usersClean = true;
    for (const uid of allUserIds) {
      const { error } = await admin.auth.admin.deleteUser(uid);
      if (error) usersClean = false;
      const { data: gone, error: getErr } = await admin.auth.admin.getUserById(uid);
      if (getErr || !gone?.user) { /* absent — expected */ } else usersClean = false;
    }
    rec('cleanup.auth users verified', usersClean);
  } catch (cleanupErr) {
    rec('cleanup.unexpected-error', false, cleanupErr?.message ?? String(cleanupErr));
  }
}

if (fatalError) console.error('FATAL', fatalError?.message ?? String(fatalError));
const fails = results.filter((r) => r.status === 'fail');
const unverifieds = results.filter((r) => r.status === 'unverified');
const passes = results.filter((r) => r.status === 'pass');
console.log(`MANAGED_TESTS pass=${passes.length} fail=${fails.length} unverified=${unverifieds.length} total=${results.length}`);

// Write results JSON for packet reconciliation.
try {
  writeFileSync('.artifacts/as002b1-staging-qualification/02_results.json', JSON.stringify(results, null, 2));
} catch (e) {
  console.error('results-json-write-failed', e?.message ?? String(e));
}

process.exit(fails.length ? 1 : 0);
