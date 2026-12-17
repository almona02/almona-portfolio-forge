---
name: almona-evidence-release
description: >-
  ALMONA evidence and release discipline for engineering agents. Use when
  recording baselines, isolating dirty worktrees, selecting CI/test gates,
  capturing verification evidence, or when anyone claims production-ready,
  verified, merged, or deployed. Blocks unsupported readiness claims and
  external skill installation during bounded AES work.
---

# ALMONA evidence release

Procedural guidance only. Release Gate and other CI workflows remain authoritative.

## Activation

Use for any verification, ship, gate, baseline, worktree, or readiness discussion.

## Required shared references

1. `.agents/references/evidence-template.md`
2. `.agents/references/authority-map.md`
3. `.agents/references/terminology.md` when status language collides with tier language

## Baseline SHA recording

Always record:

- Full git SHA
- Branch name
- Worktree path
- Whether the tree is dirty

Example commands: `git rev-parse HEAD`, `git status --porcelain=v1`, `git rev-parse --abbrev-ref HEAD`.

## Dirty-tree isolation

- Do not stash, reset, clean, or overwrite unrelated work.
- If the primary tree is dirty with out-of-scope changes, use an isolated worktree/branch for the approved scope (as in AES-002).
- Never claim verification for files that were not part of the bounded change set.

## Bounded change classification

List in-scope paths explicitly. Out-of-scope modifications (other features, OBS work, secrets, binaries) must remain untouched and unclaimed.

## Gate selection (existing controls)

Prefer existing scripts/workflows; do not invent substitute greenness:

| Intent | Existing control |
| --- | --- |
| Release package | `.github/workflows/release-gate.yml` / local equivalents: lint, `npm run type-check`, `npm run test`, golden replay, workshop budgets, build |
| Constitutional | `npm run validate:constitutional`, `test:constitutional:*`, constitutional workflows |
| Secrets | `npm run security:gate1` |
| E2E | `npm run test:e2e` / fabricator e2e workflows |
| Type semantics | `docs/ci/README.md` — baseline-delta ≠ type-clean |

## Status vocabulary (mandatory)

| Term | Allowed only when |
| --- | --- |
| implemented | Artifacts exist in the named worktree/branch |
| verified | Named commands/gates passed for the claimed SHA and scope |
| blocked | Conflict, missing approval, or failed/unrun required evidence |
| merged | On integration branch after review (**Assumption** until `git` proves it) |
| deployed | Named environment + deploy evidence |

## Prohibitions

- Unsupported “production ready” / “fully compliant” claims
- Automatic commit, push, PR, merge, or deploy unless the human explicitly ordered that action in-session
- External skill installation or unreviewed script execution during AES-bounded work
- Treating chat narrative as verification

## Permitted scope

- Structure evidence records
- Choose gates
- Refuse over-claims
- Document **Blocked** reasons clearly

## Stop conditions

Stop claiming progress when evidence is missing, the tree is the wrong isolation boundary, or gates were not run for the claimed SHA.

## Required evidence

Use `.agents/references/evidence-template.md`. Every release-oriented answer must include classification labels and the distinction between implemented vs verified vs merged vs deployed.
