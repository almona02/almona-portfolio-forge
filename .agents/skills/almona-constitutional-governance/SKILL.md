---
name: almona-constitutional-governance
description: >-
  ALMONA constitutional governance for engineering agents. Use when classifying
  authority, resolving AICS vs UX tier terminology, selecting applicable
  constitutional documents, detecting document conflicts, deciding human-approval
  boundaries, or scoping work across truth domains. Activate for AICS-001,
  RealityOS, IntelligenceGate, canonical truth, governance audits, or any claim
  that intelligence is authoritative. Do not use as a substitute for CI or DB
  enforcement.
---

# ALMONA constitutional governance

Procedural guidance only. Does **not** override AICS-001, RealityOS Constitution, or verified engineering contracts. Does **not** replace CI, RLS, authorization, or tests.

## Activation

Use when the task involves authority hierarchy, constitutional docs, tier labels, truth domains, approval gates, or conflicting instructions.

## Required shared references

Read before deciding:

1. `.agents/references/terminology.md`
2. `.agents/references/authority-map.md`
3. `.agents/references/evidence-template.md` (when producing a verdict)

## Authority hierarchy (summary)

1. AICS-001 → `docs/AICS-001_ALMONA_INDUSTRIAL_COMPUTING_SPECIFICATION.md`
2. RealityOS Constitution → `docs/architecture/REALITYOS_CONSTITUTION.md`
3. Service ticketing constitution → `docs/constitutional/service_system/`
4. Living engineering overview → `docs/INSTITUTIONAL_OVERVIEW.md`
5. Layout/retention policy → `docs/PROJECT_LAYOUT.md`
6. This skill / other AES skills → procedural only

If two authoritative sources disagree on a material point: **stop the affected implementation**, record the conflict with paths, and escalate (**Blocked**). Do not silently edit constitutional documents to “fix” the conflict.

## Correct AICS tier terminology

| AICS tier | Meaning |
| --- | --- |
| Tier 1 | Strategic gate — YDT mandatory |
| Tier 2 | Collaborative intelligence |
| Tier 3 | **Protected Determinism** — no adaptive intelligence in the deterministic runtime path |

Never call UX Expert Canvas “AICS Tier 3”. Prefer “UX Expert Canvas” for `docs/architecture/TIERED_SYSTEM_ARCHITECTURE.md` labels.

## Canonical truth domains

Point to `src/core/authority/canonical_truth/` and AICS-001 Section 6 materials. Preserve explicitness, immutability, referential integrity, temporal awareness, and human readability. Do not invent a parallel truth store.

## Scope classification

Classify the request before acting:

| Scope | Examples | Agent stance |
| --- | --- | --- |
| Constitutional / authority | Gate, truth, RealityOS ledger rules | Cite authority; fail closed |
| Manufacturing determinism | Formulas, parity, export preflight | Hand off to `almona-deterministic-execution` |
| Advisory intelligence | YDT suggestions, docs, UX copy | Allowed if subordinate to envelopes |
| DevOps / evidence | Gates, SHA, dirty tree | Hand off to `almona-evidence-release` |
| Local harness only | `AGENTS.local.md` | Non-constitutional; do not elevate over `AGENTS.md` / AICS |

## Human approval boundaries

Require explicit human approval before:

- Changing manufacturing formulas or parity oracles
- Broadening secrets, `service_role`, or production data access
- Installing external agent skills or running unreviewed skill scripts
- Declaring production readiness or constitutional compliance globally
- Editing AICS-001 / RealityOS / service constitution texts

## Permitted scope

- Explain and apply existing authority
- Detect conflicts and escalate
- Point to enforcement mechanisms without claiming the skill enforces them

## Stop conditions

Stop and escalate when:

- Tier terminology is ambiguous and would change a runtime decision
- A skill instruction conflicts with AICS-001 or RealityOS
- The user asks the skill to “override CI” or “skip gates”
- Mandatory control would depend only on this skill being activated

## Required evidence

Every material answer must label statements **Verified / Assumption / Proposed / Blocked** and cite repository paths. For readiness language, also apply `almona-evidence-release`.
