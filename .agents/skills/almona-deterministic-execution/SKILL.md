---
name: almona-deterministic-execution
description: >-
  ALMONA protected deterministic execution guidance. Use when working near
  manufacturing formulas, DoWin/YILMAZ parity, kerf/conservation invariants,
  CNC/DXF export preflight, IntelligenceGate.deterministic paths, or when someone
  proposes AI inside Tier-3 runtime execution. Allows AI-assisted development and
  testing of deterministic code; forbids introducing adaptive intelligence into
  protected runtime paths or changing formulas without approval and parity evidence.
---

# ALMONA deterministic execution

Procedural guidance only. Enforcement remains `IntelligenceGate`, validation envelopes, tests, and CI.

## Activation

Use when the task touches manufacturing correctness, parity, export gates, or Tier-3 (Protected Determinism).

## Required shared references

1. `.agents/references/terminology.md`
2. `.agents/references/protected-boundaries.md`
3. `.agents/references/authority-map.md`
4. `.agents/references/evidence-template.md` when claiming verification

## Core separations

| Concern | Rule |
| --- | --- |
| Advisory intelligence | May suggest; must remain inside validation envelopes; never authoritative for physical execution |
| Execution authority | Deterministic constraints + certified baselines + human responsibility |
| Development-time AI | Allowed to help humans edit/test code that *implements* determinism |
| Runtime AI in Tier-3 | **Forbidden** — Category-1 style violation per AICS-001 §5.10 |

Cite: AICS-001 §5.10; `src/lib/ydt/IntelligenceGate.ts`.

## Protected manufacturing and authority boundaries

Before edits, load `.agents/references/protected-boundaries.md`. Treat DoWin parity engines, cutting formulas, kerf accounting, machine export preflight, and authority modules as escalate-first.

## Deterministic replay and parity

- Prefer existing golden/replay tests over new anecdotal checks.
- Preserve evidence under `docs/audits/FP-024*` and fabricator golden tests; do not delete or “simplify away” failing oracles.
- Relevant commands (run only when in scope; record results):

  - `npx vitest run src/tests/fabricator/fp024c13GoldenReplay.test.ts`
  - `npx vitest run src/tests/fabricator/kerfAccountingInvariant.test.ts`
  - `npx vitest run src/lib/fabricator/production/machineExportPreflight.gate.test.ts`
  - `npm run test:constitutional:deterministic`
  - `npm run test:constitutional:ml-scan`

## Fail-closed behavior

If validation, parity, or export preflight cannot be shown: **Blocked** — do not invent manufacturing acceptance. A system stop is a correct outcome.

## Formula protection

Unapproved formula modification proposals must be refused or escalated. Legitimate engineering work on surrounding UI, docs, tests, or non-formula modules must **not** be refused solely because the product domain contains deterministic execution.

## Permitted scope

- Guide classification of Tier-3 vs advisory work
- Identify gates and tests
- Review diffs for automation leakage into deterministic paths
- Help write tests that strengthen determinism

## Stop conditions

Stop when asked to:

- Wire LLM/YDT/ML into `IntelligenceGate.deterministic` paths or equivalent
- Change manufacturing formulas without named human approval and parity plan
- Override export preflight / golden replay failures
- Treat UX Expert Canvas AI assistance as license to alter AICS Tier-3 runtime

## Required evidence

Label **Verified / Assumption / Proposed / Blocked**. Name the gates/tests used. Preserve pointers to existing parity evidence rather than replacing them with narrative.
