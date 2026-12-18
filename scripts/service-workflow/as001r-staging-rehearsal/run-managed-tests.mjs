// AS-001R staging rehearsal — managed Auth/PostgREST/Storage + internal_notes tests.
// Synthetic identities and records only. Anonymous / customer A / customer B / staff
// clients are kept completely separate. Never logs credentials or tokens.
import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL;
const serviceKey = process.env.SERVICE_ROLE_KEY;
const anonKey = process.env.ANON_KEY;
if (!url || !serviceKey || !anonKey) {
  console.error('missing SUPABASE_URL / SERVICE_ROLE_KEY / ANON_KEY');
  process.exit(2);
}

const results = [];
const rec = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + detail : ''}`);
};

const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
const anon = createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } });
const authed = (token) => createClient(url, anonKey, {
  auth: { autoRefreshToken: false, persistSession: false },
  global: { headers: { Authorization: `Bearer ${token}` } },
});

const stamp = Date.now();
const PASSWORD = 'SyntheticOnly-1234!';

const mkUser = async (suffix) => {
  const email = `as001r-${stamp}-${suffix}@example.invalid`;
  const { data, error } = await admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
  return { id: data?.user?.id, email, error };
};
const signIn = async (email) => {
  const { data, error } = await anon.auth.signInWithPassword({ email, password: PASSWORD });
  return { token: data?.session?.access_token, error };
};

// 1. Synthetic identities (kept separate).
const userA = await mkUser('a');
const userB = await mkUser('b');
const userS = await mkUser('staff');
rec('auth.create user A', !!userA.id, userA.error?.message ?? '');
rec('auth.create user B', !!userB.id, userB.error?.message ?? '');
rec('auth.create staff', !!userS.id, userS.error?.message ?? '');

const sa = await signIn(userA.email);
const sb = await signIn(userB.email);
const ss = await signIn(userS.email);
rec('auth.signin A', !!sa.token, sa.error?.message ?? '');
rec('auth.signin B', !!sb.token, sb.error?.message ?? '');
rec('auth.signin staff', !!ss.token, ss.error?.message ?? '');

const clientA = authed(sa.token);
const clientB = authed(sb.token);
const staff = authed(ss.token);

// 2. Profiles (roles) for RLS.
await admin.from('profiles').upsert({ id: userA.id, role: 'customer' });
await admin.from('profiles').upsert({ id: userB.id, role: 'customer' });
await admin.from('profiles').upsert({ id: userS.id, role: 'support' });

// 3. Seed quotes for A and B (service role).
const qnA = `QT-A-${stamp}`;
const qnB = `QT-B-${stamp}`;
const { error: qAErr } = await admin.from('quotes').insert({ quote_number: qnA, user_id: userA.id, status: 'sent' });
const { error: qBErr } = await admin.from('quotes').insert({ quote_number: qnB, user_id: userB.id, status: 'sent' });
rec('seed quote A', !qAErr, qAErr?.message ?? '');
rec('seed quote B', !qBErr, qBErr?.message ?? '');

// 4. PostgREST RLS: anonymous + cross-customer + positive access.
const anonQ = await anon.from('quotes').select('quote_number').limit(1);
rec('postgrest.anon quotes denied', !!anonQ.error, anonQ.error?.code ?? '');

const listA = await clientA.from('quotes').select('quote_number');
const listB = await clientB.from('quotes').select('quote_number');
const aNums = (listA.data ?? []).map((r) => r.quote_number);
const bNums = (listB.data ?? []).map((r) => r.quote_number);
rec('postgrest.A sees own quote (positive)', !listA.error && aNums.includes(qnA), listA.error?.code ?? '');
rec('postgrest.B sees own quote (positive)', !listB.error && bNums.includes(qnB), listB.error?.code ?? '');
rec('postgrest.A cannot see B quote', !listA.error && !aNums.includes(qnB), listA.error?.code ?? '');
rec('postgrest.B cannot see A quote', !listB.error && !bNums.includes(qnA), listB.error?.code ?? '');

// 5. Direct portal_quote_lookup authorization (RPC, owner-scoped).
const rpcAnon = await anon.rpc('portal_quote_lookup', { _query: qnA });
const rpcA = await clientA.rpc('portal_quote_lookup', { _query: qnA });
const rpcB = await clientB.rpc('portal_quote_lookup', { _query: qnA });
rec('rpc.anon portal_quote_lookup denied', !!rpcAnon.error || (rpcAnon.data ?? []).length === 0, rpcAnon.error?.code ?? '');
rec('rpc.A sees own quote (positive)', !rpcA.error && (rpcA.data ?? []).some((r) => r.quote_number === qnA), rpcA.error?.code ?? '');
rec('rpc.B does not see A quote', !rpcB.error && !(rpcB.data ?? []).some((r) => r.quote_number === qnA), rpcB.error?.code ?? '');

// 6. Storage: owner-scoped private bucket (machine-photos), signed URL, cross-user denial.
const objPath = `${userA.id}/synthetic-${stamp}.txt`;
const upA = await clientA.storage.from('machine-photos').upload(objPath, 'synthetic storage test', { contentType: 'text/plain' });
rec('storage.A uploads own object (positive)', !upA.error, upA.error?.message ?? '');

const anonList = await anon.storage.from('machine-photos').list();
rec('storage.anon private bucket denied', !!anonList.error, anonList.error?.message ?? '');

const dlA = await clientA.storage.from('machine-photos').download(objPath);
rec('storage.A downloads own object (positive)', !dlA.error && !!dlA.data, dlA.error?.message ?? '');

const dlB = await clientB.storage.from('machine-photos').download(objPath);
rec('storage.B cross-user download denied', !!dlB.error, dlB.error?.message ?? '');

const { data: signed, error: signErr } = await clientA.storage.from('machine-photos').createSignedUrl(objPath, 60);
rec('storage.A signed URL created', !signErr && !!signed?.signedUrl, signErr?.message ?? '');
if (signed?.signedUrl) {
  const resp = await fetch(signed.signedUrl);
  rec('storage.A signed URL fetch 200', resp.status === 200, `status=${resp.status}`);
}

// 7. internal_notes visibility: ticket for A with public + internal messages.
const { data: ticket, error: tkErr } = await admin.from('service_tickets')
  .insert({ user_id: userA.id, title: 'Synthetic rehearsal ticket', status: 'open' })
  .select('id').single();
rec('seed ticket A', !!ticket?.id, tkErr?.message ?? '');

if (ticket?.id) {
  const { error: mPub } = await admin.from('ticket_messages').insert({ ticket_id: ticket.id, author_id: userA.id, message: 'Public', message_type: 'message', is_internal_note: false });
  const { error: mInt } = await admin.from('ticket_messages').insert({ ticket_id: ticket.id, author_id: userS.id, message: 'Internal', message_type: 'internal_note', is_internal_note: true });
  rec('seed public + internal messages', !mPub && !mInt, (mPub?.message ?? '') + (mInt?.message ?? ''));

  const readA = await clientA.from('ticket_messages').select('message').eq('ticket_id', ticket.id);
  const readS = await staff.from('ticket_messages').select('message').eq('ticket_id', ticket.id);
  const msgsA = (readA.data ?? []).map((r) => r.message);
  const msgsS = (readS.data ?? []).map((r) => r.message);
  rec('internal_notes.customer sees public only (positive)', !readA.error && msgsA.includes('Public') && !msgsA.includes('Internal'), readA.error?.code ?? '');
  rec('internal_notes.staff sees public + internal (positive)', !readS.error && msgsS.includes('Public') && msgsS.includes('Internal'), readS.error?.code ?? '');
}

// 8. Verified cleanup.
const cleanup = [];
cleanup.push(['ticket_messages', { column: 'ticket_id', value: ticket?.id }]);
cleanup.push(['service_tickets', { column: 'id', value: ticket?.id }]);
cleanup.push(['quotes', { column: 'quote_number', value: qnA }]);
cleanup.push(['quotes', { column: 'quote_number', value: qnB }]);
await admin.storage.from('machine-photos').remove([objPath]);

let cleaned = true;
for (const [table, { column, value }] of cleanup) {
  if (!value) continue;
  await admin.from(table).delete().eq(column, value);
  const { data } = await admin.from(table).select(column).eq(column, value);
  if ((data ?? []).length > 0) cleaned = false;
}
const { data: leftoverA } = await admin.from('quotes').select('quote_number').eq('quote_number', qnA);
const { data: leftoverB } = await admin.from('quotes').select('quote_number').eq('quote_number', qnB);
if ((leftoverA ?? []).length || (leftoverB ?? []).length) cleaned = false;
rec('cleanup verified (no leftover synthetic rows)', cleaned);

await admin.auth.admin.deleteUser(userA.id);
await admin.auth.admin.deleteUser(userB.id);
await admin.auth.admin.deleteUser(userS.id);

const fails = results.filter((r) => !r.ok);
console.log(`MANAGED_TESTS pass=${results.length - fails.length} fail=${fails.length}`);
process.exit(fails.length ? 1 : 0);
