# AdaptiveSolver 50/75/100/200-piece benchmark + workshop capacity

Date: 2026-12-13. No claimed speedup. No Celery `concurrency=4` as capacity proof.

## Workshop saturation (wave-3, already measured)

Evidence: `docs/evidence/wave3/benchmark-results.json` (`ranAt` 2026-12-12T21:16:09.550Z, Node v22.21.0).

| Workshops | jobs | queueWait p95 | budget | verdict |
| --- | ---: | ---: | ---: | --- |
| 1 | 6 | 58 ms | 120 ms | PASS |
| 2 | 12 | 137 ms | 120 ms | FAIL (`firstBreach.metric=queueWaitP95Ms`) |

Solver latency at 2 workshops still passed (p95 28.7 ms vs 3500 ms). The breach is **queue wait** under a **fixed** `globalConcurrencyCap=2`. Published capacity is therefore **1 concurrent workshop** on this budget. The 120 ms ceiling is not raised to 137 ms.

`docs/evidence/wave3/budgets.json` `concurrencyRamp.establishedCapacityWorkshops` is now 1, citing that run. No 100- or 1000-workshop claim.

Shift heap (60 iterations, small solver): +2.26 MB vs 200 MB budget, PASS. That is not endurance at 2 workshops.

## Piece-count run (this cycle)

Command (exit 0):

```
npx vite-node scripts/benchmark-cut-piece-counts.ts
```

Host: win32, Node **v22.17.0** (below wave-3 engines floor 22.19; this script does not assert that floor). Algorithm: greedy (`preferredAlgorithm: greedy`). Samples: 7 per size. First 50-piece sample includes process warmup (p95 skew).

Declared **for this run only** (not workshop-approved constants): stock 6000 mm, `sawKerf` 4 mm, `barEndTrim` 2 mm, occurrence allowance 0. Kerf/trim are taken from `profile.specifications` (solver packing path), not invented at export.

Waste identity: `totalWaste = bars * stockLength − Σ physical piece lengths`. Split as kerf packed (`nCuts × sawKerf`) + bar-end trim (`bars × 2 × barEndTrim`) + **offcut**. Remnant policy: leftover on the bar is waste; this run does not write remnant inventory.

Conservation: `stockMm − (pieceLengthSum + wasteMm) = 0` on every size.

| pieces | p50 ms | p95 ms | bars | waste % of stock | kerf mm | trim mm | offcut mm | heapUsed MB (last) | RSS MB (last) |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 50 | 0.24 | 1359.90 | 12 | 17.22 | 200 | 48 | 12152 | 1589.8 | 2547.4 |
| 75 | 0.26 | 0.35 | 17 | 13.48 | 300 | 68 | 13382 | 1591.8 | 2547.4 |
| 100 | 0.28 | 0.31 | 23 | 13.59 | 400 | 92 | 18258 | 1594.3 | 2547.4 |
| 200 | 0.52 | 4.09 | 46 | 13.51 | 800 | 184 | 36316 | 1590.9 | 2554.9 |

JSON: `.artifacts/cycle2/cut-piece-benchmark.json` (gitignored). Heap/RSS are vite-node process totals, not incremental solver-only.

## What this does not prove

- No capacity increase vs wave-3.
- No 2-workshop PASS.
- p95 at 50 pieces is warmup-dominated; do not quote it as steady-state packing time.
- Waste percentages are for this synthetic length mix, not a customer job.
