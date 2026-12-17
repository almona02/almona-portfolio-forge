# AES-005 / AES-005R — Muse Spark Independent Validation Packet

| Field | Value |
| --- | --- |
| Packet ID | AES-005-MUSE (rev AES-005R) |
| Prepared by | Cursor (execution agent) — **not** the validator |
| Date (UTC) | 2026-12-14T22:10:58Z |
| Assessments | `AES-005-foundation-validation-and-competitive-capability-assessment.md` · **`AES-005R-foundation-remediation.md` (corrective)** |
| Baseline SHA | `3ba8055ffbde598bc06d0fe07f3cf5541fa15793` |
| Worktree | `C:\projects\almona-aes-002` |
| Branch | `engineering/aes-002-native-foundation` |
| Evidence manifest | `.artifacts/aes-005r/evidence-manifest-20261214.txt` |

**Validator role:** Challenge Cursor. Prefer independent repo inspection before reading Cursor conclusions. Missing access → **UNVERIFIED**. Do not grant production authorization.

---

## A. Corrected discovery status (AES-005R)

| Topic | AES-005 (superseded wording) | AES-005R correction |
| --- | --- | --- |
| Customize → Skills “User 0” | FAIL / Contradicted | **INCONCLUSIVE** — scope selector likely user-only; workspace folder not proven checked |
| Agent `available_skills` for `.agents/skills` + three `almona-*` | Partially Verified | **Verified** (parent session + fresh subagent probe) |
| Frontmatter name = folder | — | **Verified** |
| Slash `/almona-*` | UNVERIFIED | **UNVERIFIED** · Pending human (§2.6 AES-005R) |
| Auto-activation | UNVERIFIED | **UNVERIFIED** |
| Foundation for new AES skill files | BLOCKED | **Still BLOCKED** until scoped UI+slash pass or owner waiver |
| Product implementation under AES-005R | — | **Blocked** (explicit) |

**Forum evidence:** [Customize workspace skills not displayed](https://forum.cursor.com/t/cursor-ide-customize-skills-rules-command-in-workspace-not-displayed/169695) — staff: Customize defaults to user-level; check workspace in scope selector; agents may still use workspace skills.

**Docs:** [Agent skills](https://cursor.com/docs/skills) — project roots include `.agents/skills/`.

---

## B. Immutable baseline

```text
git rev-parse HEAD
# 3ba8055ffbde598bc06d0fe07f3cf5541fa15793

git status --porcelain=v1
# ?? .agents/
# ?? docs/engineering/
# (evidence under .artifacts/ may appear if not ignored from status view)

git rev-parse --show-toplevel
# C:/projects/almona-aes-002
```

No application source modifications. No commits/pushes.

---

## C. Claims for adversarial review

| Claim ID | Cursor conclusion | Attack | Status Cursor asserts |
| --- | --- | --- | --- |
| R-001 | Skill content hashes unchanged vs AES-002 | Re-hash §D | Verified |
| R-002 | Customize FAIL was overbroad | Reproduce with workspace scope checked | INCONCLUSIVE pending human |
| R-003 | Agent registration of three skills works | New Agent session; inspect available_skills / skill use | Verified (this environment) |
| R-004 | Shared `terminology.md` loads; Tier-3 = Protected Determinism | Fresh agent ask | Verified in subagent probe |
| R-005 | Slash invoke pending human | Owner runs AES-005R §2.6 | UNVERIFIED |
| R-006 | Fabricator priority order amended sync-first | Compare AES-005 §7 vs AES-005R §4 | Proposed correction |
| R-007 | FP-QS-001 SOT is WindowUnit/Grid + qc_revision; CEM not BOM SOT | Read types + workflowStore + OptimizationPage | Verified inventory |
| R-008 | Wave-1 manufacturingAuthority unavailable fail-closes production cuts | `approvedWave1Systems.ts` + OptimizationPage | Verified |
| R-009 | No product implementation performed under AES-005R | git diff / status | Verified |
| R-010 | AES-005 planning still useful; discovery absolute FAIL withdrawn | Read AES-005R §1–2 | Meta |

---

## D. Reproduce hashes

```bash
cd /c/projects/almona-aes-002
sha256sum .agents/skills/almona-constitutional-governance/SKILL.md
# 051932bfa131c0f627992c2c882fdadfb78d9a410c9e7cc535e09979eff1cb25
sha256sum .agents/skills/almona-deterministic-execution/SKILL.md
# d871eb78a3dd26af82fd112f921b1139f7bbd320cb83cd4feb45204f801d4e67
sha256sum .agents/skills/almona-evidence-release/SKILL.md
# fa98739409a50270527e74072e0b0a5e9e8c72edcff474aef1ade9661cf1abca
sha256sum .agents/manifest.yaml
# a3042db988c406f74de0b0f318f953becad639d5905e46491b3b5cfc0b900731
# Full tree: .artifacts/aes-005r/evidence-manifest-20261214.txt
```

---

## E. Revised Fabricator priorities (AES-005R)

1. Canonical design synchronization  
2. Profile Studio and System Studio engineering contracts  
3. Accurate profile-driven 3D assembly  
4. DXF profile extraction  
5. Parametric window/door template primitives  
6. Desktop-class CAD interaction  
7. CNC verification  
8. ERP and BIM interoperability  

---

## F. Proposed first qualification slice

**FP-QS-001** — Template → WindowUnit/Grid → system pack → 2D → 3D → BOM → cuts → quote.

Tests QS-T01…T08: revision propagation, profile orientation, stable IDs, 2D/3D dimensions, assembly relations, stale invalidation, save/reopen, fail-closed unavailable authority.

**Design only** under AES-005R. No formula or authority-flag changes.

---

## G. Exact unresolved blockers

1. Human scoped Customize + slash checklist (AES-005R §2.6)  
2. Auto-activation isolation  
3. Wave-1 authority unavailable (expected manufacturing fail-closed)  
4. Dual Cursor installs  
5. No product implementation authorization  
6. External license risks if Open Frame Studio / AGPL reused  

---

## H. Suggested Muse overall recommendation vocabulary

Use: **PASS | CONDITIONAL PASS | FAIL | BLOCKED**.

Cursor’s own posture: remediation **CONDITIONAL GO**; product coding **Blocked**; discovery Customize **INCONCLUSIVE**; agent skill registration **Verified**.

A numerical score must not override a mandatory failed safety/manufacturing gate.

---

## I. Secrets

No credentials, `.env`, or customer data included.
