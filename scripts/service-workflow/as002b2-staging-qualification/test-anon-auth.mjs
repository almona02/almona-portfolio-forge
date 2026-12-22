// Offline regression tests for the anonymous-auth identity mapping, cleanup
// registration, and classification the managed runner imports. No network/DB.
import { extractAnonIdentities, mapAnonymousSignIn, classifyAnonymousAuth, isExplicitlyDisabled } from './anon-auth.mjs';

let pass = 0;
let fail = 0;
const check = (name, cond) => {
  if (cond) { pass += 1; console.log(`PASS ${name}`); }
  else { fail += 1; console.log(`FAIL ${name}`); }
};

// --- mapping (the exact mapAnonymousSignIn the runner uses) ---
// Successful auth = token + EXACTLY ONE unambiguous deduplicated identity + no error.
// 1. complete token + user id (no error).
let m = mapAnonymousSignIn({ data: { user: { id: 'u1' }, session: { access_token: 'tok', user: { id: 'u1' } } } });
check('map: complete token+user -> ok, single id', m.ok === true && m.token === 'tok' && m.userIds.length === 1 && m.userIds[0] === 'u1');
// 2. user id without session token.
m = mapAnonymousSignIn({ data: { user: { id: 'u2' }, session: null } });
check('map: user id without token -> not ok, id captured', m.ok === false && m.token === null && m.userIds.length === 1 && m.userIds[0] === 'u2');
// 3. token with identity only through session user (unambiguous, no error).
m = mapAnonymousSignIn({ data: { user: null, session: { access_token: 'tok', user: { id: 'u3' } } } });
check('map: token via session.user -> ok, id captured', m.ok === true && m.userIds.length === 1 && m.userIds[0] === 'u3');
// 4. session user without token.
m = mapAnonymousSignIn({ data: { user: null, session: { access_token: null, user: { id: 'u4' } } } });
check('map: session.user without token -> not ok, id captured', m.ok === false && m.token === null && m.userIds.length === 1 && m.userIds[0] === 'u4');
// 5. error accompanied by a returned identity.
m = mapAnonymousSignIn({ data: { user: { id: 'u5' } }, error: { message: 'x' } });
check('map: error + identity -> not ok, id captured', m.ok === false && m.error && m.userIds.length === 1 && m.userIds[0] === 'u5');
// 6. no returned identity.
m = mapAnonymousSignIn({ data: { user: null, session: null }, error: { message: 'x' } });
check('map: no identity -> not ok, empty', m.ok === false && m.userIds.length === 0);
// 7. token + conflicting identity references (ambiguous) -> not ok, both captured.
m = mapAnonymousSignIn({ data: { user: { id: 'A' }, session: { access_token: 'tok', user: { id: 'B' } } } });
check('map: token + conflicting ids -> not ok, both captured', m.ok === false && m.userIds.length === 2 && m.userIds.includes('A') && m.userIds.includes('B'));
// NEW: token + identity + authentication error -> not ok (error present).
m = mapAnonymousSignIn({ data: { user: { id: 'u8' }, session: { access_token: 'tok', user: { id: 'u8' } } }, error: { message: 'auth error' } });
check('map: token+identity+error -> not ok, id captured', m.ok === false && m.error && m.userIds.length === 1 && m.userIds[0] === 'u8');

// extractAnonIdentities dedup (same id in both places -> one).
const dedup = extractAnonIdentities({ data: { user: { id: 'same' }, session: { user: { id: 'same' } } } });
check('extract: duplicate reference -> deduped to one', dedup.length === 1 && dedup[0] === 'same');

// cleanup registration: every mapped identity is accounted for (no loss).
const seen = new Set();
for (const id of mapAnonymousSignIn({ data: { user: { id: 'A' }, session: { access_token: 'tok', user: { id: 'B' } } } }).userIds) seen.add(id);
check('cleanup registration: all identities accounted', seen.size === 2 && seen.has('A') && seen.has('B'));

// --- classification ---
let c;
c = classifyAnonymousAuth({ ok: true, anonymousUsers: false }, { ok: false, userIds: [], error: { message: 'Anonymous sign-ins are disabled' } });
check('disabled + explicit -> unverified', c.verdict === 'unverified');
c = classifyAnonymousAuth({ ok: true, anonymousUsers: false }, { ok: false, userIds: ['u1'], error: { message: 'Anonymous sign-ins are disabled' } });
check('disabled + returned identity -> fail (never conditional)', c.verdict === 'fail' && c.userIds.length === 1);
c = classifyAnonymousAuth({ ok: true, anonymousUsers: false }, { ok: false, userIds: [], error: { message: 'Network request failed' } });
check('disabled + arbitrary error -> fail', c.verdict === 'fail');
c = classifyAnonymousAuth({ ok: true, anonymousUsers: false }, { ok: true, userIds: ['u1'], token: 'tok' });
check('disabled + signed in -> fail', c.verdict === 'fail');
// NEW: disabled + token WITHOUT identity + explicit disabled error -> fail.
c = classifyAnonymousAuth({ ok: true, anonymousUsers: false }, { ok: false, token: 'tok', userIds: [], error: { message: 'Anonymous sign-ins are disabled' } });
check('disabled + token without identity + explicit error -> fail', c.verdict === 'fail');
// enabled: unambiguous session-user identity with valid token and no error.
c = classifyAnonymousAuth({ ok: true, anonymousUsers: true }, { ok: true, token: 'tok', userIds: ['u3'] });
check('enabled + unambiguous signed in -> enabled', c.verdict === 'enabled');
// enabled + conflicting identities -> fail.
c = classifyAnonymousAuth({ ok: true, anonymousUsers: true }, { ok: false, token: 'tok', userIds: ['A', 'B'] });
check('enabled + conflicting identities -> fail', c.verdict === 'fail');
// enabled + token+identity+error -> fail.
c = classifyAnonymousAuth({ ok: true, anonymousUsers: true }, { ok: false, token: 'tok', userIds: ['u8'], error: { message: 'auth error' } });
check('enabled + token+identity+error -> fail', c.verdict === 'fail');
c = classifyAnonymousAuth({ ok: true, anonymousUsers: true }, { ok: false, userIds: [], error: { message: 'x' } });
check('enabled + failed/partial -> fail', c.verdict === 'fail');
c = classifyAnonymousAuth({ ok: false, error: 'network' }, { ok: false, userIds: [] });
check('settings fetch error -> fail', c.verdict === 'fail');
c = classifyAnonymousAuth({ ok: true, anonymousUsers: undefined }, { ok: false, userIds: [] });
check('malformed settings -> fail', c.verdict === 'fail');
check('explicit-disabled detection (message)', isExplicitlyDisabled({ message: 'Anonymous sign-ins are disabled' }) === true);
check('explicit-disabled detection (code)', isExplicitlyDisabled({ code: 'anonymous_sign_ins_disabled' }) === true);
check('not explicit-disabled (transport)', isExplicitlyDisabled({ message: 'connection refused' }) === false);

console.log(`ANON_BRANCH pass=${pass} fail=${fail}`);
process.exit(fail ? 1 : 0);
