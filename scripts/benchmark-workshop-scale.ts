/**
 * FP-029 W3-A — Product-path workshop scale benchmark.
 * Benchmarks BOMCalculation worker pipeline, AdaptiveSolver, and CommercialPDF.
 * Must be executed for evidence. Run on Node matching package.json engines.
 *
 *   PATH="$HOME/.local/node-v22.21.0/node-v22.21.0-win-x64:$PATH" npm run benchmark:workshop-scale
 */

import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { WorkshopJobQueue } from '../src/lib/fabricator/scale/WorkshopJobQueue';
import { AdaptiveSolver } from '../src/algorithms/adaptiveSolver';
import { ProfileBOMCalculator } from '../src/lib/fabricator/bom/ProfileBOMCalculator';
import { GlassBOMCalculator } from '../src/lib/fabricator/bom/GlassBOMCalculator';
import { HardwareBOMCalculator } from '../src/lib/fabricator/bom/HardwareBOMCalculator';
import { CostCalculator } from '../src/lib/fabricator/bom/CostCalculator';
import { CommercialPDFService } from '../src/services/commercial/CommercialPDFService';
import { EGYPTIAN_PATTERNS } from '../src/data/egyptian-window-patterns';
import { CALUMINIUM_PS_PACK } from '../src/data/profileSystems/egyptian/caluminium/ps';
import type { DraftQuote, Profile, WindowComponent, WindowUnit } from '../src/types/fabricator';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');

type MetricBudget = {
  p50LatencyMs: number;
  p95LatencyMs: number;
  p99LatencyMs: number;
  heapUsedMb: number;
  rssMb: number;
  eventLoopDelayP99Ms: number;
  queueWaitP95Ms: number;
};

type BudgetsFile = {
  paths: Record<
    string,
    {
      description: string;
      sizes: Record<string, Record<string, unknown>>;
      budgets: Record<string, MetricBudget>;
    }
  >;
  concurrencyRamp: {
    path: string;
    size: string;
    workshopsStart: number;
    workshopsMax: number;
    concurrencyPerWorkshop: number;
    jobsPerWorkshop: number;
    /** Fixed shared pool; more workshops than this contend (do not scale with workshop count). */
    globalConcurrencyCap: number;
  };
  shiftStability: {
    path: string;
    size: string;
    iterations: number;
    maxHeapGrowthMb: number;
  };
};

function assertNodeEngines(): string {
  const majorMinor = process.versions.node.split('.').map(Number);
  const major = majorMinor[0] ?? 0;
  const minor = majorMinor[1] ?? 0;
  if (major !== 22 || minor < 19) {
    throw new Error(
      `Node ${process.version} is below package.json engines floor (>=22.19.0 <23). Upgrade before benchmarking.`,
    );
  }
  if (major >= 23) {
    throw new Error(`Node ${process.version} is above Wave 3 engines ceiling (<23). Use Node 22.x.`);
  }
  return process.version;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx]!;
}

function memMb() {
  const m = process.memoryUsage();
  return { heapUsedMb: m.heapUsed / (1024 * 1024), rssMb: m.rss / (1024 * 1024) };
}

function buildGrid(rows: number, cols: number) {
  const cells = [];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      cells.push({ id: `${r}-${c}`, row: r, col: c, type: 'sash' as const });
    }
  }
  return { rows, cols, cells };
}

function makeWindowUnit(size: 'small' | 'medium' | 'large'): WindowUnit {
  const dims =
    size === 'small'
      ? { w: 1200, h: 1400, rows: 2, cols: 2 }
      : size === 'medium'
        ? { w: 2100, h: 1800, rows: 3, cols: 3 }
        : { w: 3200, h: 2400, rows: 4, cols: 4 };
  return {
    id: `bench-wu-${size}`,
    orderNumber: 'BENCH-ORD',
    posNumber: '1',
    type: 'casement',
    components: [],
    overallWidth: dims.w,
    overallHeight: dims.h,
    color: '#ffffff',
    glazing: { type: 'double', thickness: 24 },
    hardware: [],
    status: 'design',
    optimization: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    systemPackId: CALUMINIUM_PS_PACK.id ?? CALUMINIUM_PS_PACK.meta?.id,
    grid: buildGrid(dims.rows, dims.cols),
  } as WindowUnit;
}

const profileCalc = new ProfileBOMCalculator();
const glassCalc = new GlassBOMCalculator();
const hardwareCalc = new HardwareBOMCalculator();
const costCalc = new CostCalculator();
const pattern = EGYPTIAN_PATTERNS[0]!;
const pack = CALUMINIUM_PS_PACK;

/** Same sequence as BOMCalculation.worker.ts */
async function runBomWorkerPipeline(size: 'small' | 'medium' | 'large', signal: AbortSignal) {
  if (signal.aborted) throw new Error(String(signal.reason ?? 'aborted'));
  const windowUnit = makeWindowUnit(size);
  const profiles = await profileCalc.calculateProfileBOM(windowUnit, pattern, pack);
  if (signal.aborted) throw new Error(String(signal.reason ?? 'aborted'));
  const glazing = await glassCalc.calculateGlassBOM(windowUnit, pattern);
  if (signal.aborted) throw new Error(String(signal.reason ?? 'aborted'));
  const hardware = await hardwareCalc.calculateHardwareBOM(windowUnit, pattern, pack);
  if (signal.aborted) throw new Error(String(signal.reason ?? 'aborted'));
  const cost = costCalc.calculateAccurateCost(profiles, hardware, glazing, [], windowUnit);
  return { profiles: profiles.length, glazing: glazing.length, hardware: hardware.length, cost };
}

function makeSolverProfile(): Profile {
  return {
    id: 'bench-profile-1',
    name: 'Bench Frame',
    material: 'aluminum',
    width: 50,
    height: 20,
    thickness: 1.4,
    color: 'White',
    costPerMeter: 10,
    cuttingAllowance: 0,
    stockQuantity: 500,
    minStockLevel: 10,
    supplier: 'Bench',
    specifications: { stockLengthMm: 6000 },
  } as Profile;
}

function makeComponents(count: number, profile: Profile): WindowComponent[] {
  const out: WindowComponent[] = [];
  for (let i = 0; i < count; i += 1) {
    // Single cut identity per component (matches manufacturing ledger tests).
    const length = 900 + (i % 17) * 15;
    out.push({
      id: `comp-${i}`,
      type: 'frame',
      profile,
      width: length,
      height: 800,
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

async function runAdaptiveSolver(size: 'small' | 'medium' | 'large', signal: AbortSignal) {
  if (signal.aborted) throw new Error(String(signal.reason ?? 'aborted'));
  const count = size === 'small' ? 8 : size === 'medium' ? 40 : 120;
  const profile = makeSolverProfile();
  const components = makeComponents(count, profile);
  const solver = new AdaptiveSolver({
    maxSolvingTime: 60,
    complexityThresholds: { simple: 50, medium: 500 },
    timeConstraint: 'fast',
    optimalityTarget: 'balanced',
  });
  const result = await solver.solve(
    {
      components,
      profiles: [profile],
      defaultStockLength: 6000,
      systemPackId: 'bench-pack',
      stockByProfile: {
        [profile.id]: { stockLengthMm: 6000, availableBars: 500 },
      },
    },
    [profile],
  );
  if (signal.aborted) throw new Error(String(signal.reason ?? 'aborted'));
  return { bars: result.cuttingPlan?.length ?? 0, waste: result.wastePercentage ?? 0 };
}

function makeQuote(lineItems: number): DraftQuote {
  const items = Array.from({ length: lineItems }, (_, i) => ({
    id: `li-${i}`,
    description: `Pose ${i + 1} casement`,
    quantity: 1 + (i % 3),
    unitPrice: 1200 + i * 15,
    total: (1 + (i % 3)) * (1200 + i * 15),
  }));
  const subtotal = items.reduce((s, it) => s + it.total, 0);
  return {
    id: `quote-bench-${lineItems}`,
    customerName: 'Bench Customer',
    projectTitle: 'W3 Scale Bench',
    amount: subtotal * 1.14,
    currency: 'EGP',
    status: 'draft',
    items,
    payload: { items, subtotal, tax: subtotal * 0.14 },
    createdAt: new Date(),
  };
}

async function runQuotePdf(size: 'small' | 'medium' | 'large', signal: AbortSignal) {
  if (signal.aborted) throw new Error(String(signal.reason ?? 'aborted'));
  const lineItems = size === 'small' ? 3 : size === 'medium' ? 20 : 80;
  const blob = await CommercialPDFService.generateQuotePDF(makeQuote(lineItems));
  if (signal.aborted) throw new Error(String(signal.reason ?? 'aborted'));
  const buf = Buffer.from(await blob.arrayBuffer());
  return { bytes: buf.byteLength };
}

type PathRunner = (size: 'small' | 'medium' | 'large', signal: AbortSignal) => Promise<unknown>;

const PATH_RUNNERS: Record<string, PathRunner> = {
  bom_worker_pipeline: runBomWorkerPipeline,
  adaptive_solver: runAdaptiveSolver,
  commercial_quote_pdf: runQuotePdf,
};

function compareMetrics(
  measured: {
    p50LatencyMs: number;
    p95LatencyMs: number;
    p99LatencyMs: number;
    heapUsedMb: number;
    rssMb: number;
    eventLoopDelayP99Ms: number;
    queueWaitP95Ms: number;
  },
  budget: MetricBudget,
) {
  const comparisons = {
    p50LatencyMs: { measured: measured.p50LatencyMs, budget: budget.p50LatencyMs, pass: measured.p50LatencyMs <= budget.p50LatencyMs },
    p95LatencyMs: { measured: measured.p95LatencyMs, budget: budget.p95LatencyMs, pass: measured.p95LatencyMs <= budget.p95LatencyMs },
    p99LatencyMs: { measured: measured.p99LatencyMs, budget: budget.p99LatencyMs, pass: measured.p99LatencyMs <= budget.p99LatencyMs },
    heapUsedMb: { measured: measured.heapUsedMb, budget: budget.heapUsedMb, pass: measured.heapUsedMb <= budget.heapUsedMb },
    rssMb: { measured: measured.rssMb, budget: budget.rssMb, pass: measured.rssMb <= budget.rssMb },
    eventLoopDelayP99Ms: {
      measured: measured.eventLoopDelayP99Ms,
      budget: budget.eventLoopDelayP99Ms,
      pass: measured.eventLoopDelayP99Ms <= budget.eventLoopDelayP99Ms,
    },
    queueWaitP95Ms: {
      measured: measured.queueWaitP95Ms,
      budget: budget.queueWaitP95Ms,
      pass: measured.queueWaitP95Ms <= budget.queueWaitP95Ms,
    },
  };
  return { comparisons, pass: Object.values(comparisons).every((c) => c.pass) };
}

async function runPathSize(path: string, size: 'small' | 'medium' | 'large', budget: MetricBudget, samples = 7) {
  const runner = PATH_RUNNERS[path];
  if (!runner) throw new Error(`unknown path ${path}`);

  // Warm-up (excluded from percentiles) — cold import / pdf-lib load is not the steady path.
  await runner(size, new AbortController().signal);

  const histogram = monitorEventLoopDelay({ resolution: 10 });
  histogram.enable();

  // Path latency is measured sequentially so queue wait is not conflated with solve time.
  // Concurrent queue wait is measured in the saturation ramp.
  const latencies: number[] = [];
  let failures = 0;
  for (let i = 0; i < samples; i += 1) {
    const controller = new AbortController();
    const t0 = performance.now();
    try {
      await runner(size, controller.signal);
      latencies.push(performance.now() - t0);
    } catch {
      failures += 1;
    }
  }

  histogram.disable();
  const sortedLat = [...latencies].sort((a, b) => a - b);
  const mem = memMb();
  const measured = {
    path,
    size,
    samples: sortedLat.length,
    failures,
    failureRate: failures / (samples || 1),
    p50LatencyMs: percentile(sortedLat, 50),
    p95LatencyMs: percentile(sortedLat, 95),
    p99LatencyMs: percentile(sortedLat, 99),
    queueWaitP50Ms: 0,
    queueWaitP95Ms: 0,
    heapUsedMb: mem.heapUsedMb,
    rssMb: mem.rssMb,
    eventLoopDelayP99Ms: histogram.percentile(99) / 1e6,
  };
  const { comparisons, pass } = compareMetrics(measured, budget);
  return { measured, comparisons, pass, budget, passWithFailures: pass && failures === 0 };
}

async function runSaturationRamp(budgets: BudgetsFile) {
  const cfg = budgets.concurrencyRamp;
  const pathCfg = budgets.paths[cfg.path];
  if (!pathCfg) throw new Error(`ramp path missing: ${cfg.path}`);
  const budget = pathCfg.budgets[cfg.size];
  if (!budget) throw new Error(`ramp size missing: ${cfg.size}`);
  const runner = PATH_RUNNERS[cfg.path]!;
  const size = cfg.size as 'small' | 'medium' | 'large';

  const steps = [];
  let firstBreach: null | {
    workshops: number;
    concurrencyPerWorkshop: number;
    metric: string;
    measured: number;
    budget: number;
  } = null;

  for (let workshops = cfg.workshopsStart; workshops <= cfg.workshopsMax; workshops += 1) {
    const histogram = monitorEventLoopDelay({ resolution: 10 });
    histogram.enable();
    const queue = new WorkshopJobQueue({
      concurrencyPerWorkshop: cfg.concurrencyPerWorkshop,
      maxQueueDepthPerWorkshop: cfg.jobsPerWorkshop * workshops + 8,
      // Fixed shared pool — workshop growth must contend for the same slots.
      globalConcurrency: cfg.globalConcurrencyCap,
    });

    const latencies: number[] = [];
    const queueWaits: number[] = [];
    let failures = 0;
    const jobs = [];
    for (let w = 0; w < workshops; w += 1) {
      for (let j = 0; j < cfg.jobsPerWorkshop; j += 1) {
        jobs.push(
          queue.enqueue({
            id: `ramp-${workshops}-${w}-${j}`,
            workshopId: `ws-${w}`,
            kind: 'advisory',
            timeoutMs: 120_000,
            run: async ({ signal }) => {
              const t0 = performance.now();
              await runner(size, signal);
              latencies.push(performance.now() - t0);
              return true;
            },
          }),
        );
      }
    }
    const results = await Promise.all(jobs);
    for (const r of results) {
      queueWaits.push(r.queueWaitMs);
      if (!r.ok) failures += 1;
    }
    histogram.disable();
    const sortedLat = [...latencies].sort((a, b) => a - b);
    const sortedWait = [...queueWaits].sort((a, b) => a - b);
    const mem = memMb();
    const measured = {
      workshops,
      concurrencyPerWorkshop: cfg.concurrencyPerWorkshop,
      jobs: results.length,
      failures,
      failureRate: failures / results.length,
      p50LatencyMs: percentile(sortedLat, 50),
      p95LatencyMs: percentile(sortedLat, 95),
      p99LatencyMs: percentile(sortedLat, 99),
      queueWaitP95Ms: percentile(sortedWait, 95),
      heapUsedMb: mem.heapUsedMb,
      rssMb: mem.rssMb,
      eventLoopDelayP99Ms: histogram.percentile(99) / 1e6,
    };
    const { comparisons, pass } = compareMetrics(measured, budget);
    const stepPass = pass && failures === 0;
    steps.push({ measured, comparisons, pass: stepPass });

    if (!stepPass && !firstBreach) {
      const breached = Object.entries(comparisons).find(([, c]) => !c.pass);
      if (breached) {
        firstBreach = {
          workshops,
          concurrencyPerWorkshop: cfg.concurrencyPerWorkshop,
          metric: breached[0],
          measured: breached[1].measured,
          budget: breached[1].budget,
        };
      } else if (failures > 0) {
        firstBreach = {
          workshops,
          concurrencyPerWorkshop: cfg.concurrencyPerWorkshop,
          metric: 'failureRate',
          measured: measured.failureRate,
          budget: 0,
        };
      }
      break; // stop at first saturation breach
    }
  }

  return {
    path: cfg.path,
    size: cfg.size,
    steps,
    firstBreach,
    saturated: firstBreach != null,
  };
}

async function runShiftStability(budgets: BudgetsFile) {
  const cfg = budgets.shiftStability;
  const runner = PATH_RUNNERS[cfg.path]!;
  const size = cfg.size as 'small' | 'medium' | 'large';
  const start = memMb().heapUsedMb;
  const queue = new WorkshopJobQueue({
    concurrencyPerWorkshop: 2,
    maxQueueDepthPerWorkshop: 64,
    globalConcurrency: 4,
  });
  for (let i = 0; i < cfg.iterations; i += 1) {
    await queue.enqueue({
      id: `shift-${i}`,
      workshopId: `ws-${i % 4}`,
      kind: 'advisory',
      timeoutMs: 120_000,
      run: async ({ signal }) => runner(size, signal),
    });
  }
  if (global.gc) global.gc();
  const end = memMb().heapUsedMb;
  const growth = end - start;
  return {
    path: cfg.path,
    size: cfg.size,
    iterations: cfg.iterations,
    heapStartMb: start,
    heapEndMb: end,
    heapGrowthMb: growth,
    budgetMaxHeapGrowthMb: cfg.maxHeapGrowthMb,
    pass: growth <= cfg.maxHeapGrowthMb,
  };
}

async function main() {
  const nodeVersion = assertNodeEngines();
  const budgets = JSON.parse(
    readFileSync(join(root, 'docs/evidence/wave3/budgets.json'), 'utf8'),
  ) as BudgetsFile;

  const pathRuns = [];
  for (const [path, cfg] of Object.entries(budgets.paths)) {
    for (const size of ['small', 'medium', 'large'] as const) {
      const budget = cfg.budgets[size];
      if (!budget) continue;
      const result = await runPathSize(path, size, budget);
      pathRuns.push(result);
      console.log(
        `[${path}/${size}] pass=${result.passWithFailures} p50=${result.measured.p50LatencyMs.toFixed(1)}/${budget.p50LatencyMs} p95=${result.measured.p95LatencyMs.toFixed(1)}/${budget.p95LatencyMs} p99=${result.measured.p99LatencyMs.toFixed(1)}/${budget.p99LatencyMs} failRate=${result.measured.failureRate} heap=${result.measured.heapUsedMb.toFixed(1)}/${budget.heapUsedMb} qWaitP95=${result.measured.queueWaitP95Ms.toFixed(1)}/${budget.queueWaitP95Ms}`,
      );
    }
  }

  console.log('\n[saturation ramp]');
  const saturation = await runSaturationRamp(budgets);
  if (saturation.firstBreach) {
    console.log(
      `first breach @ workshops=${saturation.firstBreach.workshops} concurrency/ws=${saturation.firstBreach.concurrencyPerWorkshop} metric=${saturation.firstBreach.metric} measured=${saturation.firstBreach.measured} budget=${saturation.firstBreach.budget}`,
    );
  } else {
    console.log(`no breach through workshops=${budgets.concurrencyRamp.workshopsMax}`);
  }

  const shift = await runShiftStability(budgets);
  console.log(
    `\n[shift] pass=${shift.pass} growth=${shift.heapGrowthMb.toFixed(2)}/${shift.budgetMaxHeapGrowthMb} MB`,
  );

  const report = {
    ranAt: new Date().toISOString(),
    node: nodeVersion,
    platform: process.platform,
    budgetsPath: 'docs/evidence/wave3/budgets.json',
    productPaths: pathRuns,
    saturation,
    shiftStability: shift,
    allPass:
      pathRuns.every((r) => r.passWithFailures) &&
      shift.pass,
    disclaimer:
      'Product-path measurements (BOM worker pipeline, AdaptiveSolver, CommercialPDF). Not manufacturing-ready; not a claimed product speedup.',
  };

  mkdirSync(join(root, 'docs/evidence/wave3'), { recursive: true });
  const outPath = join(root, 'docs/evidence/wave3/benchmark-results.json');
  writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({ outPath, allPass: report.allPass, node: report.node, saturated: saturation.saturated }, null, 2));
  if (!report.allPass) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
