// Target validation for the managed runner (reuses the qualified AS-002B1
// database target validator). Exported so the runner reuses this exact logic,
// and exposed as a standalone CLI (no Supabase client import) so it can be
// exercised offline — rejection occurs before any database or API connection.
import { execFileSync } from 'node:child_process';

const DEFAULT_PROJECT = 'apnmoevmvihfzcnttctx';
const DEFAULT_PROD = 'shfsebdncjnncqqnewfj';

export function validateTargets(url, dbUrl, opts = {}) {
  const project = opts.project || process.env.STAGING_PROJECT_REF || DEFAULT_PROJECT;
  const prod = opts.prodProject || process.env.PROD_PROJECT_REF || DEFAULT_PROD;
  if (url !== `https://${project}.supabase.co`) {
    throw new Error(`API origin must be exactly https://${project}.supabase.co (got ${url})`);
  }
  try {
    execFileSync('bash', ['scripts/service-workflow/as002b1-staging-qualification/validate-db-target.sh'], {
      env: { ...process.env, STAGING_DB_URL: dbUrl, STAGING_PROJECT_REF: project, PROD_PROJECT_REF: prod },
      encoding: 'utf8',
    });
  } catch (e) {
    const raw = String(e?.stdout ?? e?.stderr ?? e?.message ?? e).replace(/[a-z0-9]+:\/\/[^\s"']+/gi, '[REDACTED]');
    throw new Error('DB target validation failed: ' + raw);
  }
}

// Standalone CLI entry (offline target validation).
if (process.env.AS002B2_VALIDATE_TARGETS === '1') {
  try {
    validateTargets(process.env.SUPABASE_URL, process.env.STAGING_DB_URL);
    console.log('targets valid');
    process.exit(0);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
