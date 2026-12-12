# FP-029 Wave 3 — Scale (evidence)

Do **not** treat this as manufacturing-ready. Do **not** claim a product speedup from file changes alone.

## Published budgets

`budgets.json` — named p50/p95/p99 latency, heap/RSS, event-loop delay, queue-wait ceilings for small/medium/large concurrent workshops, plus shift heap-growth budget.

## W3-A — Benchmark (must be run)

Product paths (not synthetic CPU):

- `bom_worker_pipeline` — same calculators as `BOMCalculation.worker.ts`
- `adaptive_solver` — `AdaptiveSolver.solve`
- `commercial_quote_pdf` — `CommercialPDFService.generateQuotePDF`

Plus concurrency ramp against a **fixed** `globalConcurrencyCap` (workshop growth contends for shared slots) until first budget breach, and shift heap stability.

```bash
# Must use Node >=22.19.0 (portable example):
export PATH="$HOME/.local/node-v22.21.0/node-v22.21.0-win-x64:$PATH"
node -v   # expect v22.21.0
npm run benchmark:workshop-scale
```

Results: `benchmark-results.json` (per-path measured vs budget + saturation).

## W3-B — Queues

`src/lib/fabricator/scale/WorkshopJobQueue.ts` — bounded depth, per-workshop concurrency, cancel, timeout, job IDs; retries only for `idempotent_rpc` with reused keys (W2 reserve/release/transition contract).

## W3-C — Cache / debounce / worker

`PerformanceOptimizer.cacheSet` enforces 50-entry LRU on write; `setIdentityScope` clears on identity change; debounce cancels superseded callers; `createWorker` reuses a bounded pool with requestId + timeout.

## W3-D — Chunks / virtualization / imports

- Route chunks: `npm run build:analyze` (or production `npm run build` size table).
- Large lists: `PositionsGrid` already uses `@tanstack/react-virtual`.
- Startup import audit: `node scripts/audit-startup-imports.mjs` → `startup-import-audit.json`.
- Honest warnings: vendor chunks ~1.0–1.8MB (3D/PDF/excel) remain; `node:crypto` in `validateOptimizationEvidencePayload.ts` is a Node/vitest fallback after `crypto.subtle` — not required in modern browsers.

## W3-E — Runtime staging

- **Current engines:** `package.json` → `node: ">=22.19.0 <23.0.0"`; React `^18.3.1`.
- **Patched Node 22 first** — stay on 22.x LTS patches; do not land Node 24 / React 19 in this wave.
- Migration notes: `runtime-staging.md`.
