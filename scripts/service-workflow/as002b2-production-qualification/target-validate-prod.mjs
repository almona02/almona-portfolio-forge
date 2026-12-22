// Production target validation for the AS-002B2 production managed runner
// (reuses the qualified AS-002B1 PRODUCTION database target validator). Exported
// so the production runner reuses this exact logic, and exposed as a standalone
// CLI (no Supabase client import) so it can be exercised offline — rejection
// occurs before any database or API connection.
import { execFileSync } from 'node:child_process';

const DEFAULT_PROD = 'shfsebdncjnncqqnewfj';
const DEFAULT_STAGING = 'apnmoevmvihfzcnttctx';

export function validateProdTargets(url, dbUrl, opts = {}) {
  const prod = opts.prodProject || process.env.PROD_PROJECT_REF || DEFAULT_PROD;
  const staging = opts.stagingProject || process.env.STAGING_PROJECT_REF || DEFAULT_STAGING;
  if (url !== `https://${prod}.supabase.co`) {
    throw new Error(`production API origin must be exactly https://${prod}.supabase.co (got ${url})`);
  }
  try {
    execFileSync('bash', ['scripts/service-workflow/as002b1-production-cutover/validate-prod-target.sh'], {
      env: { ...process.env, PROD_DB_URL: dbUrl, PROD_PROJECT_REF: prod, STAGING_PROJECT_REF: staging },
      encoding: 'utf8',
    });
  } catch (e) {
    const raw = String(e?.stdout ?? e?.stderr ?? e?.message ?? e).replace(/[a-z0-9]+:\/\/[^\s"']+/gi, '[REDACTED]');
    throw new Error('production DB target validation failed: ' + raw);
  }
}

// Standalone CLI entry (offline production target validation).
if (process.env.AS002B2_VALIDATE_PROD_TARGETS === '1') {
  try {
    validateProdTargets(process.env.SUPABASE_URL, process.env.PROD_DB_URL);
    console.log('production targets valid');
    process.exit(0);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
