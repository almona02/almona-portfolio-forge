/**
 * Cycle 2 — AdaptiveSolver piece-count benchmark (50/75/100/200 pieces).
 * Declared run settings only (not product manufacturing defaults).
 *
 *   npx vite-node scripts/benchmark-cut-piece-counts.ts
 *
 * Writes .artifacts/cycle2/cut-piece-benchmark.json
 */

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AdaptiveSolver } from '../src/algorithms/adaptiveSolver';
import type { Profile, WindowComponent } from '../src/types/fabricator';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');

/** Run-declared packing parameters — not workshop-approved settings. */
const RUN = {
  stockLengthMm: 6000,
  sawKerfMm: 4,
  barEndTrimMm: 2,
  occurrenceAllowanceMm: 0,
} as const;

const PIECE_COUNTS = [50, 75, 100, 200] as const;
const SAMPLES = 7;

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx] ?? 0;
}

function profile(): Profile {
  return {
    id: 'bench-frame',
    name: 'Benchmark frame',
    material: 'aluminum',
    width: 50,
    height: 20,
    thickness: 1.4,
    color: 'White',
    costPerMeter: 10,
    cuttingAllowance: RUN.occurrenceAllowanceMm,
    stockQuantity: 10_000,
    minStockLevel: 0,
    supplier: 'benchmark',
    specifications: {
      stockLengthMm: RUN.stockLengthMm,
      sawKerf: RUN.sawKerfMm,
      barEndTrim: RUN.barEndTrimMm,
    },
  };
}

function components(n: number, p: Profile): WindowComponent[] {
  const out: WindowComponent[] = [];
  for (let i = 0; i < n; i++) {
    const length = 800 + (i % 17) * 50;
    out.push({
      id: `piece-${i}`,
      type: 'frame',
      profile: p,
      width: length,
      height: 0,
      quantity: 1,
      cuttingLengths: [length],
      angles: [90],
      machiningOperations: [],
      glazingType: 'double',
      hardware: [],
    });
  }
  return out;
}

async function sampleOnce(n: number) {
  const p = profile();
  const solver = new AdaptiveSolver({
    maxSolvingTime: 60,
    preferredAlgorithm: 'greedy',
    complexityThresholds: { simple: 10_000, medium: 20_000 },
  });
  const heapBefore = process.memoryUsage();
  const t0 = performance.now();
  const result = await solver.solve(
    {
      components: components(n, p),
      profiles: [p],
      defaultStockLength: RUN.stockLengthMm,
      manufacturingSettings: { sawKerfMm: RUN.sawKerfMm, trimCutMm: RUN.barEndTrimMm },
    },
    [p],
  );
  const elapsedMs = performance.now() - t0;
  const heapAfter = process.memoryUsage();

  let pieceLengthSum = 0;
  let pieceCount = 0;
  for (const plan of result.cuttingPlan) {
    for (const cut of plan.cuts) {
      pieceLengthSum += cut.length;
      pieceCount += 1;
    }
  }
  const bars = result.cuttingPlan.length;
  const stockMm = bars * RUN.stockLengthMm;
  const wasteMm = result.cuttingPlan.reduce((s, plan) => s + plan.totalWaste, 0);
  const kerfPackedMm = pieceCount * RUN.sawKerfMm;
  const trimPackedMm = bars * RUN.barEndTrimMm * 2;
  const offcutMm = wasteMm - kerfPackedMm - trimPackedMm;
  const conservationDelta = stockMm - (pieceLengthSum + wasteMm);

  return {
    elapsedMs,
    heapUsedMb: heapAfter.heapUsed / (1024 * 1024),
    rssMb: heapAfter.rss / (1024 * 1024),
    heapDeltaMb: (heapAfter.heapUsed - heapBefore.heapUsed) / (1024 * 1024),
    pieceCount,
    bars,
    stockMm,
    pieceLengthSum,
    wasteMm,
    wastePctOfStock: stockMm === 0 ? 0 : (wasteMm / stockMm) * 100,
    kerfPackedMm,
    trimPackedMm,
    offcutMm,
    remnantPolicy: 'offcut remains on the bar and is counted as waste; no remnant inventory write',
    conservationDelta,
    wastePercentageReported: result.wastePercentage,
    algorithm: result.algorithm ?? 'greedy',
  };
}

async function main() {
  const node = process.version;
  const sizes: Record<string, unknown> = {};
  for (const n of PIECE_COUNTS) {
    const runs = [];
    for (let i = 0; i < SAMPLES; i++) {
      runs.push(await sampleOnce(n));
    }
    const times = runs.map((r) => r.elapsedMs).sort((a, b) => a - b);
    const last = runs[runs.length - 1]!;
    sizes[`pieces_${n}`] = {
      samples: SAMPLES,
      p50Ms: percentile(times, 50),
      p95Ms: percentile(times, 95),
      heapUsedMbLast: last.heapUsedMb,
      rssMbLast: last.rssMb,
      accounting: {
        pieceCount: last.pieceCount,
        bars: last.bars,
        stockMm: last.stockMm,
        pieceLengthSum: last.pieceLengthSum,
        wasteMm: last.wasteMm,
        wastePctOfStock: last.wastePctOfStock,
        kerfPackedMm: last.kerfPackedMm,
        trimPackedMm: last.trimPackedMm,
        offcutMm: last.offcutMm,
        remnantPolicy: last.remnantPolicy,
        conservationDelta: last.conservationDelta,
      },
    };
  }

  const report = {
    ranAt: new Date().toISOString(),
    node,
    platform: process.platform,
    declaredRunSettings: RUN,
    note: 'sawKerfMm/barEndTrimMm are declared for this run on profile.specifications; they are not workshop-approved manufacturing constants.',
    sizes,
  };

  const outDir = join(root, '.artifacts', 'cycle2');
  mkdirSync(outDir, { recursive: true });
  const outPath = join(outDir, 'cut-piece-benchmark.json');
  writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
  console.log(`wrote ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
