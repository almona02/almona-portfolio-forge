// Offline production entry-point regression for the AS-002B2 production managed
// runner. Mocks connections by exercising the exported target validator with
// synthetic URLs and by asserting the runner's fail-closed missing-variable exit.
import { execFileSync, spawnSync } from 'node:child_process';
import { validateProdTargets } from './target-validate-prod.mjs';

let pass = 0;
let fail = 0;
const check = (name, cond, detail = '') => {
  if (cond) { pass += 1; console.log(`PASS ${name}${detail ? ' :: ' + detail : ''}`); }
  else { fail += 1; console.log(`FAIL ${name}${detail ? ' :: ' + detail : ''}`); }
};

const PROD = 'shfsebdncjnncqqnewfj';
const STAGING = 'apnmoevmvihfzcnttctx';
const PROD_DB = `postgresql://postgres.${PROD}:synthetic@db.${PROD}.supabase.co:5432/postgres`;

// 1) Production acceptance (API origin + DB target).
try {
  validateProdTargets(`https://${PROD}.supabase.co`, PROD_DB);
  check('production target accepted', true);
} catch (e) {
  check('production target accepted', false, e.message);
}

// 2) Staging API origin rejection.
try {
  validateProdTargets(`https://${STAGING}.supabase.co`, PROD_DB);
  check('staging API origin rejected', false, 'accepted staging origin');
} catch (e) {
  check('staging API origin rejected', /production API origin must be exactly/.test(e.message), e.message);
}

// 3) Staging DB target rejection (pooler username carries the staging ref).
try {
  validateProdTargets(`https://${PROD}.supabase.co`, `postgresql://postgres.${STAGING}:synthetic@aws-0-eu-central-1.pooler.supabase.com:5432/postgres`);
  check('staging DB target rejected', false, 'accepted staging DB');
} catch (e) {
  check('staging DB target rejected', /production DB target validation failed/.test(e.message), e.message);
}

// 4) Missing-variable rejection (empty DB URL).
try {
  validateProdTargets(`https://${PROD}.supabase.co`, '');
  check('missing DB variable rejected', false, 'accepted empty DB URL');
} catch (e) {
  check('missing DB variable rejected', true, e.message);
}

// 5) Runner missing-variable fail-closed exit: require the intended exit code 2
// AND the expected missing-variable diagnostic (not any nonzero exit, e.g. not
// an ERR_MODULE_NOT_FOUND from an unresolved import).
const r = spawnSync(process.execPath, ['scripts/service-workflow/as002b2-production-qualification/run-managed-tests-prod.mjs'], {
  env: { PATH: process.env.PATH },
  encoding: 'utf8',
});
const missingDiag = /missing SUPABASE_URL \/ SERVICE_ROLE_KEY \/ ANON_KEY \/ PROD_DB_URL/;
check(
  'runner missing PROD_DB_URL exits 2 with diagnostic',
  r.status === 2 && missingDiag.test(r.stderr || ''),
  `status=${r.status} stderr=${String(r.stderr || '').trim().slice(0, 90)}`,
);

console.log(`PROD_RUNNER pass=${pass} fail=${fail}`);
process.exit(fail ? 1 : 0);
