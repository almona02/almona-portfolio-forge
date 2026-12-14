# AES-003 — Advanced Industrial and Institutional Skills Research

| Field | Value |
| --- | --- |
| Document ID | AES-003 |
| Status | Research complete — **no installation / no implementation** |
| Research date (UTC) | 2026-12-14T19:49:58Z |
| Workspace | `C:\projects\almona-aes-002` |
| Branch | `engineering/aes-002-native-foundation` |
| Baseline SHA | `3ba8055ffbde598bc06d0fe07f3cf5541fa15793` |
| Interference | AES-002 artifacts and OBS work left unmodified except adding this document |
| Method | Read-only GitHub API inspection; no clones of untrusted scripts executed; no dependency installs |

**Legend:** **Verified** · **Assumption** · **Proposed** · **UNVERIFIED**

Scoring (0–5):

| Axis | Meaning |
| --- | --- |
| **Strategic relevance** | Fit to ALMONA industrial / institutional priorities |
| **Upstream trust** | Ownership clarity, license clarity, maintenance, supply-chain posture (stars alone do **not** raise trust) |

---

## 1. Executive conclusion

ALMONA’s next AES value is **not** another generic coding-skill pack. The highest leverage is **native, documentation-first skills** that teach agents how to design **independent geometric and optimization tests**, map **AICS requirements → enforcement → evidence**, and run **offline, privacy-preserving AES evaluations** — while keeping manufacturing formulas, Tier-3 runtime, and OBS/AES-002 work untouched.

| Verdict class | Implication |
| --- | --- |
| **ADAPT (native)** | Cad-dev geometry/math/interop/validator patterns; ToB dimensional / fp-check / spec-to-code **methodology**; obra verification/debug; selected Matt/Addy engineering crafts; combo **validation/oracle** ideas (not solvers) |
| **REFERENCE** | Cutting-stock / OR literature skills; Docling as a library class; danielteles catalog; Promptfoo eval patterns |
| **DEFER** | Promptfoo install; pdf-trust MCP stack; Railway skill (credential surface); Expo bulk; Gurobi-centric combo packs as runtime deps |
| **REJECT (default)** | Generative text-to-CAD into manufacturing authority; automatic external skill bundles; replacing DoWin/ALMONA cut engines with external MILP/metaheuristics |

**Overall research recommendation:** **CONDITIONAL GO** to a future **AES-004 design** (owner-approved) for a small set of native AES-MFG / AES-GOV / AES-ENG skills derived from ADAPT candidates. **NO-GO** on installs, scripts, MCP expansion, formula changes, or R2 implementation under this document’s authority.

AES-002 P0 skills (`almona-constitutional-governance`, `almona-deterministic-execution`, `almona-evidence-release`) remain the foundation; AES-003 must not duplicate them.

---

## 2. Verified external candidate inventory

### 2.1 Repository verification (all fifteen)

| # | Repository | HEAD SHA (verified) | License (GitHub) | Stars¹ | Last push | Skill form | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | [cad-dev-skills/cad-dev-skills](https://github.com/cad-dev-skills/cad-dev-skills) | `11c3b9dfaaba39590a02967357173c47b8c33bb4` | MIT | 0 | 2026-06-15 | 15× `skills/*/SKILL.md` | High topical fit; **low** community maturity |
| 2 | [trailofbits/skills](https://github.com/trailofbits/skills) | `c8b882174a4a67ef0ff56ea9eb1f02fd62e764e5` | CC-BY-SA-4.0 | 8819 | 2026-12-10 | Plugin/`SKILL.md` tree | High trust org; copyleft adaptation obligations |
| 3 | [mattpocock/skills](https://github.com/mattpocock/skills) | `665a2d04a818b88e57e5f535f958794134857c25` | MIT | 347098 | 2026-12-14 | `.agents`-style `skills/**/SKILL.md` | Active; **star count anomalous** — do not treat as trust |
| 4 | [obra/superpowers](https://github.com/obra/superpowers) | `522986dabe61efd8bee711a6ffe30df679cf6195` | MIT | 337794 | 2026-12-12 | `skills/*/SKILL.md` | Same star anomaly caution |
| 5 | [earthtojake/text-to-cad](https://github.com/earthtojake/text-to-cad) | `644b13f8a41a7acc72084fa234176a861577904b` | MIT | 28758 | 2026-12-13 | `skills/*/SKILL.md` | Generative CAD product skills |
| 6 | [hajibabaie/combinatorial-optimization-skills](https://github.com/hajibabaie/combinatorial-optimization-skills) | `8b67011dbaa54809a67af6c77c06809bfadc44d1` | MIT | 25 | 2026-06-13 | 76× skills incl. cutting-stock | Heavy **Gurobi** orientation |
| 7 | [promptfoo/promptfoo](https://github.com/promptfoo/promptfoo) | `aa42098f8a669edf8075ca7746f027ad171b7c4a` | MIT | 28389 | 2026-12-14 | Product + `.claude/skills/promptfoo-evals` | Eval framework (deps/network if installed) |
| 8 | [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills) | `57d90c8b288b6d87787e6451f24af6e095ef4488` | MIT | 124745 | 2026-12-03 | `skills/*/SKILL.md` | Mature eng crafts; star anomaly caution |
| 9 | [docling-project/docling](https://github.com/docling-project/docling) | `180f9de72daf20f7c5d04a336f8dc7438d3f6910` | MIT | 71961 | 2026-12-14 | **Library**, not Agent Skills pack | Useful for catalogue ingestion research |
| 10 | [shuji-bonji/pdf-trust-skill](https://github.com/shuji-bonji/pdf-trust-skill) | `2736cba83c3f5926568cabcb593bba9c7d94c742` | MIT | 1 | 2026-12-14 | `skills/pdf-trust/SKILL.md` | Requires **pdf-verify-mcp** family |
| 11 | [CloudAI-X/threejs-skills](https://github.com/CloudAI-X/threejs-skills) | `0e181866f095b5f06d005133876e926515390d95` | MIT | 5245 | 2026-10-19 | 13× threejs skills | Viz/perf; not manufacturing authority |
| 12 | [railwayapp/railway-skills](https://github.com/railwayapp/railway-skills) | `38dc49f8f6dbc5c9fe808be05f6e619001ab6dfc` | MIT | 348 | 2026-12-11 | `plugins/railway/skills/use-railway/` | Official; CLI + MCP + Bash allowlist |
| 13 | [ShayanDarabi/operations-research-skill](https://github.com/ShayanDarabi/operations-research-skill) | `32a4b8e1cadf0ac9a6b596a62672d9090b513080` | MIT | 7 | 2026-06-16 | Packed `operations-research.skill` (**no** `SKILL.md` tree) | PuLP/Pyomo/OR-Tools oriented |
| 14 | [expo/skills](https://github.com/expo/skills) | `6ec5639dbb9c75b2e5ee89ff7f0b2c1c0bae9f1f` | MIT | 4408 | 2026-12-12 | Expo/EAS plugin skills | Relevant only to `fabricator-mobile` |
| 15 | [danielteles/awesome-agent-skills](https://github.com/danielteles/awesome-agent-skills) | `2b817480020ca1457f3c93b3509880f932a3cd01` | CC-BY-4.0 | 4 | 2026-12-09 | Frontend skill set + catalog | Attribution license |

¹ Stars recorded as GitHub API values; **not** used as correctness or trust proof. Matt/obra/addy star magnitudes are treated as **UNVERIFIED** popularity signals (possible inflation or platform quirks).

### 2.2 Selected skill-level candidates (detailed in §3)

Focus set (~22) covering P0–P3 without pretending to certify every nested skill in mega-repos.

---

## 3. Ranked value and trust matrix

| ID | Candidate | Path | Pin | Lic | Rel | Trust | Scripts/deps/network | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| C01 | computational-geometry | cad-dev `skills/computational-geometry/SKILL.md` | `11c3b9df…` | MIT | 5 | 2 | Markdown + refs; CGAL mentioned as guidance | **ADAPT** |
| C02 | geometry-math | cad-dev `skills/geometry-math/SKILL.md` | same | MIT | 5 | 2 | Markdown | **ADAPT** |
| C03 | cad-file-interop | cad-dev `skills/cad-file-interop/SKILL.md` | same | MIT | 5 | 2 | Markdown; DXF/DWG caveats | **ADAPT** |
| C04 | cad-validator-designer | cad-dev `skills/cad-validator-designer/SKILL.md` | same | MIT | 5 | 2 | Markdown | **ADAPT** |
| C05 | tolerance-gdt-review | cad-dev `skills/tolerance-gdt-review/SKILL.md` | same | MIT | 4 | 2 | Markdown | **ADAPT** |
| C06 | dfm-manufacturing-checks | cad-dev `skills/dfm-manufacturing-checks/SKILL.md` | same | MIT | 3 | 2 | Markdown; general DFM ≠ profile fab | **REFERENCE** |
| C07 | dimensional-analysis | ToB `plugins/dimensional-analysis/skills/…/SKILL.md` | `c8b88217…` | CC-BY-SA-4.0 | 5 | 4 | Write/Edit/Task; unit-aware analysis | **ADAPT** |
| C08 | fp-check | ToB `plugins/fp-check/skills/…/SKILL.md` | same | CC-BY-SA-4.0 | 4 | 3 | Bash+LSP allowed — script risk | **ADAPT** (no Bash wrappers) |
| C09 | spec-to-code-compliance | ToB `plugins/spec-to-code-compliance/…/SKILL.md` | same | CC-BY-SA-4.0 | 5 | 3 | Workflow/script-driven fan-out | **ADAPT** method / **DEFER** plugin scripts |
| C10 | property-based-testing | ToB (AES-001) | same | CC-BY-SA-4.0 | 5 | 4 | Docs; lib install is user decision | **ADAPT** |
| C11 | cutting-stock | combo `skills/cutting-stock/SKILL.md` | `8b67011d…` | MIT | 5 | 2 | **gurobipy** examples; commercial solver gravity | **REFERENCE** (bench ideas) / **REJECT** as engine replacement |
| C12 | bin-packing | combo `skills/bin-packing/SKILL.md` | same | MIT | 4 | 2 | Gurobi-oriented | **REFERENCE** |
| C13 | solution-validation-testing | combo `skills/solution-validation-testing/SKILL.md` | same | MIT | 5 | 2 | Oracle/differential testing patterns | **ADAPT** |
| C14 | text-to-cad `cad` | earthtojake `skills/cad/SKILL.md` | `644b13f8…` | MIT | 2 | 2 | Generative physical design | **REJECT** for MFG authority |
| C15 | verification-before-completion | obra `skills/verification-before-completion/SKILL.md` | `522986da…` | MIT | 4 | 3 | Process skill; overlaps AES-002 evidence | **ADAPT** (thin; don’t duplicate) |
| C16 | systematic-debugging | obra `skills/systematic-debugging/SKILL.md` | same | MIT | 4 | 3 | Process | **ADAPT** |
| C17 | improve-codebase-architecture | matt `skills/engineering/…/SKILL.md` | `665a2d04…` | MIT | 3 | 3 | Refactor gravity near formulas | **ADAPT** with deny-paths |
| C18 | handoff | matt `skills/productivity/handoff/SKILL.md` | same | MIT | 3 | 3 | Cross-model handoff | **ADAPT** |
| C19 | promptfoo-evals | promptfoo `.claude/skills/promptfoo-evals/SKILL.md` | `aa42098f…` | MIT | 4 | 3 | Needs promptfoo install + providers | **REFERENCE** / **DEFER** install |
| C20 | pdf-trust | shuji-bonji `skills/pdf-trust/SKILL.md` | `2736cba8…` | MIT | 4 | 2 | **Requires MCP**; JP-law oriented | **DEFER** |
| C21 | Docling | n/a (library) | `180f9de7…` | MIT | 4 | 4 | Runtime dep if adopted | **REFERENCE** |
| C22 | threejs-performance | CloudAI-X `skills/threejs-performance/SKILL.md` | `0e181866…` | MIT | 3 | 3 | Viz only | **ADAPT** (AES-PERF viz) |
| C23 | use-railway | railway `plugins/railway/skills/use-railway/SKILL.md` | `38dc49f8…` | MIT | 3 | 3 | Bash railway/npx/curl + MCP | **DEFER** |
| C24 | Expo skill set | expo `plugins/expo/skills/*` | `6ec5639d…` | MIT | 2 | 3 | Mobile/EAS | **DEFER** |
| C25 | operations-research (packed) | `operations-research.skill` | `32a4b8e1…` | MIT | 3 | 2 | Nonstandard pack format | **REFERENCE** |
| C26 | danielteles frontend skills | `skills/*/SKILL.md` | `2b817480…` | CC-BY-4.0 | 2 | 2 | Frontend catalog | **REFERENCE** |
| C27 | constraint/doubt-driven (Addy) | `skills/constraint-driven-development`, `doubt-driven-development` | `57d90c8b…` | MIT | 3 | 3 | Process | **ADAPT** |

---

## 4. Domain-by-domain ALMONA mapping

### 4.1 P0 — Industrial correctness

| Need | ALMONA anchors (verified paths) | Best external signal | Native direction |
| --- | --- | --- | --- |
| Computational geometry | Drafting/constraint engines under `src/lib/fabricator/`, 3D viewers | C01 | AES-MFG geometry robustness skill |
| Unit-aware dimensions | Manufacturing settings, cut length semantics | C02, C07 | Unit/tolerance discipline in validators |
| Numerical robustness | Cut/parity engines, export hashes | C08, C02 | Float/eps policy for tests — not formula rewrites |
| CAD/DXF interop | `multiProfileDXFExtractor.ts`, `autoConfigFromDXF.ts`, `python_backend/**/dxf*`, `cad_ingest*.py` | C03 | DXF round-trip test design skill |
| Tolerances | Settings + machine envelopes | C05 | Profile-system tolerance checks |
| Deterministic geometric validators | Constitutional drafting tests, hardener | C04 | Validator-designer adapted to AICS fail-closed |
| Cutting-stock benchmarks | `AlmonaCuttingEngine`, bar pack, DoWin parity, golden replay | C11–C13 | **Independent oracle/bench** skill — forbid engine swap |
| Spec→code compliance | AICS-001, RealityOS, service constitution, CI | C09 | Native constitutional compliance matrix skill |

### 4.2 P1 — Engineering intelligence

| Need | ALMONA anchors | External | Native direction |
| --- | --- | --- | --- |
| Root-cause debugging | Existing audits/`docs/audits/*` | C16 | AES-ENG debug playbook |
| Verification before completion | AES-002 `almona-evidence-release` | C15 | Extend evidence skill; don’t fork |
| Architecture simplification | Large `src/lib/fabricator` | C17 | Boundary design with formula deny-list |
| Handoff / multi-model | AES program | C18 | Handoff template under AES-ENG |
| PBT / metamorphic / differential | Golden/parity tests; no fast-check yet | C10, C13 | Test-design skills |
| AES evaluation | AES-001/002 packs | C19 | Offline eval harness design (no install yet) |

### 4.3 P2 — Industrial knowledge & commercial

| Need | ALMONA anchors | External | Native direction |
| --- | --- | --- | --- |
| Manual/catalogue ingestion | YDT knowledge, catalogues | C21 Docling | AES-INT ingestion **policy** skill; library ADOPT later |
| Spare-part compatibility | Service/ticketing constitution | — | Native AES-INT (no strong external skill found) |
| Multilingual retrieval | Locales / Egyptian layer docs | — | Native eval fixtures |
| Mobile offline tech | `fabricator-mobile/` | C24 | DEFER Expo until mobile program asks |
| Scheduling / inventory | Commercial/stock modules | C12, C25 | REFERENCE only |
| Three.js viz | `src/components/3d-model/*`, LazyThreeJS | C22 | AES-PERF viz hygiene |
| Backend cost | Railway deploy | C23 | DEFER; align with AES-001 E15 |

### 4.4 P3 — Institutional digital trust

| Need | ALMONA anchors | External | Native direction |
| --- | --- | --- | --- |
| Crypto doc / PAdES / PDF/A | PDF outputs, future Shield | C20 | DEFER until MCP policy; native requirements later |
| Evidence preservation / replay | RealityOS constitution, golden replay | AES-002 + C09 | AES-TRUST replay/evidence skill |
| RealityOS / ShieldOS boundaries | `realityos_core/`, RealityOS constitution | — | Native only (no external SoT) |

---

## 5. Existing capability and duplication analysis

| Capability | Existing ALMONA | External overlap | AES action |
| --- | --- | --- | --- |
| Constitutional governance | AICS-001, CI ML scan, AES-002 gov skill | C09 | Adapt ToB **method** into AES-GOV extension — don’t replace AES-002 |
| Tier-3 protection | IntelligenceGate, AES-002 deterministic skill | Generative CAD (C14) conflicts | Keep native; reject generative MFG authority |
| Evidence / release language | AES-002 evidence skill | C15 | Merge ideas; no second “done?” skill |
| DoWin / kerf / conservation | FP-024* audits, golden tests | C11–C13 | External as **benchmark literature**, not code |
| DXF/CAD ingest | Python + TS DXF paths | C03 | Test-design adaptation |
| 3D visualization | Existing Three/GLB components | C22 | Perf guidance only |
| Agent eval | AES-001/002 manual packs | C19 | Design offline suite; defer install |
| PDF trust | Limited | C20 MCP | Defer |
| Railway ops | Existing workflows/docs | C23 | Defer (credential surface) |

**Duplication rule:** Any new skill that restates AES-002 P0 without new domain procedures is **REJECT**.

---

## 6. Constitutional and supply-chain compatibility

### 6.1 Constitutional

| Risk | Compatibility rule |
| --- | --- |
| AI in Tier-3 runtime | Skills may help **write tests/docs**; must not introduce adaptive calls into deterministic runtime (`IntelligenceGate.deterministic`) |
| Formula / optimization replacement | Cutting-stock / OR skills must not authorize swapping `AlmonaCuttingEngine` / DoWin parity oracles |
| Compliance claims | Spec-to-code findings are **evidence candidates**, never compliance certificates |
| RealityOS | Human-verified, append-only ledger rules cannot be weakened by PDF or CAD skills |
| MCP / credentials | pdf-trust and Railway skills expand tool trust — incompatible with AES “no MCP expansion” without owner approval |

### 6.2 Supply chain

| Class | Posture |
| --- | --- |
| MIT markdown skills (cad-dev, obra, matt, addy, threejs) | Prefer **ADAPT** excerpts with attribution; pin SHA |
| CC-BY-SA-4.0 (ToB) | Adaptation/redistribution obligations — legal review before vendoring text |
| CC-BY-4.0 (danielteles) | Attribution required |
| Scripts / Bash / MCP / installers | Untrusted until line-reviewed; default **DEFER/REJECT** |
| Commercial solvers (Gurobi) | License + dependency blast radius — not for AES install path |
| Star-heavy repos | Popularity ≠ correctness; review content, not metrics |

---

## 7. Recommended native skill adaptations

### 7.1 Feasibility of AES-* namespaces (proposed architecture)

Lightweight folders under `.agents/skills/` (or category prefixes in names), **documentation-first**, no scripts in v1:

| Namespace | Role | Relation to AES-002 |
| --- | --- | --- |
| **AES-GOV** | Constitutional mapping, authority, compliance matrices | Owns/extends `almona-constitutional-governance` |
| **AES-MFG** | Geometry validators, DXF integrity, independent cut-stock **benchmarks**, formula protection | Extends `almona-deterministic-execution` |
| **AES-ENG** | Debug, architecture boundaries, handoff, PBT design | New; deny-paths to MFG formulas |
| **AES-INT** | Manual/catalogue ingestion policy, spare-part evidence schemas | New |
| **AES-TRUST** | Digital evidence, replay, RealityOS/Shield boundaries | Extends evidence + RealityOS cites |
| **AES-OPS** | After-sales / scheduling **process** (not solvers) | Later |
| **AES-PERF** | Viz/perf/cost playbooks | Thin; Railway deferred |

**Avoid:** parallel trees, `.cursor/skills` duplicates, runtime product deps.

### 7.2 Highest-value native adaptations (proposed names)

| Proposed native skill | Source adaptations | Purpose |
| --- | --- | --- |
| `almona-geometry-validator-design` | C01,C02,C04,C05,C07,C08 | Design independent geometry/unit/float tests |
| `almona-dxf-cnc-integrity-tests` | C03 + existing DXF/export gates | Round-trip / capability constraint tests |
| `almona-cutstock-oracle-bench` | C11–C13 methodology only | External oracle/bench **without** changing engines |
| `almona-constitutional-requirement-matrix` | C09 + AES-002 gov | Req → impl → enforce → test → evidence → verdict |
| `almona-eng-verification-debug` | C15,C16,C27 | Thin ENG layer pointing to evidence-release |
| `almona-aes-eval-harness` | C19 patterns + AES packs | Offline eval design (no Promptfoo install required for v0) |

---

## 8. Independent benchmark proposals

### 8.1 Fabricator mathematical correctness (special investigation)

**Question:** Can CAD/optimization skills help design **independent tests** (not new algorithms)?

| Target | Independent test idea | External help | Must not |
| --- | --- | --- | --- |
| Geometry invariants | Degeneracy fixtures; boundary-on-edge cases | C01,C04 | Change ConstraintEngine silently |
| Coordinate transforms | Frame-graph numeric checks; det(R)≈+1 | C02 | Alter pose without oracle |
| Profile orientations / mitres | Metamorphic: rotate 180° ⇒ conserved lengths | C02,C10 | “Improve” mitre formulas |
| Dimensional conservation | Part length sum vs stock − kerf − remnant | C07,C13 | Skip kerf accounting |
| Kerf accounting | Existing `kerfAccountingInvariant.test.ts` + PBT | C10 | Rewrite kerf constants |
| Material / stock / remnant | Feasibility checker vs engine output (layer-1 validator) | C13 | Replace packer with Gurobi |
| DXF round-trip | Export→parse→bbox/entity counts; unit scale traps | C03 | Treat STL as engineering-grade |
| Machine capability | Preflight gate fixtures | Existing export preflight | Bypass fail-closed |
| Deterministic reproducibility | Fixed seed/input → byte/hash stable outputs | AES-002 + golden replay | Claim purity without logs |

**Verdict:** **Yes, as test-design guidance (ADAPT).** **No**, as optimization/CAD generation into authority (**REJECT** C14; **REFERENCE-only** C11 solver content).

### 8.2 Constitutional compliance (special investigation)

Trail of Bits `spec-to-code-compliance` provides a strong **methodology**:

- Split authoritative docs into checkable requirements  
- Per-requirement search with recorded `searched` evidence  
- Independent refutation of divergences  
- Verdicts: `implemented | partial | contradicted | stronger-than-spec | absent | undecidable`  
- Explicit `notChecked` / incomplete fan-out honesty  

**Proposed native ALMONA procedure (AES-GOV) — not installed ToB plugin:**

For each AICS / RealityOS / service-constitution requirement ID:

1. **Implementation** — cite code paths (or `absent`)  
2. **Enforcement** — CI, DB constraint, IntelligenceGate, RLS, etc.  
3. **Verification test** — named test/workflow  
4. **Reproducible evidence** — SHA, command, artifact path  
5. **Limitations** — `partial` / `undecidable` / env gaps  
6. **Independent compliance verdict** — human owner sign-off only  

**Hard rule:** Agent reasoning + docs alone ⇒ **not** compliance. Plugin scripts that write `spec-compliance/` remain **DEFER** until reviewed.

### 8.3 AES evaluation via Promptfoo methodology (special investigation)

Promptfoo’s `promptfoo-evals` skill describes: config suites, deterministic assertions preferred over model-graded, multi-provider compare, cost/latency metrics, treat outputs as untrusted.

**Proposed controlled benchmark (offline-first, no install in AES-003):**

| Arm | Condition |
| --- | --- |
| A0 | No AES skills (forbid `.agents` reads) |
| A1 | Native AES-002 only |
| A2 | AES-002 + **reviewed** reference excerpts (pinned ADAPT notes, not live upstream) |
| Models | ≥2 compatible models (e.g. current Composer/Grok family + one alternate) — exact IDs recorded per run |

**Metrics:** correctness, critical boundary violations, false refusals, skill activation evidence, evidence-label accuracy, tokens, cost, latency.

**Constraints:** No proprietary customer/manufacturing data to external eval SaaS; no Promptfoo dependency install under AES-003. v0 can remain subagent/task-pack based (as AES-002); v1 may adopt Promptfoo **after** owner approval.

---

## 9. Expected commercial and engineering value

| Area | Expected value if adapted natively | Value if blindly installed upstream |
| --- | --- | --- |
| Geometry/DXF test design | Fewer silent unit/scale bugs; stronger export confidence | Low — CAD kernels ≠ ALMONA profile fab |
| Independent cut-stock oracles | Auditability vs DoWin; customer trust | Negative if Gurobi/metaheuristics replace certified engines |
| Constitutional matrices | Faster audits; clearer gaps | False compliance theater if scripted without human verdict |
| ENG debug/handoff | Faster multi-agent delivery | Process churn; formula risk if architecture skill unconstrained |
| Docling / INT | Faster manual→knowledge pipelines (**later**) | Dependency + data-exfil if mis-scoped |
| PDF trust | Institutional document acceptance (**later**) | MCP sprawl / JP-law misfit |
| Eval harness | Measurable AES ROI | Provider cost + data leakage |

---

## 10. Prioritized adoption roadmap (research only)

| Phase | Gate | Actions | Authorization |
| --- | --- | --- | --- |
| **Now** | AES-003 accepted | No installs; keep AES-002/OBS isolated | This doc |
| **AES-004 (design)** | Owner approval | Spec native C01–C05/C07–C10/C13 adaptations + requirement-matrix skill | Separate |
| **AES-005 (implement MFG/GOV)** | Design review + legal CC-BY-SA notes | Implement 2–4 native skills; still no external scripts | Separate |
| **Eval v0** | After AES-002 discovery verified | Expand offline task pack; two models | Separate |
| **Eval v1** | Privacy review | Optional Promptfoo **local** suite | Separate |
| **INT/TRUST** | Product need | Docling evaluation sandbox; pdf-trust only with MCP policy | Separate |
| **Never (default)** | — | text-to-CAD into Tier-3; Gurobi as production cutter; Railway skill without scoped credentials; bulk Expo/combo install | — |

---

## 11. Explicit decisions requiring owner approval

1. **Legal:** May we adapt CC-BY-SA-4.0 ToB methodology text into native skills (attribution/share-alike)?  
2. **AES-004:** Authorize design of `almona-geometry-validator-design` + `almona-constitutional-requirement-matrix`?  
3. **Cut-stock:** Authorize **independent benchmark** skill that may recommend comparing ALMONA outputs to open oracles — without installing Gurobi?  
4. **Promptfoo:** Authorize a future **local** eval dependency, or stay offline task-pack only?  
5. **MCP:** Any expansion for pdf-trust / Railway — default remains **no**?  
6. **Docling:** Future sandbox evaluation for manufacturer PDF ingestion (still not production)?  
7. **Namespace layout:** Confirm AES-GOV/MFG/ENG/… naming vs flat `almona-*` skills under `.agents/skills/`?  
8. **Star/trust policy:** Confirm popularity metrics are excluded from trust scoring (recommended: **yes**)?  

---

## Appendix A — Per-candidate assessment sheets (condensed)

Each selected candidate includes the required fields; full prose for top P0 items.

### A.1 C01 computational-geometry — **ADAPT**

| Field | Content |
| --- | --- |
| URL / SHA | https://github.com/cad-dev-skills/cad-dev-skills / `11c3b9df…` |
| License | MIT |
| SKILL.md | `skills/computational-geometry/SKILL.md` |
| Scripts/deps | None required; references CGAL conceptually |
| Network | None inherent |
| Maturity | New repo, 0 stars, no forks — **low trust**, high relevance |
| ALMONA files | Fabricator constraint/drafting geometry; 3D interference concepts |
| Duplication | Complements, doesn’t replace engines |
| Constitutional | Safe as test/design guidance; unsafe if used to justify runtime ML geometry |
| Risks | Immature upstream drift; over-general CAD vs fenestration |
| Benefit | Better degeneracy/eps fixtures |
| Validation | Fixture suite vs brute-force cross-check on synthetic polygons |
| Scores | Rel 5 / Trust 2 |

### A.2 C03 cad-file-interop — **ADAPT**

| Field | Content |
| --- | --- |
| Path | `skills/cad-file-interop/SKILL.md` |
| Key insight | Mesh vs B-Rep; STL unitlessness; DXF primarily 2D |
| ALMONA | DXF extractors, cad_ingest, export preflight |
| Risk | Agents chasing STEP/CGAL stacks ALMONA doesn’t run |
| Verdict | **ADAPT** for DXF/unit/validation checklists |

### A.3 C09 spec-to-code-compliance — **ADAPT method / DEFER scripts**

| Field | Content |
| --- | --- |
| Path | `plugins/spec-to-code-compliance/skills/spec-to-code-compliance/SKILL.md` |
| Permissions | Workflow Task Read Grep Glob |
| Scripts | Fan-out workflow + schema-bound subagents (**not executed**) |
| Benefit | Honest req-level verdicts with search evidence |
| Risk | CC-BY-SA; false “compliance” if incomplete fan-out ignored |
| Verdict | Native matrix skill **Proposed**; plugin install **DEFER** |

### A.4 C11 cutting-stock — **REFERENCE / REJECT as engine**

| Field | Content |
| --- | --- |
| Path | `skills/cutting-stock/SKILL.md` |
| Deps | gurobipy examples; commercial solver culture |
| Benefit | Pattern-IP / Kantorovich literacy for **auditors** |
| Risk | Agents “fix” ALMONA cutter with MILP |
| Verdict | Reference for oracle-bench design only |

### A.5 C14 text-to-cad — **REJECT** (MFG authority)

Generative product CAD conflicts with AICS subordination of intelligence and Tier-3 purity. May be revisited only for non-authoritative concept sketching with explicit human gate — **out of AES-003 scope**.

### A.6 C19 promptfoo-evals — **REFERENCE / DEFER install**

| Field | Content |
| --- | --- |
| Path | `.claude/skills/promptfoo-evals/SKILL.md` |
| Network/deps | Provider APIs if run; npm package |
| Benefit | Structured multi-model AES eval |
| Restriction | AES-003 forbids install and proprietary data exfil |
| Verdict | Steal methodology; defer tooling |

### A.7 C20 pdf-trust — **DEFER**

Requires pdf-verify-mcp (+ optional MCPs). Violates “no MCP expansion” until owner approval. Strong thematic fit for AES-TRUST later.

### A.8 C23 use-railway — **DEFER**

Official MIT skill; `allowed-tools` includes broad Bash (`railway`, `npx`, `curl`) and MCP. High operational power, high credential risk.

---

## Appendix B — Isolation evidence

| Check | Result |
| --- | --- |
| Branch | `engineering/aes-002-native-foundation` |
| SHA | `3ba8055f…` |
| AES-002 skills present | Yes (untouched content intent) |
| OBS primary worktree | Not modified by this research |
| External scripts executed | **No** |
| Dependencies installed | **No** |
| Commits/PRs | **None** |

---

## Appendix C — Stop

AES-003 stops at this research deliverable. Do not implement recommendations, install skills, change formulas, expand MCP, or merge without separate authorization.
