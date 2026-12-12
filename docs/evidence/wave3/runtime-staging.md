# FP-029 W3-E — Runtime staging notes

## Current (this wave)

| Runtime | Constraint | Notes |
|---------|------------|-------|
| Node | `>=22.19.0 <23.0.0` (`package.json` engines) | **Resolved:** portable **v22.21.0** at `~/.local/node-v22.21.0/node-v22.21.0-win-x64` used for Wave 3 rework benchmarks/gates. Engines floor kept (not lowered). System install may still be 22.17.0 — put the portable bin first on `PATH`. |
| React | `^18.3.1` | Stay on 18 for Wave 3. |

## Not landed in Wave 3 (separate compatibility changes)

### Node 24

- Update `engines.node` only after CI images, native addons, and Vite/Vitest are verified on 24.
- Re-run W3-A benchmark harness and compare against `budgets.json` before claiming parity.
- Watch `node:perf_hooks` monitorEventLoopDelay and worker thread behavior.

### React 19

- Separate PR: concurrent features / `use()` / form actions may require adapter changes in fabricator workflow stores and Suspense boundaries.
- Re-run lint, type-check (baseline-delta), full vitest, and visual smoke of kiosk + drafting.
- Do not combine with Node 24 in one PR.

## Honesty

Meeting engines ≠ manufacturing-ready. Benchmark evidence is required before any speed claim.
