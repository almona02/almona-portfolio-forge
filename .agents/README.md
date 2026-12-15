# ALMONA Engineering Skills (AES)

Development-time engineering infrastructure that preserves ALMONA institutional knowledge independently of any particular AI model, IDE, or agent product.

**Not** product runtime infrastructure. Skills do not execute inside manufacturing, ledger, or Tier-3 deterministic paths.

## Authority model

1. **Constitutional documents and verified engineering contracts remain supreme.** Skills cannot override them.
2. **Skills are procedural guidance**, not security enforcement.
3. **Mandatory governance must not depend on discretionary skill activation.** CI, database constraints, authorization controls, and tests remain the authoritative enforcement mechanisms.
4. **Do not duplicate** complete constitutional texts inside skills; cite paths and sections.
5. **AI-assisted development and testing are allowed** when working on code that *implements* deterministic execution — provided agents do not introduce AI *into* protected deterministic runtime execution, and do not change manufacturing formulas without explicit human approval and parity evidence.

## Canonical location

| Path | Role |
| --- | --- |
| `.agents/skills/*/SKILL.md` | **Only** discoverable skills |
| `.agents/references/` | Shared references — **not** skills; load on demand from skill instructions |
| `.agents/manifest.yaml` | Provenance, ownership, trust classification |
| `.agents/README.md` | This trust model |

Do **not** create duplicate `.cursor/skills/` trees or symlinks for AES. Cursor may also discover `.cursor/skills/`; ALMONA keeps a single canonical source under `.agents/skills/` to remain portable and version-controlled (`.cursor/` is gitignored in this repository).

## Load order (when skills apply)

1. Read `.agents/references/terminology.md` if tier or UX labels appear.
2. Apply the domain skill that matches the task.
3. For any claim of readiness, release, or manufacturing acceptance, apply `almona-evidence-release`.
4. Label every material statement as **Verified**, **Assumption**, **Proposed**, or **Blocked**.

## P0 skills (AES-002)

| Skill | Use when |
| --- | --- |
| `almona-constitutional-governance` | Authority, AICS tiers, truth domains, conflict detection, approval boundaries |
| `almona-deterministic-execution` | Manufacturing formulas, parity, IntelligenceGate Tier-3, export/CNC determinism |
| `almona-evidence-release` | Baselines, dirty trees, gates, evidence, readiness language |

## Maintenance

See `manifest.yaml` for owners, review requirements, and last-reviewed commit. Changes to skills require human review; they are engineering contracts, not personal editor preferences.
