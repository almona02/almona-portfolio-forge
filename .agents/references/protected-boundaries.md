# Protected boundaries (AES shared reference)

**Not a skill.** Load before changing manufacturing, ledger, export, or authority code.

## Product runtime vs development time

| Allowed (development-time) | Forbidden (without explicit human approval + evidence) |
| --- | --- |
| AI-assisted editing of deterministic *implementation* code | Inserting LLM/adaptive calls into Tier-3 **runtime** paths |
| Writing/updating tests, fixtures, audits, docs | Claiming formula changes are correct without parity evidence |
| Reviewing, explaining, refactoring non-authority UI | Bypassing IntelligenceGate / validation envelopes |
| Proposing migrations | Applying production DB changes from an agent session |

## Protected path classes (non-exhaustive)

Agents must escalate before modifying these without an approved task that names them:

### Deterministic manufacturing / formulas

- `src/lib/fabricator/dowinParity/`
- `src/lib/fabricator/AlmonaCuttingEngine.ts`
- `src/lib/fabricator/cuttingFormulaConstants.ts`
- `src/lib/fabricator/cutLengthSemantics.ts`
- `src/lib/fabricator/barPackAccounting.ts`
- `src/lib/fabricator/kerf*` / kerf accounting modules
- `src/lib/fabricator/DualOutputGenerator.ts`
- `src/lib/fabricator/ConstraintEngine*.ts`
- `src/lib/fabricator/hardener/`
- `src/lib/fabricator/bom/workshopBOMRules.ts`
- `src/lib/fabricator/production/machineExportPreflight.ts`

### Authority / truth / gate

- `src/core/authority/`
- `src/lib/ydt/IntelligenceGate.ts`
- `src/lib/ydt/YDTEnforcementService.ts`
- `realityos_core/`

### Drafting Tier-0 constitutional surface (CI-scanned)

- `src/components/fabricator/drafting/`
- `src/components/fabricator/EngineeringBay.tsx`

### Evidence corpora (preserve; do not “fix” history)

- `docs/audits/FP-024*`
- `src/tests/fabricator/*Golden*`
- `src/tests/fabricator/*Parity*`
- `src/tests/fabricator/kerfAccountingInvariant.test.ts`
- `src/tests/fabricator/fp024c13GoldenReplay.test.ts`

## Fail-closed expectations

- Prefer system stop / explicit **Blocked** over speculative manufacturing acceptance.
- Export and production release require existing preflight/gates to pass — skills do not replace them.
- Do not install external agent skills or run unreviewed skill scripts during AES work unless separately approved.

## Relevant verification gates (invoke as evidence, do not invent)

- `npm run test:constitutional:deterministic`
- `npm run test:constitutional:ml-scan`
- `npm run validate:constitutional`
- `npx vitest run src/tests/fabricator/fp024c13GoldenReplay.test.ts`
- `npx vitest run src/lib/fabricator/production/machineExportPreflight.gate.test.ts`
- `npm run benchmark:workshop-scale` (CI release-gate context)
- `.github/workflows/release-gate.yml` job set
