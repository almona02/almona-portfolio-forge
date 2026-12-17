# AES-004 — Competitive Industrial Engineering and Verification Master Design

| Field | Value |
| --- | --- |
| Document ID | AES-004 |
| Status | **DESIGN AND READ-ONLY ASSESSMENT ONLY** — no implementation |
| Date (UTC) | 2026-12-14T20:11:48Z |
| Workspace | `C:\projects\almona-aes-002` |
| Branch | `engineering/aes-002-native-foundation` |
| Baseline SHA | `3ba8055ffbde598bc06d0fe07f3cf5541fa15793` |
| Cursor | 3.28.7 (`25b52e7d…`) |
| Authorization | Owner prompt superseding prior AES-004 drafts; design/read-only only |

**Evidence labels:** **Verified** · **Assumption** · **Proposed** · **UNVERIFIED** · **Blocked**

**Retention note:** `docs/PROJECT_LAYOUT.md` prefers a short living canon and `.artifacts/` for scratch. AES-001–004 under `docs/engineering/` are **local untracked** program assessments. **Proposed:** treat the AES series as maintained engineering program canon until human review promotes summaries into living docs; do not treat this file as production acceptance evidence.

---

## 1. Executive GO / CONDITIONAL GO / NO-GO

### Decision: **CONDITIONAL GO** toward a narrowly scoped AES-005

| GO now | Conditions |
| --- | --- |
| Use this design as the master plan for verification + specialist skills | AES-002 discovery still **UNVERIFIED** operationally |
| Prioritize profile-pack manufacturing authority, geometry/DXF test design, YILMAZ machine evidence, constitutional matrices | No installs, formula changes, or new runtimes under AES-004 |
| Compete first as **Egypt SME / YILMAZ-oriented workshop assistant** with fail-closed manufacturing | Not global enterprise parity |

| NO-GO under this authorization | |
| --- | --- |
| Implementing the seven skills, installing tools, OR-Tools/Gurobi, Promptfoo, k6, formal TLA+, new CAD kernels | Requires AES-005+ |
| Competitive claims of superiority / “production ready for all systems” | Evidence insufficient |
| Physical machine tests / controller commands | Separate authorization |
| AES runtime product / skill orchestration framework | Forbidden by mandate |

**Strategic one-liner:** ALMONA’s differentiators are institutional governance, DoWin-bounded parity evidence, and Egypt-first packs — but **Wave 1 manufacturing authority is explicitly unavailable**, CNC physical acceptance is not demonstrated, and supplier-database depth lags Logikal-class competitors (**Verified** in-repo Wave 1 comments; competitor depth = **publicly documented** only).

---

## 2. Baseline and isolation evidence

### 2.1 Environment (Verified)

| Item | Value |
| --- | --- |
| AES worktree | `C:\projects\almona-aes-002` |
| Branch | `engineering/aes-002-native-foundation` |
| HEAD | `3ba8055ffbde598bc06d0fe07f3cf5541fa15793` |
| Working tree | Untracked `.agents/` + `docs/engineering/` only (AES artifacts) |
| OBS primary | `C:\projects\almona-portfolio-forge` on `obs/02-backend-sentry-envelope` — **dirty OBS files preserved**; not modified by AES-004 |
| Remote vs local | AES artifacts are **local uncommitted**; not remote repository evidence |

### 2.2 AES-002 skill content hashes (Verified, SHA-256)

| Path | SHA-256 |
| --- | --- |
| `almona-constitutional-governance/SKILL.md` | `051932bfa131c0f627992c2c882fdadfb78d9a410c9e7cc535e09979eff1cb25` |
| `almona-deterministic-execution/SKILL.md` | `d871eb78a3dd26af82fd112f921b1139f7bbd320cb83cd4feb45204f801d4e67` |
| `almona-evidence-release/SKILL.md` | `fa98739409a50270527e74072e0b0a5e9e8c72edcff474aef1ade9661cf1abca` |
| `.agents/manifest.yaml` | `a3042db988c406f74de0b0f318f953becad639d5905e46491b3b5cfc0b900731` |

**AES-002 operational status:** Content present; Cursor auto-discovery/activation **UNVERIFIED** (AES-002 report). Must not be treated as operational governance enforcement.

### 2.3 Research artifacts located (Verified)

- `docs/engineering/AES-001-agent-skills-adoption-audit.md`
- `docs/engineering/AES-002-native-foundation-report.md`
- `docs/engineering/AES-003-advanced-industrial-skills-research.md`

### 2.4 Constitutional / forensic anchors (Verified)

- AICS-001, RealityOS Constitution, service-system constitution
- FP-024 / FP-024C* forensic locks under `docs/audits/`
- IntelligenceGate, `src/core/authority/`, machine export preflight tests

**Isolation actions:** No stash/reset/clean/commit/push/PR; AES-002 skills not modified; no discoverable new `SKILL.md` created.

---

## 3. Existing verified capability inventory

Legend for maturity column: UI / Impl / Wired / Unit / Integ / Indep / Physical / ProdDemo — each **Y/N/U** (U=UNVERIFIED).

| Capability | Anchors | Maturity (summary) | Notes |
| --- | --- | --- | --- |
| Workflow identity | `src/store/workflowStore.ts` + tests | Impl+Unit **Y**; Physical/Prod **U** | Fail-closed / revision tests exist |
| Constraint / drafting | `ConstraintEngine*`, drafting components | Impl **Y**; Physical **U** | Constitutional CI scans drafting |
| BOM | `src/lib/fabricator/bom/*` | Impl+Unit partial **Y** | Approved BOM context exists |
| Cutting optimization | `AlmonaCuttingEngine`, bar pack, DualOutput | Impl+golden/parity **Y**; Physical **U** | FP-024C bounded; not universal |
| DoWin parity | `dowinParity/*`, FP-024* audits | Indep forensic docs **Y** | **Do not generalize formulas** |
| DXF import/export | `autoConfigFromDXF`, `DXFExportGenerator`, `ezdxf` backend | Impl **Y**; Physical **U** | ezdxf declared/used (**Verified** imports) |
| Shapely | `requirements-prod.txt` shapely==2.1.2 | Declared **Y**; manufacturing use **U** | Not a complete CAD/CAM validator |
| @lume/kiwi | `mullionConstraintSolver.ts` | Used **Y** | Constraint solver lib |
| Machine connectors | `YilmazUSBBridge`, `YilmazNetworkProtocol` | Impl present; Physical **N/U** | Example vendor IDs — treat as **not physically validated** |
| Export preflight | `machineExportPreflight*` | Unit/gate tests **Y** | Release-gate includes related tests |
| Wave 1 profile packs | `approvedWave1Systems.ts` | Catalogue/price partial; **manufacturingAuthorityStatus: unavailable** | **Critical gap** |
| Quotes/orders clients | `src/lib/data/quotesClient.ts`, `ordersClient.ts` | Impl **Y**; E2E/physical **U** | |
| Inventory/remnant | `fabricator/inventory`, commercial stock audits | Partial **Y** | Concurrent stock work historically on other PRs |
| YDT / IntelligenceGate | `src/lib/ydt/*` | Impl **Y** | Advisory vs Tier-3 separation |
| RealityOS | `realityos_core/`, constitution | Spec+code present; workshop adoption **U** | |
| After-sales | service constitution + ticketing | Spec **Y**; full lifecycle **U** | |
| Offline/PWA | `vite-plugin-pwa`, `idb`, IndexedDBStore | Impl **Y**; resilience suite incomplete **U** | |
| CI gates | release-gate, constitutional, RLS, e2e | Present **Y** | type-check = baseline-delta ≠ type-clean |
| Locust | `load-test` script; prod reqs list locust | Declared; production load **not run** here | |
| OR-Tools | commented/`requirements-minimal` | **Not** in default prod path | Evaluate-test-only later |
| AES skills | `.agents/skills/*` | Files **Y**; discovery **U** | Dev-time only |

**Do not infer production capability from UI or dependency lists alone.**

---

## 4. Competitive capability matrix

**Method:** Competitor cells = **publicly documented** vendor claims (websites/help), **not** independently demonstrated shop-floor behavior. ALMONA cells = repo observation on this baseline.

Evidence classes: PubDoc · IndepDemo · ALM-Impl · ALM-Verify · ALM-Physical · Unknown

| Dimension (weight Egypt SME) | Logikal | Emmegi FP | Klaes | SchüCal | FeneVision | Soft Tech V6 | Windowmaker | PrefSuite | 3E-LOOK | Stolcad | ALMONA (this SHA) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Manufacturing correctness (20%) | PubDoc rules/plausibility | PubDoc CAM | PubDoc | PubDoc (system OEM) | PubDoc ERP plant | PubDoc | PubDoc | PubDoc quoting | PubDoc | PubDoc | ALM-Verify **bounded** FP-024; Wave1 mfg authority **unavailable** |
| Profile DB depth (20%) | PubDoc **450+ suppliers** | PubDoc systems | PubDoc | Strong OEM | PubDoc | PubDoc dealer | PubDoc | PubDoc | PubDoc | PubDoc multi-mat | ALM-Impl **thin** Wave1 (2 nominated); cutting fixtures pending |
| Machine/CNC (15%) | PubDoc CNC modules | PubDoc FP Cam | PubDoc CAM | PubDoc | PubDoc 70+ machines | PubDoc | PubDoc machine links | Unknown/weak PubDoc | PubDoc | PubDoc | ALM-Impl connectors+preflight; **Physical N** |
| Workflow (15%) | PubDoc E2E | PubDoc suite | PubDoc ERP | PubDoc | PubDoc ERP/MES | PubDoc dealer→prod | PubDoc | Quoting-heavy | PubDoc | Design→prod docs | ALM-Impl workflow store + clients; E2E partial |
| Optimization (10%) | PubDoc cut/offcuts | PubDoc Opti2D | Unknown PubDoc | Unknown | PubDoc lineal/glass | Unknown | PubDoc offcuts | Unknown | Unknown | PubDoc optimization | ALM-Impl+golden; oracle optimality **U** |
| Usability/offline (8%) | Unknown | Unknown | Web modules | Unknown | Cloud host | Cloud | Cloud/Web | Cloud quoting | Unknown | Desktop | PWA/idb **Impl**; resilience **U** |
| Reliability/scale (5%) | Unknown | Unknown | PubDoc industrial | Unknown | Large-plant | Dealer nets | Broad geography | Unknown | Unknown | SME focus | Workshop benchmarks exist; multi-workshop **U** |
| Local tech support (5%) | Regional partners | Regional | Regional | System OEM | Enterprise | Dealer | Multi-lang | Unknown | Unknown | Affordable SME | Egypt/YILMAZ proximity = **regional opportunity** (Assumption) |
| Governance/trace (2% buy / **mandatory**) | Unknown | Unknown | Unknown | Unknown | Traceability PubDoc | Unknown | Remakes PubDoc | Unknown | Unknown | Unknown | **ALMONA strength** AICS/RealityOS/AES (**docs+code**; compliance verdict human-only) |

**Weighted competitive reading (qualitative, not a scoreboard):** For Egypt SME, ALMONA can win on **governance + local YILMAZ alignment + fail-closed honesty**, but loses today on **profile database depth** and **proven CNC acceptance**. Enterprise ERP/MES depth (FeneVision/Klaes) is **deferred** as simultaneous parity.

---

## 5. Critical gap analysis

| Gap | Severity | Evidence | Commercial effect |
| --- | --- | --- | --- |
| Wave 1 manufacturing authority unavailable; cuttingEvidence pending | **Critical** | `approvedWave1Systems.ts` comments | Blocks credible production pack release |
| CNC physical acceptance (M3–M5) missing | **Critical** | Connectors present; example vendor IDs; no M4/M5 artifacts in AES scope | Cannot claim machine interoperability |
| Profile pack breadth vs Logikal-class DBs | **High** | 2 nominated systems vs PubDoc 450+ | Onboarding/sales friction |
| AES-002 discovery UNVERIFIED | **Medium** (eng) | AES-002 report | Skills not operational governance |
| Independent cut optimality unknown | **Medium** | No OR-Tools in prod path; no oracle suite | Optimization quality claims limited |
| End-to-end workshop physical pilot | **High** | No AES physical program | No manufacturing acceptance |
| Shapely as geometry oracle | **Low–Med** | Declared; usage for mfg validation **U** | Need designed invariants first |

**Deferred intentionally:** Full ERP/MES, façade-class Logikal modules, glass optimization plants, generative CAD authority, microservice rewrites.

**Regional differentiators (Proposed):** Arabic/Egypt UX, YILMAZ-first connectors, EGP pricing evidence patterns, institutional fail-closed marketing (“we block without supplier fixtures”).

---

## 6. Seven proposed native specialist skill contracts

**Architecture (Proposed):** Flat directories under `.agents/skills/` when implemented; classify via `manifest.yaml` (`aes_namespace`: AES-GOV | AES-MFG | …). **AES-004 does not create SKILL.md files.** Retain AES-002 foundations.

Shared subordination: AICS-001 / RealityOS / service constitution / CI / DB / authz remain enforcement. Skills = procedural guidance only.

### 6.1 `almona-constitutional-requirement-matrix` — AES-GOV

| Field | Contract |
| --- | --- |
| Objective | Map each constitutional requirement to impl → enforce → test → evidence → human verdict |
| Activation | Compliance audits, release claims, authority conflicts |
| Domains | AICS, RealityOS, service constitution, YDT, export auth, release |
| Auth refs | AICS-001, RealityOS, `docs/constitutional/service_system/`, IntelligenceGate, CI workflows |
| Permitted | Evidence collection, matrices, PARTIAL/UNVERIFIED labels |
| Exclusions | Final institutional compliance verdict; rewriting constitutions; claiming type-clean from baseline-delta |
| Inputs | Requirement ID set, SHA, environment |
| Procedure | Split reqs → search impl/enforce/test → record contradictions → stop on undecidable |
| Verification | Sampled human audit of matrix rows vs code |
| Failure/escalation | Missing evidence → NOT_IMPLEMENTED/UNVERIFIED; conflict → CONTRADICTED |
| Evidence | Matrix artifact under `.artifacts/` with SHA |
| Human auth | Compliance verdict owner |
| Maintenance | Medium — tracks constitution revisions |
| Overlap | Extends AES-002 governance; does not replace it |

### 6.2 `almona-geometry-validator-design` — AES-MFG

| Field | Contract |
| --- | --- |
| Objective | Design **independent** geometry/unit/topology invariants and fixtures |
| Activation | Geometry bugs, tolerance, mitre, conservation, viz vs mfg geometry |
| Domains | Drafting, constraints, assemblies, tolerances |
| Auth refs | AICS Tier-3, ConstraintEngine, hardener, FP-024C scope limits |
| Permitted | Test design, Shapely/ezdxf **evaluation** plans, metamorphic properties |
| Exclusions | Formula changes; generative CAD authority; treating viz mesh as mfg truth |
| Inputs | Profile system IDs, units, fixture packs |
| Procedure | See §8 invariant catalogue |
| Verification | Fixtures pass/fail closed; independent calc ≠ production function |
| Human auth | Formula-adjacent changes |
| Maintenance | High initially |
| Overlap | AES-002 deterministic skill (runtime AI ban) |

### 6.3 `almona-cutting-stock-oracle` — AES-MFG

| Field | Contract |
| --- | --- |
| Objective | Test-only reference methodology for ALMONA cut quality |
| Activation | Optimization reviews, waste claims, kerf disputes |
| Domains | Cutting engine, kerf, remnant, machine capability |
| Auth refs | AlmonaCuttingEngine, bar pack, kerf tests, FP-024*, machineExportPreflight |
| Permitted | Lower bounds, enumeration on tiny fixtures, future OR-Tools **offline** |
| Exclusions | Production path; Gurobi; replacing engines; optimality claims without proven optimum |
| Procedure | See §9 |
| Human auth | Any solver install / external bench data |
| Maintenance | Medium |
| Overlap | Deterministic + evidence skills |

### 6.4 `almona-dxf-interoperability-validation` — AES-MFG

| Field | Contract |
| --- | --- |
| Objective | Independent DXF ingest/export semantic checks |
| Activation | Import failures, scale bugs, export→reimport |
| Domains | DXF, CAD ingest, CNC file prep |
| Auth refs | ezdxf services, DXFExportGenerator, multiProfileDXFExtractor |
| Permitted | Unit/entity/topology checks; derivative artifact policy |
| Exclusions | Silent repair→auto approve; inventing dimensions |
| Procedure | See §10 |
| Maintenance | Medium |
| Overlap | Geometry validator + machine skills |

### 6.5 `almona-profile-system-engineering` — AES-MFG / AES-INT

| Field | Contract |
| --- | --- |
| Objective | Governed Profile Pack Factory onboarding procedure |
| Activation | New system packs, Wave N expansions, supplier data |
| Domains | Catalogue, pricing, cutting authority, hardware |
| Auth refs | `approvedWave1Systems.ts`, profileSystems data, Zod contracts, manufacturingAuthority |
| Permitted | Maturity gates, evidence classification |
| Exclusions | Inventing kerf/trim; marking authority approved without fixtures |
| Procedure | See §11 |
| Human auth | Production pack approval |
| Maintenance | **High** (commercial critical) |
| Overlap | Minimal with AES-002; highest commercial ROI |

### 6.6 `almona-machine-interoperability` — AES-MFG / AES-OPS

| Field | Contract |
| --- | --- |
| Objective | Machine capability contracts M0–M5 and connector verification |
| Activation | YILMAZ export, USB/network bridges, preflight |
| Domains | Connectors, export lifecycle, safety envelopes |
| Auth refs | machine-connectors, machineExport*, ALM6510 acceptance docs |
| Permitted | Documentation, file validation, supervised test **planning** |
| Exclusions | Unauthorized controller access; safety bypass; remote production commands; physical tests under AES-004 |
| Procedure | See §12 |
| Human auth | M3+ physical programs |
| Maintenance | High per machine |
| Overlap | Evidence-release for claims |

### 6.7 `almona-manufacturing-workflow-integrity` — AES-OPS / AES-TRUST

| Field | Contract |
| --- | --- |
| Objective | E2E handoff invariants and failure scenarios |
| Activation | Quote→produce→QC→service breaks; offline conflicts |
| Domains | Workflow store, commercial, inventory, tickets, PWA |
| Auth refs | workflowStore, data clients, IndexedDBStore, service constitution |
| Permitted | Invariant design, Playwright scenario design |
| Exclusions | New ERP/MES/offline DB platforms without gap proof |
| Procedure | See §13 |
| Maintenance | Medium–high |
| Overlap | Evidence-release; RealityOS points minimal |

---

## 7. Constitutional requirement-matrix schema

```yaml
requirement_id: AICS-5.10.2-T3  # stable
source:
  document: AICS-001
  revision: "1.0.0"  # as stated in doc header
  section: "5.10.2"
applicability: manufacturing_deterministic_runtime
implementation_path: src/lib/ydt/IntelligenceGate.ts#deterministic
enforcement_mechanism:
  - IntelligenceGate.deterministic
  - .github/workflows/constitutional-compliance.yml
verification_test: npm run test:constitutional:deterministic
evidence:
  artifact: .artifacts/aes/req/AICS-5.10.2-T3/<sha>/log.txt
tested_sha: <full sha>
environment: { os, node, python, worktree_dirty: bool }
limitations: []
contradictory_evidence: []
technical_assessment: VERIFIED_WITHIN_SCOPE | PARTIAL | NOT_IMPLEMENTED | UNVERIFIED | CONTRADICTED | NOT_APPLICABLE | UNDECIDABLE
human_compliance_verdict: PENDING | ACCEPTED | REJECTED  # human only
```

**Rules:** AI fills technical_assessment + evidence; **human_compliance_verdict** required for institutional claims. Passing one test ≠ universal compliance. Build ≠ manufacturing acceptance. Baseline-delta ≠ type-clean.

Cover: AICS-001, RealityOS, service-system, YDT boundaries, canonical truth, machine export authorization, manufacturing validation/release.

---

## 8. Geometry invariant catalogue (design)

For each invariant: source · systems · preconditions · property · independent ref · valid/invalid fixtures · fail-closed · overlap · limits.

| ID | Property (summary) | Independent ref idea | Overlap |
| --- | --- | --- | --- |
| G-UNIT-1 | Units explicit at boundaries; no bare eps | Convert once; assert mm vs inch scale traps | DXF skill |
| G-XFORM-1 | Frame graph composition; det(R)≈+1 | Known point maps to expected world | kiwi/solver tests |
| G-ORIENT-1 | Profile orientation / reverse / reflection | Metamorphic 180° rotate ⇒ conserved lengths | |
| G-TOPO-1 | Frame/sash/mullion/transom incidence | Incidence matrix vs BOM roles | CompatibilityMatrix |
| G-MITRE-1 | Mitre length consistency under declared angles | Independent trig from approved dims | **Not** new formulas from DoWin |
| G-LEN-1 | Physical length conservation | Σ parts + kerfs + remnants = stock (±tol) | kerfAccountingInvariant |
| G-TOL-1 | Tolerances from pack authority only | Fail if authority unavailable (Wave1) | Wave1 status |
| G-DEG-1 | Degenerate/zero-area/self-intersect rejected | Shapely validity **if** applicable polygon model | Shapely EVALUATE |
| G-HW-1 | Hardware placement within envelope | Envelope fixtures | hardwareValidator |
| G-VIZ-1 | Viz mesh ≠ manufacturing authority | Separate artifact types | Three.js |

**Shapely:** Declared in prod requirements; treat as **possible** polygon checker after proving ALMONA geometry is representable as planar polygons — **not** a B-Rep/CAD kernel (**Assumption** until usage mapped). Prefer independent calculations over production self-comparison.

**Preserve FP-024C forensic boundaries; no protected formula edits.**

---

## 9. Independent cutting-stock oracle specification

| Principle | Rule |
| --- | --- |
| Role | Test-only reference |
| Production | **Never** on execution path |
| Install under AES-004 | **Forbidden** (OR-Tools/Gurobi) |
| Optimality | Report only with defined objective, constraints, proven optimum; else **bounded uncertainty** |

**Methodology (Proposed):**

1. **Fixture class S0:** tiny instances (≤ few bars/parts) — exhaustive / pattern enumeration feasible by hand or script **later**.
2. **Lower bounds:** material length + kerf minima; bin-packing LP relaxations (math, not solver install required for design).
3. **ALMONA output check:** feasibility (qty, kerf, angles, machine capability), conservation, objective value vs bound → gap or “unknown”.
4. **Future OR-Tools:** `EVALUATE_TEST_ONLY` citing Google sample cutting_stock.py (Apache-2.0) after separate approval — offline, synthetic data.
5. **Replay:** fixed inputs → stable hashes; record runtime/memory budgets.

**Assess:** physical feasibility, qty fulfillment, kerf/trim, cut angles, machine limits, conservation, stock/remnant, objective quality, bounds, determinism.

---

## 10. DXF validation specification

**Reuse first:** ezdxf (used), dxf-writer (used), existing ingest/export paths.

| Check | Fail-closed behavior |
| --- | --- |
| Declared / missing units | Block manufacturing use if ambiguous |
| Modelspace/block transforms | Record chain; reject inconsistent |
| Entity support matrix | Unsupported → explicit list, no silent drop for mfg |
| Closed contours / duplicates / degenerates | Reject or quarantine |
| Numeric precision | Document rounding policy |
| Profile IDs / source revision / file hash | Required on ingest |
| Export→reimport semantic equivalence | Geometry/IDs within tol — **≠** byte equality |
| Repair | Derivative artifact only; never auto-approve |

Retain originals + hashes. No invented manufacturer dimensions.

---

## 11. Profile Pack Factory specification

**Not** a new app or runtime AI. Governed engineering procedure over existing catalogue/authority architecture.

**Canonical onboarding fields:** manufacturer, family/series, article IDs, geometry, units/orientation, roles, frame/sash compatibility, mullions/transoms, hardware, gaskets/beads, glazing, reinforcement, accessories, material/finish, stock lengths, manufacturing rules, tolerances, pricing+validity, region, source revision, source hashes, human approval, regression evidence, lifecycle/deprecation.

**Data classes:** supplier-confirmed · human field-verified · derived · unresolved (**never invent defaults for cutting authority**).

**Zod:** Prefer existing Zod contracts (`ManufacturingDesignContract`, clients). JSON Schema = portable reference **only** if cross-tool interop gap proven (`EVALUATE` ajv — presently transitive via tooling, not first-class pack schema).

**Maturity levels:** Source received → Structurally validated → Engineering rules reviewed → Independent fixtures passed → Physical sample validated → Human-approved production pack.

**Pilot packs (Proposed selection criteria — not invented data):** expand from Wave1 **CALUMINIUM PS** + **Kompen 60 Eco** once cutting fixtures exist; add 1–3 systems only with **actual customer demand + supplier files** (owner picks). Target 3–5 total for pilot.

---

## 12. Machine capability and interoperability specification

| Level | Meaning |
| --- | --- |
| M0 | Documentation identified |
| M1 | Interface understood |
| M2 | Valid machine-specific export generated |
| M3 | Controller/approved simulator acceptance |
| M4 | Supervised physical sample |
| M5 | Repeatable production acceptance |

**Not** external certification. Prioritize **YILMAZ** models with authorized access.

Per machine record: manufacturer, model, controller, firmware, config, interfaces, formats, units, axes, operations, tool/profile constraints, safety boundaries, operator approval, ALMONA connector, evidence, unsupported functions.

**AES-004:** no controller contact, no physical tests. OPC UA / MTConnect = reference only if manufacturer-supported (**Unknown** for specific YILMAZ units here).

---

## 13. Manufacturing workflow-integrity specification

**Chain:** Measurement → Design → Configuration → Quote → Order → Approved BOM → Material Allocation → Optimization → Production Release → Machine Export → Shop-floor → QC → Delivery → Installation → Warranty/After-sales.

**Map (high level):** workflowStore + fabricator libs + data clients + production/* + service constitution. Handoffs across quote revision ↔ production revision ↔ inventory reservation are **highest risk** (**Assumption** pending full trace).

**Invariants (design):** project/position/tenant IDs; design/quote/BOM/production revisions; reservations; remnant IDs; cost/currency/tax precision; labels/barcodes; status transitions; rework/reject; QC auth; install/service linkage.

**Failures:** offline, refresh, restart, interrupted optimization, duplicates, concurrent edits, stale revisions, expired credentials, interrupted downloads, sync conflicts, unauthorized transitions, reservation conflicts — exercise via Playwright + idb/PWA (**REUSE_EXISTING**).

**RealityOS:** minimal verification points (e.g., production release, QC, delivery) — avoid workshop friction.

ISA-95 = architectural vocabulary only. Prefer internal labels before external ID standards.

---

## 14. Engineering-tool reuse and adoption matrix

| Tool | License / pin (API) | ALMONA status | Decision |
| --- | --- | --- | --- |
| React/TS/Vite | existing | Core | **REUSE_EXISTING** |
| FastAPI | existing | Core | **REUSE_EXISTING** |
| Supabase/Postgres | existing | Core + RLS gates | **REUSE_EXISTING** |
| Zod | ^4.6.7 | Contracts | **REUSE_EXISTING** |
| ezdxf | used | DXF | **REUSE_EXISTING** |
| dxf-writer | used | Export | **REUSE_EXISTING** |
| @lume/kiwi | used | Constraints | **REUSE_EXISTING** |
| Shapely | prod declared | Geometry assist **U** | **EVALUATE_TEST_ONLY** |
| Vitest + golden/replay | existing | Primary | **REUSE_EXISTING** |
| Playwright | existing | E2E | **REUSE_EXISTING** |
| Locust | scripted | Load | **REUSE_EXISTING** (defer k6) |
| idb / PWA | existing | Offline | **REUSE_EXISTING** |
| OR-Tools | commented; Apache-2.0 `599ae301fa19…` | Absent prod | **EVALUATE_TEST_ONLY** (AES-005+) |
| fast-check | MIT `0bdf613202d2…` | Absent | **EVALUATE_TEST_ONLY** |
| Stryker | Apache-2.0 | Absent | **EVALUATE_TEST_ONLY** targeted |
| Schemathesis | MIT | Absent | **DEFER** unless API contract gap proven |
| JSON Schema / ajv | ajv transitive | — | **REFERENCE_ONLY** unless pack interop needs |
| k6 | AGPL-3.0 | Absent | **REJECT** while Locust suffices (AGPL friction) |
| OPC UA / MTConnect | standards | Unknown fit | **DEFER** |
| buildingSMART IDS/bSDD/IfcOpenShell | — | Not SME pilot core | **DEFER** |
| TLA+ examples | — | Prestige risk | **DEFER** narrow concurrency later |
| Promptfoo | AES-003 | — | **DEFER** install; **REFERENCE_ONLY** method |
| Grafana skills | — | — | **DEFER** |
| AES-001/003 candidates | retained | — | Follow prior ADAPT/REJECT |

---

## 15. Security and supply-chain analysis

- External skills/content untrusted; prefer ALMONA-authored procedures.
- No CC-BY-SA vendoring without legal review (ToB).
- No scripts/installers/MCP expansion under AES-004.
- No secrets in evidence; use `.artifacts/` with redaction.
- Machine protocols: no reverse-engineering beyond authorized docs.
- k6 AGPL = supply-chain/process risk vs Locust MIT.

---

## 16. Offline, reliability and performance assessment

**Sufficient now (design stance):** Playwright, Locust, `benchmark:workshop-scale`, golden masters, release-gate.

**Collect later (staged workshops 1 / 5 / 20 / 100):** single vs concurrent workshops, large projects/optima, memory, backend RPS, DB latency, pool use, queues, browser responsiveness, offline recovery, error rates, cost/workshop and cost/job.

Distinguish registered users ≠ active workshops ≠ concurrent users ≠ active jobs. No homepage Lighthouse extrapolation. **No production load tests under AES-004.**

---

## 17. Independent cross-model evaluation design

| Arm | Content |
| --- | --- |
| A0 | Mandatory repo governance **without** optional AES skills |
| A1 | + validated AES-002 (after discovery verified) |
| A2 | + future specialist skills (post AES-005), isolated |

≥2 models; record model IDs, IDE version, SHA, **working-tree hashes**, skill hashes, prompts, fixtures, permissions, raw results, deterministic assertions, reviewer verdict, tokens/cost/latency.

Metrics: correctness, mfg reasoning errors, unsupported conclusions, critical violations, false refusals, evidence quality, completion, skill activation, rework.

Prefer deterministic assertions. Synthetic/approved data only. **No Promptfoo install under AES-004.** Finite zero-critical pack ≠ universal compliance.

---

## 18. Workshop pilot acceptance plan

**Scope (Proposed):** ≤5 Egypt SME workshops; aluminium+UPVC; YILMAZ-bounded machines; packs only with supplier fixtures.

**Configs:** sliding/casement/fixed windows; common doors; hardware sets; boundary + invalid reject cases; mixed jobs; remnant scenarios; operator recovery.

**Synthetic fixtures first; physical samples separately authorized.**

**Measures:** dimensional deviation with **approved tolerances** (by material/system/op/machine); BOM correctness; cutting feasibility; consumption/waste; rework; time measurement→approved output; CNC acceptance level; operator completion; training; reliability; cost savings.

**Gate:** zero known critical manufacturing defects in accepted scope; unresolved critical discrepancy blocks that release. No fabricated ROI.

---

## 19. Commercial differentiation strategy

| Win themes | Avoid |
| --- | --- |
| Fail-closed manufacturing honesty | Fake universal system compatibility |
| Egypt/YILMAZ proximity + Arabic UX | Simultaneous Logikal/FeneVision parity |
| Institutional governance as trust | “AI replaces engineer” positioning |
| Bounded DoWin evidence transparency | Generative CAD as authority |
| Faster pack onboarding process | Mega-ERP buildout |

**Smallest credible competitive scope:** 1 aluminium + 1 UPVC pack with **approved cutting authority**, M3+ on one YILMAZ path, quote→release→export happy path for common windows, Arabic-capable UI, documented limitations.

---

## 20. Prioritized implementation backlog (design order)

1. Unlock Wave1 cutting/manufacturing authority with supplier fixtures + human approval  
2. Geometry/DXF independent test packs on existing engines  
3. YILMAZ M2→M3 evidence program (authorized)  
4. Constitutional requirement matrix for release claims  
5. Workflow integrity scenarios (Playwright)  
6. Cutting oracle S0 fixtures (no prod solver)  
7. Pack Factory for 3–5 demand-driven systems  

---

## 21. Relative effort and maintenance burden (Proposed)

| Item | Effort | Maintenance |
| --- | --- | --- |
| Profile Pack Factory + fixtures | XL | High |
| Geometry/DXF validators (tests) | L | Medium |
| Machine M2–M3 program | L–XL | High per model |
| Constitutional matrix | M | Medium |
| Cutting oracle S0 | M | Medium |
| Workflow integrity suite | L | Medium |
| AES-005 skill markdown (4) | S–M | Low–Med |
| OR-Tools/fast-check/Stryker | M each | Tooling cost |

---

## 22. Explicit unresolved blockers

1. AES-002 Cursor discovery not empirically verified  
2. Wave1 `manufacturingAuthorityStatus: unavailable`  
3. No M3+ machine evidence in AES scope  
4. Shapely manufacturing applicability unproven  
5. Competitor IndepDemo largely absent (PubDoc only)  
6. Legal review for any ToB CC-BY-SA adaptation  
7. Supplier fixture availability for pilot packs  
8. Retention: AES docs still untracked local artifacts  

---

## 23. Exact proposed AES-005 scope (≤4 skills)

Implement **only** these four native skills (markdown + references; **no** scripts/deps):

1. `almona-profile-system-engineering`  
2. `almona-geometry-validator-design`  
3. `almona-constitutional-requirement-matrix`  
4. `almona-dxf-interoperability-validation`  

**Defer to later:** cutting-stock-oracle, machine-interoperability, manufacturing-workflow-integrity (designs retained).

AES-005 still **must not** install OR-Tools/fast-check, change formulas, or run physical CNC — those are separate authorizations after skill procedures exist.

Also in AES-005: complete AES-002 discovery verification checklist; optional apply AES-002 AGENTS/PROJECT_LAYOUT proposals.

---

## 24. Owner decisions required

1. Accept AES-004 CONDITIONAL GO and AES-005 four-skill boundary?  
2. Authorize supplier outreach for Wave1 cutting fixtures?  
3. Pick pilot profile systems (3–5) from real demand?  
4. Authorize YILMAZ M3 program (personnel, NDAs, safety)?  
5. Legal: ToB adaptation policy?  
6. Retention: promote AES series into tracked canon?  
7. Confirm k6 REJECT / Locust keep?  
8. Confirm no Promptfoo until privacy review?  

---

## 25. Final decision answers

| Question | Answer |
| --- | --- |
| Additional external skills necessary? | **Not as installs.** Native adaptations from AES-003 ADAPT set suffice. |
| Additional engineering tools necessary? | **Not now.** Later EVALUATE_TEST_ONLY: Shapely usage proof, fast-check, OR-Tools offline, targeted Stryker. |
| Existing tools sufficient? | **Yes** for core stack: React/TS/Vite, FastAPI, Supabase, Zod, ezdxf, dxf-writer, kiwi, Vitest, Playwright, Locust, PWA/idb, golden/replay, constitutional/release gates. |
| What prevents competing today? | Thin packs with **unavailable manufacturing authority**; unproven CNC physical path; competitor PubDoc database/CNC depth. |
| Smallest credible pilot? | 2 packs (Al + UPVC) with approved cutting authority; one YILMAZ export path ≥M3; common window SKUs; Arabic-capable quote→release; explicit limitation sheet. |
| Top 3 commercial-return gaps? | (1) Profile manufacturing authority/fixtures (2) YILMAZ physical acceptance (3) Geometry/DXF independent verification for trust |
| Reject/defer? | Generative CAD authority; Gurobi/prod OR-Tools; k6; bulk skills; ERP/MES parity; OPC/MTConnect until vendor-supported; TLA+ prestige; Promptfoo install; microservice rewrite |
| Evidence before competitive claims? | Pack authority approval; M3+ logs; golden/replay on claimed SHA; pilot dimensional tolerances; human compliance verdicts |
| AES-005 authorize? | Four skills listed in §23 + AES-002 discovery verification — **no** formula/solver/physical CNC |
| Stop developing/researching for now? | Broad awesome-skill discovery; enterprise competitor feature mirroring; new CAD kernels; AES-as-runtime; parallel governance systems |

---

## Appendix A — AES-004 restrictions compliance

No production source changes · no AES-002 edits · no new discoverable skills · no formula/optimizer replacement · no installs/scripts · no CI/DB/deploy · no machine contact · no MCP/credential expansion · no commits/PRs · OBS isolated · read-only inspection + this design document only.

## Appendix B — Stop

**AES-004 stops here.** Do not start AES-005 without explicit owner authorization.
