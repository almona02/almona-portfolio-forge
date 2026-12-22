// Offline classification regression for the direct-read and stale-revision
// predicates the managed runner imports (production predicates).
import { classifyDirectRead, classifyStaleRevision } from './direct-read.mjs';

let pass = 0;
let fail = 0;
const check = (name, cond) => {
  if (cond) { pass += 1; console.log(`PASS ${name}`); }
  else { fail += 1; console.log(`FAIL ${name}`); }
};

// Direct-read: valid 42501 denial, empty 200, missing code, timeout/transport.
check('valid 42501 + HTTP 401', classifyDirectRead({ status: 401, body: { code: '42501' } }) === true);
check('valid 42501 + HTTP 403', classifyDirectRead({ status: 403, body: { code: '42501' } }) === true);
check('empty HTTP 200 (no denial)', classifyDirectRead({ status: 200, body: [] }) === false);
check('missing SQLSTATE', classifyDirectRead({ status: 401, body: {} }) === false);
check('timeout/transport (status 0)', classifyDirectRead({ status: 0, body: null }) === false);
check('wrong SQLSTATE', classifyDirectRead({ status: 401, body: { code: 'PGRST301' } }) === false);
check('HTTP 500 (not a denial)', classifyDirectRead({ status: 500, body: { code: '42501' } }) === false);

// Stale-revision: HTTP 409 + PT409 + detail + hint.
check('PT409 + 409 + detail + hint', classifyStaleRevision({ status: 409, body: { code: 'PT409', details: 'stale_revision', hint: '2' } }, 2) === true);
check('incorrect HTTP status + PT409', classifyStaleRevision({ status: 400, body: { code: 'PT409', details: 'stale_revision', hint: '2' } }, 2) === false);
check('wrong revision hint', classifyStaleRevision({ status: 409, body: { code: 'PT409', details: 'stale_revision', hint: '3' } }, 2) === false);
check('missing detail', classifyStaleRevision({ status: 409, body: { code: 'PT409', hint: '2' } }, 2) === false);
check('timeout stale', classifyStaleRevision({ status: 0, body: null }, 2) === false);

console.log(`DIRECT_READ pass=${pass} fail=${fail}`);
process.exit(fail ? 1 : 0);
