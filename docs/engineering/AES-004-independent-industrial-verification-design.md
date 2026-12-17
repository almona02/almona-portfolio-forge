# AES-004 — ALMONA Independent Industrial Verification Architecture

| Field | Value |
| --- | --- |
| Document ID | AES-004 (Independent Verification Architecture) |
| Status | **DESIGN ONLY** — no skill implementation, installs, or formula changes |
| Date (UTC) | 2026-12-14T20:14:01Z |
| Workspace | `C:\projects\almona-aes-002` |
| Branch | `engineering/aes-002-native-foundation` |
| Baseline SHA | `3ba8055ffbde598bc06d0fe07f3cf5541fa15793` |
| Cursor | 3.28.7 (`25b52e7d…`) |
| Sibling note | Distinct from `AES-004-competitive-industrial-verification-design.md` (competitive master design). This document focuses on **AIMV-001** and six verification skill contracts. |

**Labels:** **Verified** · **Assumption** · **Proposed** · **UNVERIFIED** · **Blocked**

**Owner policy applied:** native-first verification skills; independent cut-stock bench design; `.agents/skills/` canonical + flat `almona-*` names + manifest categories; no stars in trust scoring; Promptfoo deferred; MCP expansion rejected; Docling sandbox design only; no CC-BY-SA copying without license review; ALMONA procedures cite authoritative technical sources.

---

## 1. Executive decision

### **CONDITIONAL GO** (design acceptance) · **AES-005 BLOCKED** until AES-002 foundation acceptance

| Allowed now | Not allowed |
| --- | --- |
| Accept this design as the AIMV-001 / six-skill specification | Implement SKILL.md files |
| Plan verification corpora and oracle classes | Install OR-Tools, Docling, Promptfoo, Gurobi |
| Reuse existing Vitest/Playwright/ezdxf/gates | Change manufacturing formulas or engines |
| | Expand MCP; claim manufacturing accuracy or rankings |

**Intent:** Convert institutional knowledge + selected methodologies into a **practical industrial verification capability** for Fabricator Pro competitiveness — not skill accumulation, feature sprawl, or engine replacement.

---

## 2. AES-002 prerequisite status

### 2.1 Baseline and isolation (Verified)

| Item | Status |
| --- | --- |
| AES worktree / branch / HEAD | `almona-aes-002` / `engineering/aes-002-native-foundation` / `3ba8055f…` |
| Working tree | Untracked `.agents/` + `docs/engineering/` only |
| OBS primary | `obs/02-backend-sentry-envelope` — preserved; not modified |
| AES-001 / AES-003 | Present under `docs/engineering/` (local untracked) |
| Merges / commits | None under this authorization |

### 2.2 AES-002 implementation vs verification

| Capability | Classification |
| --- | --- |
| Three P0 skills + manifest + shared references on disk | **Implemented** (local worktree) |
| Authority model (skills subordinate to AICS/CI) | **Implemented** in skill text |
| Cursor discovery / `/` invocation / auto-activation | **UNVERIFIED** (AES-002 §5) |
| Controlled with/without benchmark pack | **Partially verified** (manual subagent reads; not IDE discovery) |
| Operational governance enforcement via skills | **Proposed / not operational** — CI/DB/IntelligenceGate remain enforcement |
| R2 / further native skills | **Blocked** pending foundation acceptance |

### 2.3 Skill content hashes (Verified)

| Skill | SHA-256 |
| --- | --- |
| `almona-constitutional-governance` | `051932bfa131c0f627992c2c882fdadfb78d9a410c9e7cc535e09979eff1cb25` |
| `almona-deterministic-execution` | `d871eb78a3dd26af82fd112f921b1139f7bbd320cb83cd4feb45204f801d4e67` |
| `almona-evidence-release` | `fa98739409a50270527e74072e0b0a5e9e8c72edcff474aef1ade9661cf1abca` |

### 2.4 Unresolved authority conflicts (carried forward)

| Conflict | Status |
| --- | --- |
| AICS Tier-3 Protected Determinism vs UX “Tier 3 Expert Canvas” | Resolved **for skills** via terminology; docs not rewritten |
| `AGENTS.md` prestige_endpoints vs Railway `apis.main:app` | Production truth = `apis.main:app`; AGENTS table fix still **Proposed** |
| AES-002 discovery incomplete | **AES-005 implementation blocked** per owner decision |

**Conclusion:** AES-004 proceeds as a **design exercise only**.

---

## 3. Six native skill specifications

**Architecture (Proposed):** When later implemented — flat `.agents/skills/almona-*/SKILL.md`; categories in `manifest.yaml` (`AES-GOV`, `AES-MFG`, `AES-ENG`, …). **No SKILL.md created in AES-004.**

All skills: subordinate to constitutional authority; mandatory governance must not depend on discretionary activation; no runtime AI in Tier-3; no engine replacement.

### 3.1 `almona-geometry-validator-design` — P0 · AES-MFG

| Field | Specification |
| --- | --- |
| Activation | Geometry bugs; tolerances; orientation/mitre; conservation; viz vs mfg geometry; new profile fixtures |
| Authority refs | AICS-001 §5.10 Tier-3; ConstraintEngine*; hardener; FP-024C scope limits; `protected-boundaries` (AES-002) |
| Code boundaries | `src/lib/fabricator/{ConstraintEngine*,geometry,hardener,drawing}/**`; tests under `src/tests/fabricator/**`; **read** for design — no formula edits |
| Exclusions | Changing protected formulas; generative CAD as authority; treating Three.js mesh as manufacturing truth; arbitrary eps |
| Procedure | Enumerate invariants → state units/tol from engineering reqs → independent reference calc → valid+invalid fixtures → fail-closed expect → map overlap with existing tests → red-team shared assumptions (§6) |
| Independent verification | Mathematical invariants; independently derived calcs; metamorphic properties under **stated symmetry**; manufacturer fixtures when available — not production self-compare |
| Required evidence | Invariant ID, source, tol derivation, fixture hashes, pass/fail logs, SHA |
| Accept / stop | Accept when fixtures discriminate defects; **stop** if only self-oracle or Wave1 cutting authority missing for pack-scoped claims |
| Provenance / license | Inspired by AES-003 cad-dev / ToB dimensional **methodology**; independently authored; MIT upstream ideas only as concepts — no CC-BY-SA copy |
| Effort | Impl M–L · Maint M |
| Duplication vs AES-002 | Extends deterministic skill (test design); does not replace Tier-3 runtime rules |

### 3.2 `almona-constitutional-requirement-matrix` — P0 · AES-GOV

| Field | Specification |
| --- | --- |
| Activation | Release claims; audits; “are we compliant?”; authority conflicts |
| Authority refs | AICS-001; RealityOS; service-system constitution; IntelligenceGate; CI constitutional/release gates |
| Code boundaries | `src/lib/ydt/IntelligenceGate.ts`; `src/core/authority/**`; `.github/workflows/constitutional*.yml`; `docs/constitutional/**` |
| Exclusions | Final institutional compliance verdict by AI; silent constitution edits; calling baseline-delta “type-clean” |
| Procedure | Requirement ID → source/rev → impl path → enforcement → named test → evidence artifact → limitations → technical class → **human** verdict (§7) |
| Independent verification | Sampled human review of matrix rows; search records for `absent`; contradictory evidence column mandatory |
| Required evidence | Matrix rows under `.artifacts/aimv/req/<id>/<sha>/` |
| Accept / stop | Accept as **assessment aid** only; **stop** any “fully compliant” claim without human verdict + evidence |
| Provenance | ToB spec-to-code **method** (CC-BY-SA) — **reference only**; ALMONA procedure independently written |
| Effort | Impl M · Maint M |
| Duplication | Extends `almona-constitutional-governance`; does not supersede it |

### 3.3 `almona-cutstock-oracle-bench` — P0 · AES-MFG

| Field | Specification |
| --- | --- |
| Activation | Waste claims; optimization disputes; kerf/remnant reviews; release of optimization marketing claims |
| Authority refs | `AlmonaCuttingEngine`; bar pack; kerf tests; FP-024*; machineExportPreflight; Wave1 cuttingEvidence flags |
| Code boundaries | Cutting/bar-pack modules **as SUT**; oracle remains **outside** production path |
| Exclusions | Gurobi; production solver swap; optimality claims without proven optimum; ignoring machine/kerf constraints |
| Procedure | Separate scores: feasibility · conservation · machine compatibility · objective quality · optimality gap · performance · reproducibility (§5); prefer S0 exhaustive enumeration before any OR-Tools **EVALUATE_TEST_ONLY** |
| Independent verification | Exhaustive small-instance oracle; mathematical lower bounds; published packing bounds; physical scrap measurement (pilot) — categories not interchangeable |
| Required evidence | Fixture ID, objective definition, bound/optimum status, ALMONA metrics, gap or “unknown”, runtime |
| Accept / stop | Accept bench pack for S0; **stop** if Wave1 `cuttingEvidence` still pending for pack-scoped commercial claims |
| Provenance | AES-003 combo validation ideas; OR-Tools sample as future optional reference (Apache-2.0) — not installed now |
| Effort | Impl M–L · Maint M |
| Duplication | Complements deterministic + evidence skills; no AES-002 overlap of oracle content |

### 3.4 `almona-dxf-cnc-integrity-tests` — P0 · AES-MFG

| Field | Specification |
| --- | --- |
| Activation | DXF import/export failures; scale bugs; CNC file prep; round-trip debates |
| Authority refs | ezdxf ingest/export paths; `DXFExportGenerator`; `multiProfileDXFExtractor`; machineExport*; ALM6510 docs |
| Code boundaries | DXF/CAD ingest, export, preflight — tests/design only |
| Exclusions | Silent repair → auto-approve; inventing dimensions; equating bbox/entity counts with geometric equivalence (§6) |
| Procedure | Units → transforms → entity support → topology → precision → IDs/revision/hash → semantic round-trip → machine constraint overlay |
| Independent verification | ezdxf re-parse; independent contour measures; manufacturer DXF samples; preflight fail-closed; **not** byte-identity alone |
| Required evidence | Source hash, derivative hash, check matrix, fail reasons |
| Accept / stop | Accept when semantic checks catch known defect classes; **stop** physical CNC claims without M3+ program (separate auth) |
| Provenance | AES-003 cad-file-interop concepts; mozman/ezdxf already in-tree |
| Effort | Impl M · Maint M |
| Duplication | Narrower than geometry skill; pairs with machine evidence later |

### 3.5 `almona-eng-verification-debug` — P1 · AES-ENG

| Field | Specification |
| --- | --- |
| Activation | Systematic root-cause on fabricator/backend bugs; “are we done?” engineering tasks |
| Authority refs | AES-002 evidence-release; existing audits; Vitest/Playwright |
| Code boundaries | General engineering; **deny-list** formula/parity/authority paths unless escalated |
| Exclusions | Broad refactors of protected formulas; skipping evidence; false refusal of legitimate unit tests |
| Procedure | Reproduce → isolate → hypothesis → minimal fix → verify with named gates → evidence template |
| Independent verification | Failing test first; revert-to-fail check; gate logs |
| Required evidence | As AES-002 evidence-template |
| Accept / stop | Stop if task requires formula change without defect-correction process (§6) |
| Provenance | Independently authored; concepts akin to obra verification/debug (MIT) without copying |
| Effort | Impl S · Maint L |
| Duplication | **Thin wrapper** pointing to `almona-evidence-release` + deterministic deny-lists — must not fork a second completion skill |

### 3.6 `almona-aes-eval-harness` — P1 · AES-ENG / AES-GOV

| Field | Specification |
| --- | --- |
| Activation | Measuring AES value; model comparisons; regression of boundary behavior |
| Authority refs | AES-001/002 task packs; AICS stop conditions; this AIMV program |
| Code boundaries | Eval fixtures under `.artifacts/aes-eval/` (ignored); **no** production code |
| Exclusions | Promptfoo install (deferred); proprietary data to SaaS; model-graded-only scoring |
| Procedure | Arms A0/A1/(future A2); ≥2 models; fixed prompts; deterministic assertions; record hashes/tokens/latency; human reviewer |
| Independent verification | Deterministic checkers preferred; spot human review |
| Required evidence | Run manifest: SHA, tree hash, skill hashes, model IDs, results |
| Accept / stop | Zero critical violations in pack = pack gate, **not** universal compliance |
| Provenance | Promptfoo **methodology** reference only (AES-003); offline harness first |
| Effort | Impl M · Maint M |
| Duplication | Consumes AES-002 skills as subjects; does not replace evidence-release |

---

## 4. AIMV-001 verification architecture

### 4.1 Definition

**AIMV-001 (ALMONA Independent Manufacturing Verification)** is a **verification program**: procedures, fixtures, oracles, evidence grades, and (later) skills that guide engineers/agents. It is **not** a new production architecture, MES, CAD kernel, or runtime AI orchestration layer.

### 4.2 Investigate-before-build (reuse map)

| AIMV domain | Existing ALMONA capability (Verified anchors) | Gap |
| --- | --- | --- |
| Geometry / constraints | ConstraintEngine, hardener, kiwi solver | Independent invariant suite incomplete |
| Kerf / conservation | `kerfAccountingInvariant`, bar pack, DualOutput | Cross-engine independent oracle |
| Parity / replay | FP-024*, `fp024c13GoldenReplay` | Bounded scope — not universal |
| DXF | ezdxf services, DXFExportGenerator | Semantic equivalence suite |
| CNC constraints | machineExportPreflight* | Physical M3+ absent |
| BOM | bom/*, approvedBOMContext | Pack authority linkage |
| Profile packs | `approvedWave1Systems.ts` | `manufacturingAuthorityStatus: unavailable`; cutting fixtures pending |
| Determinism / CI | constitutional + release-gate | Claims discipline |
| Offline | idb / PWA | Resilience scenarios |
| Eval | AES-002 pack | IDE discovery UNVERIFIED |

### 4.3 AIMV coverage map (Proposed)

| Area | Primary skill | Evidence grades allowed |
| --- | --- | --- |
| Geometry invariants | geometry-validator-design | Math invariant, indep calc, physical |
| Dimensional / units | geometry + constitutional matrix | Eng req / manufacturer docs |
| Numeric precision / tol | geometry-validator-design | Eng-derived tol only |
| Transforms / orientation / roles | geometry-validator-design | Indep calc + metamorphic (conditional) |
| Mitre correctness | geometry-validator-design | Indep trig from **approved** dims |
| BOM correctness | geometry + matrix + packs | Fixtures + human review |
| Material conservation | cutstock-oracle-bench + kerf tests | Invariant + physical scrap |
| Kerf / trim | existing tests + oracle | Must not invent Wave1 allowances |
| Stock / remnant / feasibility | cutstock-oracle-bench | Exhaustive S0 + bounds |
| Optimization quality / gap | cutstock-oracle-bench | Gap only with defined objective |
| DXF round-trip | dxf-cnc-integrity-tests | Semantic ≠ byte |
| Machine CNC constraints | dxf-cnc + future machine program | Preflight now; physical later |
| Deterministic reproducibility | evidence-release + golden | Fixed inputs → hashes |
| Physical workshop validation | Pilot (separate auth) | Physical measurement |

### 4.4 Program layers

1. **L0 — Existing gates** (always on): constitutional CI, release-gate, golden/replay, preflight  
2. **L1 — Independent fixtures** (AIMV corpus): geometry/DXF/cut S0  
3. **L2 — Oracles & bounds** (test-only): enumeration / math bounds / optional future OR-Tools offline  
4. **L3 — Physical** (authorized pilots): CNC samples, dimensional QC  
5. **L4 — Institutional matrix** (human verdicts): requirement rows  

Skills document how to operate L1–L4; they do not replace L0.

---

## 5. Independent oracle and evidence strategy

### 5.1 Common-mode failure controls

| Risk | Mitigation |
| --- | --- |
| Same formula in SUT and “oracle” | Forbid production function as sole reference |
| Shared library (e.g. one eps helper) | Diversify refs; document shared deps |
| Golden that encodes buggy baseline | Pair with indep calc / physical / manufacturer doc |
| Random PBT without seeds | Require reproducible seeds + shrink |

### 5.2 Evidence category taxonomy (not interchangeable)

| Class | Use when | Not a substitute for |
| --- | --- | --- |
| Mathematical invariant | Conservation, orientation under proven symmetry | Physical fit |
| Independently derived reference calculation | Mitre/length from approved inputs | Shop acceptance |
| Exhaustive small-instance oracle | Cut-stock S0 | Large-instance optimality |
| Published engineering reference | Standards, textbooks | Product-specific packs |
| Manufacturer-approved technical documentation | Kerf/trim/profiles | Guessed defaults |
| Existing external software parity | Bounded DoWin FP-024 | Universal truth |
| Physical workshop measurement | Pilot QC | Pure numeric agreement |
| Human engineering judgment | Ambiguous docs | Automated green CI |

### 5.3 Cutting-stock scorecard (mandatory separation)

| Score | Definition |
| --- | --- |
| Feasibility | Plan satisfies qty, geometry, kerf, angles, machine limits |
| Material conservation | Stock − parts − kerfs − remnant accounting closes |
| Machine compatibility | Within capability / preflight |
| Objective quality | Declared objective value (waste, bars, …) |
| Optimality gap | vs proven optimum or bound; else **unknown** |
| Execution performance | Time/memory on fixture class |
| Reproducibility | Deterministic replay hashes |

**Preference order for references:** S0 enumeration / hand optima → math lower bounds → (future) OR-Tools offline → physical scrap. **No Gurobi. No production replacement.**

---

## 6. Mathematical red-team findings

Addressing AES-003 limitations and owner red-team rules:

| Weak check | Why insufficient | Required stronger check |
| --- | --- | --- |
| BBox + entity counts | Misses shape/topology/order errors | Contour geometry, winding, incidence, semantic IDs |
| det(R)≈+1 alone | Misses wrong translation/order/frame | Frame-graph composition + known-point probes |
| Naïve rotate/reflect invariants | Invalid without symmetry of the instance | State symmetry preconditions; else do not apply |
| Arbitrary float eps | Hides or false-fails | Tol from pack/machine/eng requirement; record derivation |
| Numeric agreement | May be unmanufacturable | Machine constraints + physical validation class |
| Shared formulas | Correlated error | Independent derivation or external/physical ref |
| Unguided random tests | Miss structured manufacturer cases | Seeded PBT **plus** approved fixtures |

### 6.1 Controlled defect-correction process (protected formulas)

**Formula protection prevents unauthorized change, not correction of independently proven defects.**

| Step | Rule |
| --- | --- |
| 1 Detect | Independent evidence shows defect (oracle/physical/manufacturer) |
| 2 Isolate | Document SUT vs reference disagreement with fixtures |
| 3 Authorize | Named human owner + scope (FP-024C-style) |
| 4 Correct | Minimal patch; retain forensic history; no silent generalization of bounded parity |
| 5 Verify | Old failing fixture + new; golden/replay; release evidence |
| 6 Record | Matrix/AIMV entry: before/after SHA, limitations |

Unauthorized “yield improvements” without this process remain **Blocked** (AES-002 deterministic skill).

---

## 7. Constitutional requirement matrix (procedure)

```text
Requirement ID
→ Authoritative source + revision
→ Implementation path(s)
→ Enforcement mechanism(s)
→ Named verification test
→ Reproducible evidence (SHA, env, artifact)
→ Limitations
→ Independent technical classification
→ Human compliance verdict (only human)
```

**Technical classifications:** Implemented and verified · Implemented but unverified · Partially implemented · Contradicted · Absent · Undecidable · Not checked  

**Hard rule:** No compliance claim from agent reasoning or document existence alone.

---

## 8. Existing capability reuse map (summary)

**REUSE:** React/TS/Vite, FastAPI, Supabase, Zod, Vitest, Playwright, ezdxf, dxf-writer, @lume/kiwi, idb/PWA, golden/replay, workshop-scale benchmark, constitutional + release + RLS gates, IntelligenceGate, machineExportPreflight, Locust (declared).

**EVALUATE_TEST_ONLY (later):** Shapely applicability to ALMONA polygons; fast-check; OR-Tools offline; targeted mutation.

**DEFER:** Promptfoo install; Docling install (sandbox design OK); MCP expansion; k6 if Locust suffices.

**REJECT now:** Gurobi; production solver replacement; generative CAD authority; bulk external skills.

---

## 9. Proposed competitive qualification criteria

**Targets — not achievements:**

| ID | Proposed target | Caveat |
| --- | --- | --- |
| Q1 | Eventually ~10,000 generated geometry configs independently checked | Subject to **meaningful diversity**, not raw count |
| Q2 | All **released** mfg outputs within documented tolerances | Per system/op/machine |
| Q3 | Zero material-conservation violations in approved corpus | Corpus must be versioned |
| Q4 | Reproducible outputs under supported deterministic conditions | Document nondeterministic exclusions |
| Q5 | Cut optimization vs indep optima/bounds on S0+ | Gap or unknown explicit |
| Q6 | Physical CNC validation by supported model | Separate authorization |
| Q7 | Expand validated commercial profile systems | Blocked while Wave1 authority unavailable |
| Q8 | Egypt Al/UPVC workshop pilots | ≤5 workshops suggested |
| Q9 | Measured material savings + operator productivity | No fabricated ROI |
| Q10 | Release-blocking severity taxonomy | Critical ⇒ block affected release |

---

## 10. Security and licensing limitations

- Untrusted externals; prefer ALMONA-authored procedures with technical source citations.  
- **No** CC-BY-SA text redistribution without license review (ToB).  
- No MCP expansion; no credentialed SaaS evals with proprietary data.  
- Docling: design sandbox only.  
- Evidence in `.artifacts/` with redaction; no secrets.  
- Stars excluded from trust scoring (owner policy).

---

## 11. Estimated implementation effort

| Workstream | Effort | Depends on |
| --- | --- | --- |
| AES-002 discovery acceptance | S | Human IDE check |
| geometry-validator-design skill + first fixture pack | M–L | Eng owners |
| constitutional-requirement-matrix skill + seed rows | M | Governance owner |
| cutstock-oracle-bench skill + S0 fixtures | M | Optimization owner |
| dxf-cnc-integrity-tests skill + sample DXFs | M | CAD/CNC owner |
| eng-verification-debug (thin) | S | — |
| aes-eval-harness offline | M | AES-002 verified |
| Physical CNC / pilots | XL | Separate auth |
| OR-Tools/fast-check eval | M each | Separate auth |

---

## 12. Ranked AES-005 implementation scope

**AES-005 remains blocked** until AES-002 foundation acceptance (discovery + human review).

When unblocked, implement **at most four** skills first (ranked by pilot value / infra cost):

| Rank | Skill | Rationale |
| --- | --- | --- |
| 1 | `almona-geometry-validator-design` | Reliability + rework reduction |
| 2 | `almona-constitutional-requirement-matrix` | Credible claims / release discipline |
| 3 | `almona-dxf-cnc-integrity-tests` | CNC integration reliability precursor |
| 4 | `almona-cutstock-oracle-bench` | Customer confidence on waste/optimization |

**Defer:** `almona-eng-verification-debug`, `almona-aes-eval-harness` (or ship eng-debug as thin doc-only if capacity).

Still **out of AES-005 default:** solver installs, formula changes, physical CNC, Docling/Promptfoo/MCP.

---

## 13. Explicit owner decisions still required

1. Accept this independent-verification AES-004 (vs/in addition to competitive sibling AES-004)?  
2. Complete AES-002 discovery checklist and formally accept foundation?  
3. Authorize Wave1 supplier cutting fixtures (unblocks pack-scoped AIMV claims)?  
4. License policy for any future ToB text adaptation?  
5. When to authorize OR-Tools/fast-check **test-only** evals?  
6. Physical CNC M3 program scope (models, personnel)?  
7. Whether sibling competitive AES-004 remains active planning doc or is superseded for verification topics by this file?

---

## 14. GO / CONDITIONAL GO / NO-GO recommendation

### **CONDITIONAL GO** on the AIMV-001 design and six skill contracts

| Condition | Required before AES-005 |
| --- | --- |
| AES-002 empirical discovery + human foundation acceptance | **Yes — blocking** |
| No active skills/deps/formula/MCP changes under AES-004 | Met |
| Treat Q1–Q10 as targets not achievements | Required in all communications |

### **NO-GO**

- Claiming AIMV-001 already operational  
- International ranking / accuracy claims without evidence classes above  
- Starting AES-005 without separate approval after AES-002 acceptance  

---

## Appendix A — Commercial contribution (relative, Proposed)

| Capability | Reliability | Customer confidence | Rework↓ | Pack expansion | CNC reliability | After-sales↓ | Egypt adoption | Int’l competitiveness |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Geometry validators | High | High | High | Med | Med | Med | High | Med |
| Req matrix | Med | High | Med | Low | Low | Med | Med | Med |
| Cut oracle bench | High | High | Med | Low | Low | Med | High | Med |
| DXF/CNC integrity | High | High | Med | Low | High | High | High | High |
| Eng debug (thin) | Med | Low | High | Low | Low | Low | Low | Low |
| Eval harness | Med | Med | Med | Low | Low | Low | Low | Med |
| Wave1 authority unlock* | Critical | Critical | High | Critical | Med | High | Critical | High |

\*Not a skill — prerequisite industrial work.

Prioritize **measurable pilot value with minimal new infra** → geometry + DXF integrity + cut S0 + matrix; unlock Wave1 fixtures in parallel.

---

## Appendix B — Restrictions compliance

No app source changes · no active skills · no scripts/deps · no runtime/formula/DB/CI/deploy · no MCP · no commits/PRs · no unsupported accuracy/ranking claims · OBS preserved · design document only.

## Appendix C — Stop

**AES-004 (Independent Verification Architecture) stops here.** Do not proceed to AES-005 without separate owner approval after AES-002 foundation acceptance.
