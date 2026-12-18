// AS-001R staging rehearsal — managed Auth/PostgREST/Storage + internal_notes tests.
// Synthetic identities and records only. Never logs credentials or tokens.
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
const stamp = Date.now();
const PASSWORD = 'SyntheticOnly-1234!';

const mkUser = async (suffix) => {
  const { data, error } = await admin.auth.admin.createUser({
    email: `as001r-${stamp}-${suffix}@example.invalid`,
    password: PASSWORD,
    email_confirm: true,
  });
  return { id: data?.user?.id, email: `as001r-${stamp}-${suffix}@example.invalid`, error };
};

const signIn = async (email) => {
  const { data, error } = await anon.auth.signInWithPassword({ email, password: PASSWORD });
  return { token: data?.session?.access_token, error };
};

const authed = (token) => createClient(url, anonKey, {
  auth: { autoRefreshToken: false, persistSession: false },
  global: { headers: { Authorization: `Bearer ${token}` } },
});

const userA = await mkUser('a');
const userS = await mkUser('staff');
rec('auth.create synthetic user A', !!userA.id, userA.error?.message ?? '');
rec('auth.create synthetic staff', !!userS.id, userS.error?.message ?? '');

const sa = await signIn(userA.email);
const ss = await signIn(userS.email);
rec('auth.signin A', !!sa.token, sa.error?.message ?? '');
rec('auth.signin staff', !!ss.token, ss.error?.message ?? '');

// Seed profiles with roles (customer / support) for the internal_notes RLS.
const { error: profA } = await admin.from('profiles').upsert({ id: userA.id, role: 'customer' });
const { error: profS } = await admin.from('profiles').upsert({ id: userS.id, role: 'support' });
rec('seed profile A (customer)', !profA, profA?.message ?? '');
rec('seed profile staff (support)', !profS, profS?.message ?? '');

// Seed a quote owned by A.
const qn = `QT-${stamp}`;
const { error: seedQuote } = await admin.from('quotes').insert({ quote_number: qn, user_id: userA.id, status: 'sent' });
rec('seed quote for A', !seedQuote, seedQuote?.message ?? '');

// PostgREST RLS: anon cannot list quotes.
const anonList = await anon.from('quotes').select('quote_number').limit(1);
rec('postgrest.anon quotes denied', !!anonList.error, anonList.error?.code ?? '');

// PostgREST RLS: A sees own quote, staff/customer B does not see A's quote.
const listA = await authed(sa.token).from('quotes').select('quote_number');
const listS = await authed(ss.token).from('quotes').select('quote_number');
rec('postgrest.A sees own quote', !listA.error && (listA.data ?? []).some((r) => r.quote_number === qn), listA.error?.code ?? '');
rec('postgrest.staff does not see A quote (owner-scoped)', !listS.error && !(listS.data ?? []).some((r) => r.quote_number === qn), listS.error?.code ?? '');

// Storage: anon cannot list a now-private bucket.
const anonStorage = await anon.storage.from('ticket-attachments').list();
rec('storage.anon private bucket denied', !!anonStorage.error, anonStorage.error?.message ?? '');

// internal_notes visibility: seed a ticket owned by A with public + internal messages.
const { data: ticket, error: tkErr } = await admin.from('service_tickets')
  .insert({ user_id: userA.id, title: 'Synthetic rehearsal ticket', status: 'open' })
  .select('id').single();
rec('seed ticket for A', !!ticket?.id, tkErr?.message ?? '');

if (ticket?.id) {
  const { error: m1 } = await admin.from('ticket_messages').insert({ ticket_id: ticket.id, author_id: userA.id, message: 'Public', message_type: 'message', is_internal_note: false });
  const { error: m2 } = await admin.from('ticket_messages').insert({ ticket_id: ticket.id, author_id: userS.id, message: 'Internal', message_type: 'internal_note', is_internal_note: true });
  rec('seed public + internal messages', !m1 && !m2, (m1?.message ?? '') + (m2?.message ?? ''));

  const readA = await authed(sa.token).from('ticket_messages').select('message').eq('ticket_id', ticket.id);
  const readS = await authed(ss.token).from('ticket_messages').select('message').eq('ticket_id', ticket.id);
  const msgsA = (readA.data ?? []).map((r) => r.message);
  const msgsS = (readS.data ?? []).map((r) => r.message);
  rec('internal_notes.customer sees public only', !readA.error && msgsA.includes('Public') && !msgsA.includes('Internal'), readA.error?.code ?? '');
  rec('internal_notes.staff sees public + internal', !readS.error && msgsS.includes('Public') && msgsS.includes('Internal'), readS.error?.code ?? '');
}

// Cleanup synthetic records (best effort).
await admin.from('ticket_messages').delete().eq('ticket_id', ticket?.id ?? '00000000-0000-0000-0000-000000000000');
await admin.from('service_tickets').delete().eq('id', ticket?.id ?? '00000000-0000-0000-0000-000000000000');
await admin.from('quotes').delete().eq('quote_number', qn);
await admin.auth.admin.deleteUser(userA.id);
await admin.auth.admin.deleteUser(userS.id);

const fails = results.filter((r) => !r.ok);
console.log(`MANAGED_TESTS pass=${results.length - fails.length} fail=${fails.length}`);
process.exit(fails.length ? 1 : 0);
