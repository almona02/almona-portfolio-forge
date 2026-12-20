// Reconcile the executed assertion results against the shared inventory.
// Reads INVENTORY (assertion-inventory.txt) and RESULTS (02_results.json) from
// env paths; prints a RECONCILE summary and exits 1 on NO_GO, else 0.
import { readFileSync, existsSync } from 'node:fs';

const invPath = process.env.INVENTORY || '.artifacts/as002b1-staging-qualification/assertion-inventory.txt';
const resPath = process.env.RESULTS || '.artifacts/as002b1-staging-qualification/02_results.json';

const note = [];

if (!existsSync(invPath)) { console.log('RECONCILE verdict=NO_GO pass=0 fail=0 unverified=0 total=0 note=missing-inventory'); process.exit(1); }
if (!existsSync(resPath)) { console.log('RECONCILE verdict=NO_GO pass=0 fail=0 unverified=0 total=0 note=missing-results'); process.exit(1); }

const inventory = readFileSync(invPath, 'utf8')
  .split(/\r?\n/)
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith('#'))
  .map((l) => ({ optional: l.startsWith('@'), name: l.replace(/^@/, '') }));

let results;
try {
  results = JSON.parse(readFileSync(resPath, 'utf8'));
} catch {
  console.log('RECONCILE verdict=NO_GO pass=0 fail=0 unverified=0 total=0 note=malformed-results'); process.exit(1);
}

// Derive actual counts from executed results (never from the summary line).
const pass = results.filter((r) => r.status === 'pass').length;
const fail = results.filter((r) => r.status === 'fail').length;
const unverified = results.filter((r) => r.status === 'unverified').length;
const total = results.length;

// Exact inventory: no missing, unexpected, or duplicate results.
const seen = new Set();
for (const r of results) {
  if (seen.has(r.name)) note.push(`duplicate:${r.name}`);
  seen.add(r.name);
  if (!['pass', 'fail', 'unverified'].includes(r.status)) note.push(`bad-status:${r.name}:${r.status}`);
}
for (const inv of inventory) {
  if (!seen.has(inv.name)) note.push(`missing:${inv.name}`);
}
for (const r of results) {
  if (!inventory.some((i) => i.name === r.name)) note.push(`unexpected:${r.name}`);
}

// Mandatory assertions must be PASS; optional may be PASS or UNVERIFIED.
let mandatoryUnverified = 0;
const byName = new Map(results.map((r) => [r.name, r]));
for (const inv of inventory) {
  const r = byName.get(inv.name);
  if (!r) continue;
  if (!inv.optional && r.status === 'unverified') mandatoryUnverified++;
}

let verdict;
if (note.length > 0 || fail > 0 || mandatoryUnverified > 0) {
  verdict = 'NO_GO';
} else if (unverified > 0) {
  verdict = 'CONDITIONAL_GO';
} else {
  verdict = 'GO';
}

console.log(`RECONCILE verdict=${verdict} pass=${pass} fail=${fail} unverified=${unverified} total=${total} note=${note.join(';') || 'none'}`);
process.exit(verdict === 'NO_GO' ? 1 : 0);
