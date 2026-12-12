/**
 * FP-029 W3-D — Startup import audit for heavy libraries (3D / TF / PDF / spreadsheet).
 * Scans entry + eagerly imported route shells; does not claim a speedup.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const HEAVY = [
  { id: 'three', patterns: [/from\s+['"]three['"]/, /from\s+['"]@react-three\//] },
  { id: 'tensorflow', patterns: [/from\s+['"]@tensorflow\//, /tensorflow/] },
  { id: 'pdf', patterns: [/from\s+['"]jspdf['"]/, /from\s+['"]pdfjs/, /from\s+['"]@react-pdf\//] },
  { id: 'spreadsheet', patterns: [/from\s+['"]xlsx['"]/, /from\s+['"]exceljs['"]/, /from\s+['"]sheetjs/] },
];

const ENTRY_FILES = ['src/main.tsx', 'src/App.tsx'];

function collectImports(file, seen = new Set(), depth = 0) {
  if (depth > 4 || seen.has(file) || !existsSync(join(root, file))) return [];
  seen.add(file);
  const text = readFileSync(join(root, file), 'utf8');
  const hits = [];
  for (const lib of HEAVY) {
    if (lib.patterns.some((re) => re.test(text))) {
      hits.push({ file, library: lib.id });
    }
  }
  const importRe = /from\s+['"](@\/[^'"]+|\.\.\/[^'"]+|\.\/[^'"]+)['"]/g;
  let m;
  while ((m = importRe.exec(text))) {
    let spec = m[1];
    if (spec.startsWith('@/')) spec = `src/${spec.slice(2)}`;
    else if (spec.startsWith('./') || spec.startsWith('../')) {
      const base = file.replace(/\\/g, '/').split('/').slice(0, -1).join('/');
      spec = join(base, spec).replace(/\\/g, '/');
    } else continue;
    if (!spec.endsWith('.ts') && !spec.endsWith('.tsx')) {
      if (existsSync(join(root, `${spec}.tsx`))) spec = `${spec}.tsx`;
      else if (existsSync(join(root, `${spec}.ts`))) spec = `${spec}.ts`;
      else continue;
    }
    hits.push(...collectImports(spec, seen, depth + 1));
  }
  return hits;
}

const hits = ENTRY_FILES.flatMap((f) => collectImports(f));
const unique = [];
const key = new Set();
for (const h of hits) {
  const k = `${h.file}|${h.library}`;
  if (key.has(k)) continue;
  key.add(k);
  unique.push(h);
}

const report = {
  ranAt: new Date().toISOString(),
  entryFiles: ENTRY_FILES,
  heavyImportsFromEntryClosure: unique,
  summary: {
    three: unique.filter((h) => h.library === 'three').length,
    tensorflow: unique.filter((h) => h.library === 'tensorflow').length,
    pdf: unique.filter((h) => h.library === 'pdf').length,
    spreadsheet: unique.filter((h) => h.library === 'spreadsheet').length,
  },
  notes: [
    'Lazy route chunks should keep three/pdf/xlsx out of the entry closure.',
    'node:crypto in validateOptimizationEvidencePayload.ts is gated behind crypto.subtle fallback for Node/vitest — document as intentional dual-runtime, not a browser bundle requirement when subtle exists.',
  ],
};

mkdirSync(join(root, 'docs/evidence/wave3'), { recursive: true });
writeFileSync(join(root, 'docs/evidence/wave3/startup-import-audit.json'), `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report.summary, null, 2));
console.log('wrote docs/evidence/wave3/startup-import-audit.json');
