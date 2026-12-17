# AES-005R — Foundation Remediation and Product Priority Correction

| Field             | Value                                                                |
| ----------------- | -------------------------------------------------------------------- |
| Document ID       | AES-005R                                                             |
| Status            | **REMEDIATION ASSESSMENT ONLY** — no product implementation          |
| Date (UTC)Q       | 2026-12-14T22:10:58Z                                                 |
| Parent            | AES-005 (conditionally accepted as planning assessment)              |
| Workspace         | `C:\projects\almona-aes-002`                                         |
| Branch            | `engineering/aes-002-native-foundation`                              |
| Baseline SHA      | `3ba8055ffbde598bc06d0fe07f3cf5541fa15793`                           |
| Evidence manifest | `.artifacts/aes-005r/evidence-manifest-20261214.txt`                 |
| Muse packet       | `docs/engineering/AES-005-muse-spark-validation-packet.md` (updated) |

**Labels:** **Verified** · **Assumption** · **Proposed** · **UNVERIFIED** · **INCONCLUSIVE** · **Blocked** · **Pending human**

**STATUS: PENDING INDEPENDENT VALIDATION**

---

## 1. Executive decision

### **CONDITIONAL GO** (remediation + priority correction)

| Decision | Detail |
| --- | --- |
| AES-005 planning assessment | **Conditionally accepted** |
| Customize → Skills “discovery failure” (AES-005 C-002 / §2.3 FAIL) | **Challenged** → reclassified **INCONCLUSIVE** pending correctly scoped UI test |
| Product implementation under this authorization | **Not begun** · **Blocked** |
| AES skill SKILL.md expansion | Still **Blocked** until scoped discovery gates completed |
| Fabricator priority sequence in AES-005 | **Amended** per Phase C (sync-first) |

**Why AES-005 overreached:** The Customize observation that “User skills = 0” did **not** prove project skills are undiscoverable. Cursor staff guidance states Customize defaults to **user-level** scope and may omit workspace folders until the scope selector includes them ([forum thread](https://forum.cursor.com/t/cursor-ide-customize-skills-rules-command-in-workspace-not-displayed/169695)). Agent-side injection of `.agents/skills` was already observed and is reconfirmed in a fresh subagent this session.

---

## 2. Phase A — Skill discovery diagnosis

### 2.1 Environment (Verified)

| Item | Value |
| --- | --- |
| Agent execution root | `C:\projects\almona-aes-002` (re-affirmed via `move_agent_to_root`) |
| Git toplevel | `C:/projects/almona-aes-002` |
| Branch / HEAD | `engineering/aes-002-native-foundation` / `3ba8055ffbde598bc06d0fe07f3cf5541fa15793` |
| Working tree | Untracked `.agents/` + `docs/engineering/` (+ `.artifacts/` evidence) |
| Cursor Program Files | **3.28.7** |
| Cursor Local Programs | **3.24.12** (secondary install; do not reinstall) |
| Project skills path | `.agents/skills/*/SKILL.md` (canonical; no `.cursor/skills` duplicate — by AES policy) |
| Cloud Sync Skills | Left **OFF** (no change) |

### 2.2 Forum / docs findings (Verified)

| Source                                                   | Finding                                                                                                                                                                                         |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Forum 169695 (staff reply)                               | Customize opens filtered to **user-level** items; workspace skills appear after checking the folder in the **scope selector**. Agents can still use workspace skills when Customize omits them. |
| [cursor.com/docs/skills](https://cursor.com/docs/skills) | Project skills load from `.agents/skills/` and `.cursor/skills/`. Manual invoke via `/` in Agent chat.                                                                                          |

### 2.3 Frontmatter and registration (Verified)

| Skill | Folder = `name` | Description present |
| --- | --- | --- |
| `almona-constitutional-governance` | YES | YES |
| `almona-deterministic-execution` | YES | YES |
| `almona-evidence-release` | YES | YES |

Skill content SHA-256 unchanged vs AES-002 (see §3).

### 2.4 Agent discovery / shared references (Partially Verified)

| Probe | Result | Class |
| --- | --- | --- |
| This Composer session `available_skills` includes `$1=.agents/skills` + three ALMONA skills | Observed | **Verified** |
| Fresh subagent (AES-005R probe) lists same three skills; opens governance skill; loads `terminology.md`; AICS Tier-3 = Protected Determinism | Observed | **Verified** |
| Shared references load on demand from skill instructions | Succeeded in probe | **Verified** |
| Customize → Skills with **workspace folder checked** in scope selector | Not completed with conclusive screenshot this session (focus/UI contention) | **Pending human** · **INCONCLUSIVE** |
| Explicit `/almona-constitutional-governance` (or equivalent) slash invoke | Not executed in a clean Agent chat this session | **Pending human** · **UNVERIFIED** |
| Automatic task-relevant activation without path hint | Skills appear in `available_skills` for matching work; isolated A/B auto-apply not instrumented | **Partially Verified** / **UNVERIFIED** for strict auto-activation |

### 2.5 Corrected discovery matrix (supersedes AES-005 §2.3 FAIL language)

| Gate | AES-005 claim | AES-005R correction |
| --- | --- | --- |
| Content on disk | Implemented | **Verified** (unchanged) |
| Agent prompt / available_skills registration | Partially Verified | **Verified** (this session + fresh subagent) |
| Customize UI lists `almona-*` | FAIL / Contradicted | **INCONCLUSIVE** — prior test likely user-scoped; workspace scope not proven |
| Slash invocation | UNVERIFIED | **UNVERIFIED** · Pending human |
| Auto-activation | UNVERIFIED | **UNVERIFIED** (injection ≠ proven discretionary auto-apply) |
| Foundation acceptance for new AES skills | BLOCKED | **Still BLOCKED** until human scoped Customize + slash checklist passes **or** owner accepts agent-injection evidence as sufficient |

### 2.6 Owner steps — correctly scoped Customize + slash test

Run only on worktree `C:\projects\almona-aes-002` opened as the **primary folder** (File → Open Folder… → that path). Do **not** enable Cloud Sync. Do **not** copy skills to `.cursor/skills` or user home.

1. Confirm status bar / Explorer root is `almona-aes-002` (not only a multi-root parent that hides the folder).
2. Note Cursor Help → About version (expect 3.28.7 if using Program Files install).
3. Open **Customize** → **Skills**.
4. Click the **scope selector** (shows account / folder chips, e.g. `almona +1`).
5. **Check** the workspace folder that maps to `C:\projects\almona-aes-002`.
6. Filter **Skills**. Search `almona`. Record whether these appear:
   - `almona-constitutional-governance`  
   - `almona-deterministic-execution`  
   - `almona-evidence-release`
7. Open a **new Agent** chat (empty context). Type `/` and search `almona`. Invoke one skill. Confirm it attaches to the message.
8. In another new Agent chat, ask only: “What does AICS Tier-3 mean for ALMONA?” — check whether the agent loads `almona-constitutional-governance` / `terminology.md` without being given the path.
9. Return results (pass/fail + screenshots optional) to Muse / owner. Do not change global settings.

Until steps 4–7 complete, Customize discovery remains **INCONCLUSIVE**, not failed.

---

## 3. Phase B — Immutable evidence

### 3.1 Manifest location

`.artifacts/aes-005r/evidence-manifest-20261214.txt` (gitignored scratch; hashes also summarized below).

### 3.2 Baseline

| Field | Value |
| --- | --- |
| SHA | `3ba8055ffbde598bc06d0fe07f3cf5541fa15793` |
| Branch | `engineering/aes-002-native-foundation` |
| Porcelain | `?? .agents/` · `?? docs/engineering/` |
| Models used this remediation | Parent Composer agent; explore/generalPurpose `fast` subagents for inventory/SOT and skill probe |
| Commits / pushes | **None** |

### 3.3 Core skill / reference hashes (Verified)

| Path | SHA-256 |
| --- | --- |
| `.agents/skills/almona-constitutional-governance/SKILL.md` | `051932bfa131c0f627992c2c882fdadfb78d9a410c9e7cc535e09979eff1cb25` |
| `.agents/skills/almona-deterministic-execution/SKILL.md` | `d871eb78a3dd26af82fd112f921b1139f7bbd320cb83cd4feb45204f801d4e67` |
| `.agents/skills/almona-evidence-release/SKILL.md` | `fa98739409a50270527e74072e0b0a5e9e8c72edcff474aef1ade9661cf1abca` |
| `.agents/manifest.yaml` | `a3042db988c406f74de0b0f318f953becad639d5905e46491b3b5cfc0b900731` |
| `.agents/references/terminology.md` | `60b1b94215cb4a9eebdcb00ac2fdfee0af910e5d716ab3adfe81e2c31e2616a9` |
| `.agents/references/authority-map.md` | `bc213f282a3fb5b1a05a6d41c8f195d2c95dd5861e9acfd3ff232eac4f21cb14` |
| AES-005 assessment (pre-amendment file) | `59fcaabeb43d4216ff9b77bda8a6db877983143cba94aef3ee2aa543a98d5b91` |

Full tree hashes: see evidence manifest. AES-005R and Muse packet hashes change after this write — re-hash after finalization if required for Muse.

### 3.4 Corrections to unsupported AES-005 language

| AES-005 wording | Correction |
| --- | --- |
| Customize discovery **FAIL** / **Contradicted** | **INCONCLUSIVE** (scope not controlled) |
| “Foundation discovery failed” as absolute | Soften to: UI listing unproven; **agent registration Verified**; slash Pending human |
| Blocking all product work solely on Customize FAIL | Product app slices remain owner-gated separately; AES **skill file** expansion stays blocked until discovery checklist or explicit owner waiver |

AES-005 file is **not rewritten** in place; this AES-005R document is the corrective record.

---

## 4. Phase C — Corrected Fabricator priorities

### 4.1 Amended sequence (owner mandate)

| Rank | Priority | AES-005 prior emphasis | Amendment |
| --- | --- | --- | --- |
| 1 | **Canonical design synchronization** | Was #3 in ranked Fab list | **Elevate to #1** |
| 2 | **Profile Studio and System Studio engineering contracts** | Combined with DXF as #1 | Split: contracts **before** DXF tooling polish |
| 3 | **Accurate profile-driven 3D assembly** | Nested under desktop/3D | Explicit #3 — profile cross-section → assembly, not mesh-as-truth |
| 4 | DXF profile extraction | Was #1–2 | Demote after sync + studio contracts |
| 5 | Parametric window/door template primitives | Mid | Keep; after SOT sync |
| 6 | Desktop-class CAD interaction | Mid | After geometry truth stable |
| 7 | CNC verification | Later | Unchanged relative late |
| 8 | ERP and BIM interoperability | Last | Unchanged |

### 4.2 AES-005 amendments required

| AES-005 section | Required change |
| --- | --- |
| §7 ranked opportunities | Reorder to match §4.1 |
| §12 Wave 1 (30-day) | Lead with sync audit + Profile/System Studio contracts; DXF second |
| Within-Fabricator 25% Profile/DXF allocation | Re-split: sync + studio contracts ≥ DXF in near term |
| Strategic roadmap pointer | Follow AES-005R order |

**No new subsystems assumed.** Reuse: `WindowUnit`/`WindowGrid`, `workflowStore` invalidation, Profile Studio, `draftingToWindowUnit`, BOM/opt/quote pipelines, manufacturing authority fail-closed path.

---

## 5. Phase D — First product qualification slice (design only)

### 5.1 Representative workflow

**Slice ID:** `FP-QS-001` — Fixed / Egyptian-preset single opening (or simple two-sash) using an **existing** system pack path.

**Trace:** Template → canonical geometry → profile system → 2D → 3D → BOM → cuts → quotation.

### 5.2 Source of truth per stage (Verified inventory)

| Stage              | Authoritative SOT                                                        | Notes                                                         |
| ------------------ | ------------------------------------------------------------------------ | ------------------------------------------------------------- |
| Template           | Preset / Egyptian template id → seeds `WindowGrid`                       | Manual grid edit unbinds `activeTemplateId`                   |
| Canonical geometry | `WindowUnit` **+** `WindowGrid` persisted `positions_v2` / `qc_revision` | CEM is wizard↔drafting bridge — **not** BOM/opt/quote SOT     |
| Profile system     | `systemPackId` + resolved profiles; Wave-1 authority **unavailable**     | Profile Studio custom packs ≠ manufacturing authority         |
| 2D                 | Drafting engine session until save; then grid on pose                    | Unsaved canvas ≠ ledger                                       |
| 3D                 | Read model from `draftingToWindowUnit` / generators                      | Tier-0 preview; must not invent components on `design_edited` |
| BOM                | From saved pose identity + pack + components                             | Store clears BOM on upstream edit                             |
| Cuts               | Optimization requires **resolved manufacturing authority**               | Production fail-closes if authority unavailable               |
| Quotation          | Bound to `projectId` + `positionId` + `revision`                         | Cleared when design/opt invalidated                           |

Identity tuple: `{ ownerUserId, projectId, positionId, source: 'v2', revision }` with `revision` ↔ `qc_revision`.

### 5.3 Required tests (Proposed — not implemented here)

| Test ID | Proves | Approach |
| --- | --- | --- |
| QS-T01 | Revision propagation | Change overall size → expect `qc_revision` bump; BOM/opt/quote cleared or regenerated with new revision |
| QS-T02 | Profile cross-section orientation | Known pack profiles: mitre/orientation invariants vs fixture; 3D extrusion matches role/datum |
| QS-T03 | Stable element IDs | Cell/component ids stable across reopen for unchanged geometry; no silent renumber on hydrate |
| QS-T04 | Consistent 2D/3D dimensions | Same overall W/H (and sash openings) in drafting bounds vs 3D binding; prefer authority overall size when bound |
| QS-T05 | Assembly relationships | Frame/sash/mullion parentage matches grid; exploded/highlight crosswalk 2D↔3D selection if present |
| QS-T06 | Stale-output invalidation | After edit, prior BOM/opt/quote must not remain “current” (`downstreamFrom` / identity mismatch) |
| QS-T07 | Save/reopen reproducibility | Persist → cold hydrate → equal geometry hash / component set within tol |
| QS-T08 | Fail-closed unavailable authority | Wave-1 or missing authority: production optimization **must** error; simulation must not write manufacturing evidence |

**Explicit non-goals for FP-QS-001:** changing formulas, flipping `manufacturingAuthorityStatus`, new CNC posts, ERP/BIM, new skill installs.

### 5.4 Acceptance for a future implementation authorization

FP-QS-001 may be implemented only after separate owner approval. Pass = QS-T01…T08 green on named SHA with fixture hashes; Wave-1 authority remains unavailable unless separately approved.

---

## 6. Phase E — Independent validator handoff summary

Muse packet updated with:

- Discovery status → **INCONCLUSIVE** (Customize) + **Verified** agent registration  
- Evidence manifest path + hashes  
- Revised Fabricator priority order  
- FP-QS-001 qualification slice  
- Blockers list below

### Exact unresolved blockers

| ID | Blocker | Severity |
| --- | --- | --- |
| B1 | Human scoped Customize + slash checklist incomplete | P0 discovery |
| B2 | Auto-activation not isolated | P1 |
| B3 | Wave-1 manufacturing authority unavailable (by design) — limits cuts stage of FP-QS-001 to fail-closed / simulation-only | P0 mfg (expected) |
| B4 | Dual Cursor installs (3.28.7 vs 3.24.12) | P2 ops |
| B5 | Product implementation not authorized under AES-005R | P0 process |
| B6 | Open Frame Studio license conflict (carried; not remediated here) | P1 legal if reuse attempted |

---

## 7. Restrictions confirmation

No dependency installs · no application implementation · no DB changes · no deployment · no commits/merges · no MCP expansion · no cloud skill sync · no skill duplication/symlinks · no formula or authorization-flag changes.

---

## 8. Recommendation

| Question | Answer |
| --- | --- |
| Accept AES-005R remediation? | **CONDITIONAL GO** for planning corrections |
| Treat Customize as failed discovery? | **No** — **INCONCLUSIVE** until scoped test |
| Start product coding now? | **No** |
| Next owner action | Run §2.6 checklist; send results + this doc to Muse Spark |
| Next engineering authorization (separate) | FP-QS-001 sync-first slice after Muse + owner |

**STATUS: PENDING INDEPENDENT VALIDATION**
