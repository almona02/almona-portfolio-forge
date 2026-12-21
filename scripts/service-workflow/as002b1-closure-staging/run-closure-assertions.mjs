// AS-002B1 closure staging — connected closure assertions (synthetic identities).
//
//  1. Direct service_tickets INSERT is denied with SQLSTATE 42501 for all four
//     transport roles (anonymous, authenticated customer, authenticated staff,
//     service_role) AND no ticket is persisted for any attempt.
//  2. Canonical RPC still creates tickets; governed lifecycle transitions succeed
//     with persisted status + audit read-back; customer feedback UPDATE succeeds on
//     a resolved ticket with exactly one affected row + persisted read-back.
//  3. Cleanup deletes every synthetic ticket by the unique run marker (including any
//     unexpected direct insert) and verifies absence of tickets, governance audit,
//     profiles and Auth users. Query errors fail cleanup.
//
// Assertion names must match assertion-inventory-closure.txt exactly. Results are
// written to .artifacts/as002b1-closure-staging/02_results.json.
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

const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
const anon = createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } });
const authed = (token) => createClient(url, anonKey, {
  auth: { autoRefreshToken: false, persistSession: false },
  global: { headers: { Authorization: `Bearer ${token}` } },
});
const makeAuthClient = () => createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } });

const stamp = Date.now();
const PASSWORD = 'SyntheticOnly-1234!';
const MARKER = `as002b1-closure-stg-${stamp}`;
const created = { userIds: [], ticketIds: [] };

// Count query that returns null on ANY query error or absent count (never 0).
const countMarker = async () => {
  const r = await admin.from('service_tickets').select('id', { count: 'exact', head: true }).eq('source', MARKER);
  if (r.error) return null;
  if (typeof r.count !== 'number') return null;
  return r.count;
};

let fatalError = null;
try {
  const mkUser = async (suffix) => {
    const email = `as002b1-closure-${stamp}-${suffix}@example.invalid`;
    const { data, error } = await admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
    if (data?.user?.id) created.userIds.push(data.user.id);
    return { id: data?.user?.id, email, error };
  };
  const cust = await mkUser('cust');
  const support = await mkUser('support');
  rec('closure.auth.create 2 synthetic users', !!cust.id && !!support.id);

  const signIn = async (email) => {
    const c = makeAuthClient();
    const { data } = await c.auth.signInWithPassword({ email, password: PASSWORD });
    return data?.session?.access_token;
  };
  const custToken = await signIn(cust.email);
  const supportToken = await signIn(support.email);
  rec('closure.auth.signin 2 synthetic users', !!custToken && !!supportToken);
  const clientCust = authed(custToken);
  const clientSupport = authed(supportToken);

  const roleMap = [[cust.id, 'customer'], [support.id, 'support']];
  let provOk = true;
  for (const [uid, role] of roleMap) {
    const { error } = await admin.from('profiles').upsert({ id: uid, role });
    if (error) provOk = false;
  }
  rec('closure.profiles.role provisioned (2)', provOk);

  // Confirm roles by read-back (customer / support).
  const custRole = await admin.from('profiles').select('role').eq('id', cust.id).single();
  const supportRole = await admin.from('profiles').select('role').eq('id', support.id).single();
  rec('closure.profiles.role read-back (2)', !custRole.error && !supportRole.error && custRole.data?.role === 'customer' && supportRole.data?.role === 'support',
    `${custRole.data?.role ?? '?'}/${supportRole.data?.role ?? '?'}`);

  // Direct INSERT denied (SQLSTATE 42501) + no persistence, for all four roles.
  const assertDenied = async (name, client, userId) => {
    const before = await countMarker();
    const payload = { title: `Synthetic direct insert ${MARKER}`, source: MARKER };
    if (userId) payload.user_id = userId;
    const r = await client.from('service_tickets').insert(payload).select('id');
    const after = await countMarker();
    const noPersist = before !== null && after !== null && before === after && !(r.data?.length);
    rec(name, r.error?.code === '42501' && noPersist, `code=${r.error?.code ?? 'none'} before=${before} after=${after}`);
  };
  await assertDenied('insert.anon denied (42501)', anon, null);
  await assertDenied('insert.customer denied (42501)', clientCust, cust.id);
  await assertDenied('insert.staff denied (42501)', clientSupport, support.id);
  await assertDenied('insert.service_role denied (42501)', admin, cust.id);

  // Canonical RPC still creates a ticket (customer self-service).
  const key = `closure-${stamp}`;
  const rpcRes = await clientCust.rpc('create_service_ticket', {
    p_title: 'Closure synthetic ticket', p_description: 'synthetic', p_type: 'general',
    p_priority: 'medium', p_source: MARKER, p_idempotency_key: key,
  });
  const ticketId = rpcRes.data?.id; if (ticketId) created.ticketIds.push(ticketId);
  rec('rpc.customer create still works', !rpcRes.error && !!ticketId, rpcRes.error?.message ?? '');

  // Governed lifecycle (support): open -> assigned -> in_progress -> resolved, each
  // with persisted status read-back.
  const transition = async (to) => clientSupport.rpc('govern_ticket_transition', {
    p_ticket_id: ticketId, p_to_status: to, p_rationale: 'closure-stg',
    p_resolution_summary: null, p_actor_id: null,
  });
  const readStatus = async () => (await admin.from('service_tickets').select('status').eq('id', ticketId).single());
  const expectTransition = async (name, to) => {
    const t = await transition(to);
    const rb = await readStatus();
    rec(name, !t.error && t.data?.status === to && !rb.error && rb.data?.status === to,
      `rc=${t.error?.code ?? 'none'} rpc_status=${t.data?.status ?? '?'} db_status=${rb.data?.status ?? '?'}`);
  };
  await expectTransition('lifecycle.support open->assigned', 'assigned');
  await expectTransition('lifecycle.support assigned->in_progress', 'in_progress');
  await expectTransition('lifecycle.support in_progress->resolved', 'resolved');

  // Persisted governance audit read-back for the transitions.
  const aud = await admin.from('ticket_governance_audit').select('action, to_status').eq('ticket_id', ticketId);
  const audOk = !aud.error && (aud.data ?? []).some((r) => r.action === 'status_transition' && r.to_status === 'resolved');
  rec('lifecycle.audit status_transition persisted', audOk, `rows=${(aud.data ?? []).length}`);

  // Customer feedback on the resolved ticket: exactly one affected row + read-back.
  const fb = await clientCust.from('service_tickets').update({ customer_feedback: 'closure-stg-ok' }).eq('id', ticketId).select('id');
  const fbRead = await admin.from('service_tickets').select('customer_feedback').eq('id', ticketId).single();
  rec('feedback.owner resolved update 1 row', !fb.error && (fb.data ?? []).length === 1 && !fbRead.error && fbRead.data?.customer_feedback === 'closure-stg-ok',
    `code=${fb.error?.code ?? 'none'} rows=${(fb.data ?? []).length} persisted=${fbRead.data?.customer_feedback ?? '?'}`);
} catch (e) {
  fatalError = e;
  rec('closure.fatal.unexpected-exception', false, e?.message ?? String(e));
} finally {
  try {
    // Capture ALL synthetic ticket IDs by the unique run marker BEFORE deletion,
    // so audit-row absence is verified for every ticket (including any unexpected
    // direct insert that somehow persisted).
    const beforeT = await admin.from('service_tickets').select('id').eq('source', MARKER);
    if (beforeT.error) throw new Error('pre-delete ticket capture failed: ' + beforeT.error.message);
    const allTicketIds = (beforeT.data ?? []).map((t) => t.id);

    const delT = await admin.from('service_tickets').delete().eq('source', MARKER);
    if (delT.error) throw new Error('ticket delete failed: ' + delT.error.message);
    const left = await admin.from('service_tickets').select('id').eq('source', MARKER);
    if (left.error) throw new Error('ticket verify failed: ' + left.error.message);
    rec('cleanup.synthetic tickets verified', (left.data ?? []).length === 0, `left=${(left.data ?? []).length}`);

    // Governance audit rows for ALL captured ticket IDs are gone (FK cascade).
    const auditLeft = await admin.from('ticket_governance_audit').select('id').in('ticket_id', allTicketIds.length ? allTicketIds : ['00000000-0000-0000-0000-000000000000']);
    if (auditLeft.error) throw new Error('audit verify failed: ' + auditLeft.error.message);
    rec('cleanup.governance audit verified', (auditLeft.data ?? []).length === 0, `rows=${(auditLeft.data ?? []).length}`);

    // admin_audit_log: governed transitions write actor-keyed audit rows whose
    // actor_id FK (admin_audit_log_actor_id_fkey) would block Auth-user deletion.
    // Identify synthetic rows with a single INTERSECTION predicate (actor_id AND
    // entity_id AND entity_type='ticket'), delete only those IDs, verify absence.
    // If either captured ID set is empty, issue NO delete (never a broad delete).
    const actorIds = created.userIds;
    let adminAuditOk = true;
    let removedCount = 0;
    if (actorIds.length > 0 && allTicketIds.length > 0) {
      const aRes = await admin.from('admin_audit_log')
        .select('id')
        .in('actor_id', actorIds)
        .in('entity_id', allTicketIds)
        .eq('entity_type', 'ticket');
      if (aRes.error) throw new Error('admin_audit_log capture failed: ' + aRes.error.message);
      const adminAuditIds = (aRes.data ?? []).map((r) => r.id);
      console.log('SYNTHETIC ADMIN AUDIT ROWS', JSON.stringify({ actorIds, ticketIds: allTicketIds, auditIds: adminAuditIds }));
      if (adminAuditIds.length) {
        const delAudit = await admin.from('admin_audit_log').delete().in('id', adminAuditIds);
        if (delAudit.error) adminAuditOk = false;
      }
      const adminAuditLeft = await admin.from('admin_audit_log').select('id').in('id', adminAuditIds.length ? adminAuditIds : ['00000000-0000-0000-0000-000000000000']);
      if (adminAuditLeft.error) adminAuditOk = false;
      if ((adminAuditLeft.data ?? []).length > 0) adminAuditOk = false;
      removedCount = adminAuditIds.length;
    } else {
      console.log('SYNTHETIC ADMIN AUDIT ROWS', JSON.stringify({ actorIds, ticketIds: allTicketIds, auditIds: [], skipped: true }));
    }
    rec('cleanup.admin audit verified', adminAuditOk, `rows=${removedCount}`);

    // Profiles absence: continue across all identities and report every failure.
    let profOk = true;
    const profFailures = [];
    for (const uid of actorIds) {
      const { error } = await admin.from('profiles').delete().eq('id', uid);
      if (error) { profOk = false; profFailures.push(uid); }
    }
    const profLeft = await admin.from('profiles').select('id').in('id', actorIds.length ? actorIds : ['00000000-0000-0000-0000-000000000000']);
    if (profLeft.error) { profOk = false; profFailures.push('readback'); }
    if ((profLeft.data ?? []).length > 0) { profOk = false; profFailures.push('left=' + (profLeft.data ?? []).length); }
    rec('cleanup.synthetic profiles verified', profOk, profFailures.length ? profFailures.join(',') : '');

    // Auth users absence: continue across all identities; absence must be an
    // expected not-found result, never an arbitrary lookup error or a still-present
    // user (including the FK-blocked 23503 from admin_audit_log).
    let userOk = true;
    const userFailures = [];
    for (const uid of actorIds) {
      const { error } = await admin.auth.admin.deleteUser(uid);
      if (error) { userOk = false; userFailures.push(`${uid}:delete:${error.code ?? error.message}`); continue; }
      const { data: got, error: getErr } = await admin.auth.admin.getUserById(uid);
      const absent = !getErr && (got?.user == null);                 // expected not-found
      const notFound = !!getErr && /not found|does not exist|not found in/i.test(getErr?.message ?? '');
      if (!absent && !notFound) { userOk = false; userFailures.push(`${uid}:verify`); }
    }
    rec('cleanup.auth users verified', userOk, userFailures.length ? userFailures.join(';') : '');
  } catch (cleanupErr) {
    rec('cleanup.unexpected-error', false, cleanupErr?.message ?? String(cleanupErr));
  }
}

if (fatalError) console.error('FATAL', fatalError?.message ?? String(fatalError));
const fails = results.filter((r) => r.status === 'fail');
const passes = results.filter((r) => r.status === 'pass');
const unverifieds = results.filter((r) => r.status === 'unverified');
console.log(`CLOSURE_TESTS pass=${passes.length} fail=${fails.length} unverified=${unverifieds.length} total=${results.length}`);

try {
  writeFileSync('.artifacts/as002b1-closure-staging/02_results.json', JSON.stringify(results, null, 2));
} catch (e) {
  console.error('results-json-write-failed', e?.message ?? String(e));
}

process.exit(fails.length ? 1 : 0);
