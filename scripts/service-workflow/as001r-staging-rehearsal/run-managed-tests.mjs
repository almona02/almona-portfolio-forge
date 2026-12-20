// AS-001R staging rehearsal — managed Auth/PostgREST/Storage + field-visibility tests.
// Synthetic identities only. Anonymous / customer A / customer B / staff clients are
// kept separate; sign-in never uses the anonymous client. Cleanup runs in try/finally
// and verifies row / Auth-user / Storage-object deletion. Unexpected exceptions are
// reported (not suppressed). Never logs credentials or tokens.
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
const makeAuthClient = () => createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } });
const signIn = async (email) => {
  const authClient = makeAuthClient();
  const { data, error } = await authClient.auth.signInWithPassword({ email, password: PASSWORD });
  return { token: data?.session?.access_token, error };
};

const stamp = Date.now();
const PASSWORD = 'SyntheticOnly-1234!';
const INTERNAL = `SYNTHETIC_INTERNAL_NOTE_${stamp}`;
const created = { userIds: [], quoteNumbers: [], ticketIds: [], objectPaths: [] };
let fatalError = null;

try {
  const mkUser = async (suffix) => {
    const email = `as001r-${stamp}-${suffix}@example.invalid`;
    const { data, error } = await admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
    if (data?.user?.id) created.userIds.push(data.user.id);
    return { id: data?.user?.id, email, error };
  };

  const userA = await mkUser('a');
  const userB = await mkUser('b');
  const userS = await mkUser('staff');
  const userSales = await mkUser('sales');
  rec('auth.create user A', !!userA.id, userA.error?.message ?? '');
  rec('auth.create user B', !!userB.id, userB.error?.message ?? '');
  rec('auth.create staff', !!userS.id, userS.error?.message ?? '');
  rec('auth.create sales_rep', !!userSales.id, userSales.error?.message ?? '');

  const sa = await signIn(userA.email);
  const sb = await signIn(userB.email);
  const ss = await signIn(userS.email);
  const sSales = await signIn(userSales.email);
  rec('auth.signin A', !!sa.token, sa.error?.message ?? '');
  rec('auth.signin B', !!sb.token, sb.error?.message ?? '');
  rec('auth.signin staff', !!ss.token, ss.error?.message ?? '');
  rec('auth.signin sales_rep', !!sSales.token, sSales.error?.message ?? '');

  const clientA = authed(sa.token);
  const clientB = authed(sb.token);
  const staff = authed(ss.token);
  const sales = authed(sSales.token);

  await admin.from('profiles').upsert({ id: userA.id, role: 'customer' });
  await admin.from('profiles').upsert({ id: userB.id, role: 'customer' });
  await admin.from('profiles').upsert({ id: userS.id, role: 'support' });
  await admin.from('profiles').upsert({ id: userSales.id, role: 'sales_rep' });

  // Seed quotes (A with internal_notes), capture A's quote id.
  const qnA = `QT-A-${stamp}`;
  const qnB = `QT-B-${stamp}`;
  created.quoteNumbers.push(qnA, qnB);
  const { data: qA, error: qAErr } = await admin.from('quotes')
    .insert({ quote_number: qnA, user_id: userA.id, status: 'sent', internal_notes: INTERNAL })
    .select('id').single();
  const { error: qBErr } = await admin.from('quotes').insert({ quote_number: qnB, user_id: userB.id, status: 'sent' });
  rec('seed quote A (with internal_notes)', !qAErr && !!qA?.id, qAErr?.message ?? '');
  rec('seed quote B', !qBErr, qBErr?.message ?? '');

  // Anonymous quotes: RLS filters to zero rows (no disclosure). Distinguish empty
  // (RLS-filtered) from error — either means no rows leaked.
  const anonQ = await anon.from('quotes').select('quote_number').limit(1);
  rec('postgrest.anon quotes sees no rows', (anonQ.data ?? []).length === 0, anonQ.error?.code ?? '');

  const listA = await clientA.from('quotes').select('quote_number');
  const listB = await clientB.from('quotes').select('quote_number');
  const aNums = (listA.data ?? []).map((r) => r.quote_number);
  const bNums = (listB.data ?? []).map((r) => r.quote_number);
  rec('postgrest.A sees own quote (positive)', !listA.error && aNums.includes(qnA), listA.error?.code ?? '');
  rec('postgrest.B sees own quote (positive)', !listB.error && bNums.includes(qnB), listB.error?.code ?? '');
  rec('postgrest.A cannot see B quote', !listA.error && !aNums.includes(qnB), listA.error?.code ?? '');
  rec('postgrest.B cannot see A quote', !listB.error && !bNums.includes(qnA), listB.error?.code ?? '');

  // Direct portal_quote_lookup authorization (owner-scoped, projection).
  const rpcAnon = await anon.rpc('portal_quote_lookup', { _query: qnA });
  const rpcA = await clientA.rpc('portal_quote_lookup', { _query: qnA });
  const rpcB = await clientB.rpc('portal_quote_lookup', { _query: qnA });
  rec('rpc.anon portal_quote_lookup no rows', (rpcAnon.data ?? []).length === 0, rpcAnon.error?.code ?? '');
  rec('rpc.A sees own quote (positive)', !rpcA.error && (rpcA.data ?? []).some((r) => r.quote_number === qnA), rpcA.error?.code ?? '');
  rec('rpc.B does not see A quote', !rpcB.error && !(rpcB.data ?? []).some((r) => r.quote_number === qnA), rpcB.error?.code ?? '');

  // quotes.internal_notes field contract (projection + column-level + staff accessor).
  const rpcInternal = await clientA.rpc('portal_quote_lookup', { _query: qnA });
  rec('field.internal_notes hidden from customer via portal_quote_lookup',
    !rpcInternal.error && !(rpcInternal.data ?? []).some((r) => r.internal_notes === INTERNAL),
    rpcInternal.error?.code ?? '');

  const directA = await clientA.from('quotes').select('internal_notes').eq('quote_number', qnA);
  rec('field.internal_notes customer direct PostgREST denied',
    !!directA.error || !(directA.data ?? []).some((r) => r.internal_notes === INTERNAL),
    directA.error?.code ?? '');

  const salesNotes = await sales.rpc('get_quote_internal_notes', { p_quote_id: qA?.id });
  rec('field.internal_notes sales_rep accessor returns value (positive)',
    !salesNotes.error && salesNotes.data === INTERNAL,
    salesNotes.error?.code ?? '');

  const supportNotes = await staff.rpc('get_quote_internal_notes', { p_quote_id: qA?.id });
  rec('field.internal_notes support accessor returns null',
    !supportNotes.error && (supportNotes.data === null || supportNotes.data === undefined),
    supportNotes.error?.code ?? '');

  const custNotes = await clientA.rpc('get_quote_internal_notes', { p_quote_id: qA?.id });
  rec('field.internal_notes customer accessor returns null',
    !custNotes.error && (custNotes.data === null || custNotes.data === undefined),
    custNotes.error?.code ?? '');

  // Storage: owner-scoped private bucket + signed URL + anon denial.
  const objPath = `${userA.id}/synthetic-${stamp}.txt`;
  created.objectPaths.push(objPath);
  const upA = await clientA.storage.from('machine-photos').upload(objPath, 'synthetic storage test', { contentType: 'text/plain' });
  rec('storage.A uploads own object (positive)', !upA.error, upA.error?.message ?? '');

  const anonList = await anon.storage.from('machine-photos').list();
  rec('storage.anon private bucket list denied', !!anonList.error || (anonList.data ?? []).length === 0, anonList.error?.message ?? '');

  const dlA = await clientA.storage.from('machine-photos').download(objPath);
  rec('storage.A downloads own object (positive)', !dlA.error && !!dlA.data, dlA.error?.message ?? '');

  const dlB = await clientB.storage.from('machine-photos').download(objPath);
  rec('storage.B cross-user download denied', !!dlB.error, dlB.error?.message ?? '');

  const anonDl = await anon.storage.from('machine-photos').download(objPath);
  rec('storage.anon direct-download denied', !!anonDl.error, anonDl.error?.message ?? '');

  const anonSign = await anon.storage.from('machine-photos').createSignedUrl(objPath, 60);
  rec('storage.anon signed-URL creation denied', !!anonSign.error, anonSign.error?.message ?? '');

  const { data: signed, error: signErr } = await clientA.storage.from('machine-photos').createSignedUrl(objPath, 60);
  rec('storage.A signed URL created', !signErr && !!signed?.signedUrl, signErr?.message ?? '');
  if (signed?.signedUrl) {
    const resp = await fetch(signed.signedUrl);
    rec('storage.A signed URL fetch 200', resp.status === 200, `status=${resp.status}`);
  }

  // Ticket internal-message visibility (separate from quotes.internal_notes).
  const { data: ticket, error: tkErr } = await admin.from('service_tickets')
    .insert({ user_id: userA.id, title: 'Synthetic rehearsal ticket', status: 'open' })
    .select('id').single();
  if (ticket?.id) created.ticketIds.push(ticket.id);
  rec('seed ticket A', !!ticket?.id, tkErr?.message ?? '');

  if (ticket?.id) {
    const { error: mPub } = await admin.from('ticket_messages').insert({ ticket_id: ticket.id, author_id: userA.id, message: 'Public', message_type: 'message', is_internal_note: false });
    const { error: mInt } = await admin.from('ticket_messages').insert({ ticket_id: ticket.id, author_id: userS.id, message: 'Internal', message_type: 'internal_note', is_internal_note: true });
    rec('seed public + internal messages', !mPub && !mInt, (mPub?.message ?? '') + (mInt?.message ?? ''));

    const readA = await clientA.from('ticket_messages').select('message').eq('ticket_id', ticket.id);
    const readS = await staff.from('ticket_messages').select('message').eq('ticket_id', ticket.id);
    const msgsA = (readA.data ?? []).map((r) => r.message);
    const msgsS = (readS.data ?? []).map((r) => r.message);
    rec('ticket_internal_message.customer sees public only (positive)', !readA.error && msgsA.includes('Public') && !msgsA.includes('Internal'), readA.error?.code ?? '');
    rec('ticket_internal_message.staff sees public + internal (positive)', !readS.error && msgsS.includes('Public') && msgsS.includes('Internal'), readS.error?.code ?? '');
  }
} catch (e) {
  fatalError = e;
  rec('fatal.unexpected-exception', false, e?.message ?? String(e));
} finally {
  let rowsClean = true;
  for (const tid of created.ticketIds) {
    await admin.from('ticket_messages').delete().eq('ticket_id', tid);
    await admin.from('service_tickets').delete().eq('id', tid);
  }
  for (const qn of created.quoteNumbers) {
    await admin.from('quotes').delete().eq('quote_number', qn);
    const { data } = await admin.from('quotes').select('quote_number').eq('quote_number', qn);
    if ((data ?? []).length > 0) rowsClean = false;
  }
  rec('cleanup.rows verified', rowsClean);

  let objectsClean = true;
  for (const p of created.objectPaths) {
    const { error: rmErr } = await admin.storage.from('machine-photos').remove([p]);
    if (rmErr) { objectsClean = false; continue; }
    const { data: check } = await admin.storage.from('machine-photos').list(p.split('/')[0]);
    if ((check ?? []).some((o) => o.name === p.split('/')[1])) objectsClean = false;
  }
  rec('cleanup.storage objects verified', objectsClean);

  let usersClean = true;
  for (const uid of created.userIds) {
    const { error } = await admin.auth.admin.deleteUser(uid);
    if (error) usersClean = false;
  }
  rec('cleanup.auth users verified', usersClean);
}

if (fatalError) console.error('FATAL', fatalError);
const fails = results.filter((r) => !r.ok);
console.log(`MANAGED_TESTS pass=${results.length - fails.length} fail=${fails.length}`);
process.exit(fails.length ? 1 : 0);
