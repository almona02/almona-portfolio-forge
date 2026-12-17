#!/usr/bin/env node
/**
 * Credential-free check: source migrations + frontend callers match the
 * FP-029 staging contract. Does not connect to production.
 */
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const files = [
  'supabase/migrations/20261212140000_fp029_w1_catalogue_compatibility.sql',
  'supabase/migrations/20261212140100_fp029_w1_execution_transition_rpc.sql',
  'supabase/migrations/20261212150000_fp029_w2_scan_idempotent_stock.sql',
  'supabase/migrations/20261212150100_fp029_w2_scheduling_persistence.sql',
  'supabase/migrations/20261212150200_fp029_w2_production_release_record.sql',
  'supabase/migrations/20261212150300_fp029_w2_material_reserve_rpc.sql',
  'supabase/migrations/20261212160000_fp029_w2_rework_reserve_invoice_release.sql',
  'supabase/migrations/20261212170000_fp029_w2_release_on_conflict.sql',
  'supabase/migrations/20261212170100_fp029_w2_drop_full_release_uniques.sql',
];

const failures = [];
for (const rel of files) {
  const path = join(root, rel);
  if (!existsSync(path)) {
    failures.push(`missing ${rel}`);
    continue;
  }
  const sql = readFileSync(path, 'utf8');
  if (/\bDROP\s+TABLE\b/i.test(sql)) failures.push(`${rel} contains DROP TABLE`);
  if (/\bDELETE\s+FROM\b/i.test(sql) && !/\bDELETE\s+FROM\s+pg_temp\b/i.test(sql)) {
    failures.push(`${rel} contains DELETE FROM`);
  }
}

const release = readFileSync(join(root, 'src/lib/fabricator/positionRelease.ts'), 'utf8');
for (const needle of [
  "rpc('release_fabricator_position'",
  "rpc('supersede_fabricator_position_release'",
  'superseded_at',
  'p_piece_ledger_hash',
]) {
  if (!release.includes(needle)) failures.push(`positionRelease.ts missing ${needle}`);
}

const execution = readFileSync(join(root, 'src/services/executionService.ts'), 'utf8');
if (!execution.includes("rpc('transition_execution_stage'")) {
  failures.push('executionService.ts missing transition_execution_stage');
}

const scheduling = readFileSync(
  join(root, 'src/lib/fabricator/scheduling/schedulingPersistence.ts'),
  'utf8',
);
if (!scheduling.includes("rpc('reserve_fabricator_material'")) {
  failures.push('schedulingPersistence.ts missing reserve_fabricator_material');
}

if (failures.length) {
  console.error('FP-029 source contract failed:\n' + failures.map((f) => `- ${f}`).join('\n'));
  process.exit(1);
}
console.log('FP-029 source contract OK (9 migrations, 3 frontend RPC callers).');
