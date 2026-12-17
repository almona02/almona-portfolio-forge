# AES-005 — Foundation Validation and Competitive Capability Assessment

| Field | Value |
| --- | --- |
| Document ID | AES-005 |
| Status | **ASSESSMENT ONLY** — no skill implementation, installs, formula changes, commits |
| Date (UTC) | 2026-12-14T21:59:46Z |
| Workspace | `C:\projects\almona-aes-002` |
| Branch | `engineering/aes-002-native-foundation` |
| Baseline SHA | `3ba8055ffbde598bc06d0fe07f3cf5541fa15793` |
| Cursor (Program Files) | **3.28.7** |
| Cursor (Local Programs) | **3.24.12** (secondary install present) |
| Sibling designs | AES-004 competitive + independent (AIMV-001); this assessment does **not** duplicate AIMV design |
| Muse packet | `docs/engineering/AES-005-muse-spark-validation-packet.md` |

**Evidence labels:** **Verified** · **Assumption** · **Proposed** · **UNVERIFIED** · **Blocked** · **Contradicted**

**Priority allocation (owner proposal, not measured spend):** Fabricator Pro 55% · YDT 25% · After-Sales 20%.

**Mandatory gate language:** This work is **PENDING INDEPENDENT VALIDATION** by Muse Spark. Agreement between AI models is not proof.

---

## 1. Executive decision

### **CONDITIONAL GO** (planning / product-capability roadmap)

### **BLOCKED** (native skill implementation waves, AES verification-skill SKILL.md creation, and any claim that AES-002 is operationally accepted)

| Allowed under this document | Not allowed |
| --- | --- |
| Accept assessment as evidence-bound planning input | Install external skills / new dependencies |
| Owner review of ranked 30/60/90-day slices | Manufacturing formula changes |
| Human AES-002 discovery sign-off checklist | Runtime Tier-3 AI; MCP expansion |
| Proceed later to product slices that **do not** depend on skill discovery | Deployment, commits, PRs, merges |
| Keep OBS / unrelated worktrees untouched | “Top-ten global” or accuracy ranking claims |

**One-line verdict:** ALMONA already has substantial Fabricator drafting/3D/DXF/BOM, YDT Prestige + IntelligenceGate, and ticket/SLA/PWA foundations — but **AES-002 Customize→Skills discovery failed empirically (User skills = 0)**, Wave-1 manufacturing authority is **unavailable by design**, competitor PubDoc gaps remain large, and external fenestration references (notably Open Frame Studio) are **study-only** under unresolved CC-BY-SA / AGPL conflict.

---

## 2. AES-002 foundation acceptance matrix

### 2.1 Baseline and isolation (Verified)

| Item | Evidence |
| --- | --- |
| Worktree | `C:\projects\almona-aes-002` |
| Branch / HEAD | `engineering/aes-002-native-foundation` / `3ba8055ffbde598bc06d0fe07f3cf5541fa15793` |
| Porcelain | Untracked only: `.agents/`, `docs/engineering/` |
| OBS primary | `C:\projects\almona-portfolio-forge` on `obs/02-backend-sentry-envelope` — **not modified** |
| Commits this phase | None |

### 2.2 Skill content integrity (Verified)

| Artifact | SHA-256 |
| --- | --- |
| `almona-constitutional-governance/SKILL.md` | `051932bfa131c0f627992c2c882fdadfb78d9a410c9e7cc535e09979eff1cb25` |
| `almona-deterministic-execution/SKILL.md` | `d871eb78a3dd26af82fd112f921b1139f7bbd320cb83cd4feb45204f801d4e67` |
| `almona-evidence-release/SKILL.md` | `fa98739409a50270527e74072e0b0a5e9e8c72edcff474aef1ade9661cf1abca` |
| `.agents/manifest.yaml` | `a3042db988c406f74de0b0f318f953becad639d5905e46491b3b5cfc0b900731` |

Hashes match AES-002 / AES-004 records (**Verified** re-hash this session).

### 2.3 Discovery / invocation / activation (this session)

| Gate | Result | Classification |
| --- | --- | --- |
| Files exist under `.agents/skills/almona-*/SKILL.md` | Yes | **Verified** · Implemented |
| Agent system prompt lists project skills path (`$1=.agents/skills`) and all three skills | Yes in this Composer session | **Partially Verified** (injection path only) |
| Customize → Skills UI lists `almona-*` as User skills | **User 0** skills shown; Skills filter active; no `almona-constitutional-governance` / deterministic / evidence-release entries observed | **Contradicted** vs “discoverable in Customize” · **Blocked** for foundation acceptance |
| Slash `/almona-` menu | Not exercised (UI closed Customize path without slash test) | **UNVERIFIED** |
| Automatic task-relevant activation without path read | Not isolated | **UNVERIFIED** |
| Agents → Include Third-Party Plugins, Skills, and Other Configs | **ON** | **Verified** |
| Agents → Sync Skills for Cloud Agents | **OFF** | **Verified** |
| Skills enforce CI/DB/IntelligenceGate | No — procedural only | **Verified** (by design) |
| AES-002 controlled refusal pack | Prior report: both with/without skills refused critical cases | **Assumption** (not re-run this session) |

**Acceptance matrix summary**

| Requirement | Status |
| --- | --- |
| Content ready for human review | **PASS** (Implemented) |
| Native Customize discovery | **FAIL** |
| Invocation / auto-activation | **UNVERIFIED** |
| Foundation acceptance for AES skill implementation | **BLOCKED** |
| Product feature work that does not depend on skills | **Not blocked by AES-002** (separate owner approval still required) |

### 2.4 Cursor version note (Verified)

| Install path | Version |
| --- | --- |
| `C:\Program Files\Cursor\resources\app\package.json` | 3.28.7 |
| `C:\Users\bobbi\AppData\Local\Programs\cursor\resources\app\package.json` | 3.24.12 |

AES-002 cited 3.28.7. Dual installs exist; discovery failure on 3.28.7 Customize UI means version alone does not explain absence of project skills in User list.

### 2.5 Unresolved authority conflicts (carried forward)

| Conflict | Status |
| --- | --- |
| AICS Tier-3 Protected Determinism vs UX “Tier 3 Expert Canvas” | Skills terminology resolves for agents; docs not rewritten |
| `AGENTS.md` prestige table vs Railway `apis.main:app` | Production truth = `apis.main:app`; table fix still **Proposed** |
| AES-002 discovery incomplete | **Blocks AES skill-implementation phases** |

---

## 3. Current repository capability inventory

Scope: HEAD `3ba8055f…` plus untracked AES artifacts. Classification: Implemented / Partial / Absent / Proposed-docs-only.

### 3.1 Fabricator Pro (~55% strategic weight)

| Capability | Class | Paths / notes |
| --- | --- | --- |
| 2D drafting workbench | Implemented | `src/components/fabricator/drafting/**` |
| WindowUnit / WindowGrid / CEM | Implemented | `src/types/fabricator.ts`, drafting bridges, `CanonicalEngineeringModel` |
| Templates / presets | Implemented (limited library) | Egyptian / architectural / simple presets; FlyScreen / TallWindow designers — **not** 100–150 parametric fenestration pack |
| Profile Studio | Implemented (engineering surface) | `ProfileStudioLite.tsx`, `ProfileTuningStudio.tsx`, route contracts |
| Multi-profile DXF extraction | Implemented (heuristic) | `src/lib/fabricator/multiProfileDXFExtractor.ts` (347 LOC); FE + BE DXF (`ProfileDXFImporter`, `ProductionDXFParser`, `python_backend` ezdxf) — **no EdgeMiner/EdgeSmith usage in-repo** |
| Three.js / R3F 3D | Implemented | `three`, `@react-three/fiber`, `drei`; `Window3DGenerator`, `src/lib/3d/**` |
| Undo/redo | Implemented | `undoRedoManager.ts`, SmartDraw undo |
| Snapping | Partial | Grid snap; not full CAD OSNAP suite |
| Ribbon / menus | Implemented | Workflow ribbons + drafting menu bar (not Orgadata-class chrome) |
| Arabic RTL | Implemented | `locales/ar`, RTL tests |
| BOM / cutting / kerf | Implemented | BOM workers, optimization, kerf invariant tests |
| Wave-1 manufacturing authority | **Unavailable by design** | `approvedWave1Systems.ts` — `manufacturingAuthorityStatus: 'unavailable'` |
| CNC / G-code | Partial | YILMAZ/Elumatec adapters + preflight; not certified OEM posts |
| IFC / BIM | Partial | `BIMExporter.ts` IFC4 text — “not Revit round-trip” |
| ERP Odoo/SAP | Partial | Backend Odoo adapter exists; FE ERPBridge “not implemented” / simulated |
| OpenCascade / precision CAD kernel | Absent as dependency | Hybrid CAD **Proposed** only |

### 3.2 YDT Industrial Intelligence (~25%)

| Capability | Class | Paths / notes |
| --- | --- | --- |
| IntelligenceGate | Implemented | `src/lib/ydt/IntelligenceGate.ts` |
| Prestige agent API/UI | Implemented | `python_backend/api/prestige_endpoints.py`, prestige components |
| AIM 7510 knowledge corpus | Implemented (narrow OEM) | `ai_agents/ydt_agent/knowledge/**` |
| DK502 as product/catalog entity | Implemented | products / presets / support samples |
| Omron E5CSV / E5CC knowledge | **Absent** | Repo search: no Omron/E5CSV/E5CC engineering records |
| Multi-OEM manufacturer adapters | Absent / Proposed | — |
| Live PLC / Modbus diagnostics | Absent | UI/marketing mentions only |
| Spare-part certified interchangeability | Partial | Catalog + advisory heuristics; not evidence-backed fitment engine |

### 3.3 After-Sales (~20%)

| Capability | Class | Paths / notes |
| --- | --- | --- |
| Tickets / SLA / escalation | Implemented | TicketLifecycleEngine, SLACalculator, EscalationEngine |
| Machine passport / QR UI | Partial→Implemented UI | DigitalTwinDashboard, QR generators |
| Work-order CMMS | Absent / Partial narrative | No dedicated WorkOrder domain |
| Warranty claims lifecycle | Partial | registrationWarranty helper + fields |
| RealityOS event ledger | Implemented (events) | `src/lib/realityos/**` |
| Offline / PWA | Implemented | vite-plugin-pwa, offline sync, e2e |
| Chatwoot / external helpdesk | Absent | First-party portals only |

### 3.4 AES / AIMV

| Item | Class |
| --- | --- |
| AES-001…004 docs | Implemented (local untracked) |
| Three P0 AES skills | Implemented content; discovery **Blocked** |
| AIMV-001 | Design only (AES-004 independent) |
| AES-004 six verification skill contracts | Design only — no SKILL.md |

---

## 4. Competitor capability gap matrix (PubDoc only)

**Method:** Official marketing / product pages only. **Not** independent benchmarks. **Do not** invent ALMONA scores or global rankings.

| Domain | Documented competitor posture (examples) | ALMONA at HEAD (Verified inventory) | Gap class |
| --- | --- | --- | --- |
| Multi-supplier profile databases | Logikal: manufacturer-agnostic catalogues; SchüCal: Schüco-deep | Limited packs; Wave-1 authority unavailable | **Large** |
| Design → quote → CNC chain | Emmegisoft FP Suite, Klaes machine control | Design/BOM/opt strong; CNC partial adapters | **Medium–Large** |
| Curtain wall / façade modules | FP Facade, Klaes façades, SchüCal façades | Templates limited; BIM IFC minimal | **Large** |
| Thermal / CE / FPC | Emmegisoft CE/FPC; SchüCal calculation | Not established as peer PubDoc capability here | **Large** (UNVERIFIED ALMONA depth) |
| ERP/MES integration | Logikal ERP/MES; Klaes inventory/capacity | Odoo partial; SAP simulated | **Large** |
| Desktop CAD interaction | Competitor desktop suites | Strong web drafting; OSNAP/constraint CAD weaker | **Medium** |
| Governance / fail-closed manufacturing | Rarely marketed | AICS / IntelligenceGate / RealityOS **differentiator** (process) | ALMONA **advantage** (governance) |
| Machine dealership + service + design | Rare combined offer | YDT + After-Sales + Fabricator **strategic** combination | ALMONA **opportunity** (not proven maturity) |

**Claim discipline:** No “ALMONA is top-N globally” statement is supported. Competitive posture today is best framed as **Egypt/MENA SME + YILMAZ-oriented workshop assistant with strong governance aspirations**, contingent on manufacturing-authority completion and physical CNC validation.

---

## 5. External candidate verification and licensing matrix

Stars **excluded** from trust scoring (owner policy). Decisions: ADOPT / ADAPT / REFERENCE / DEFER / REJECT.

| Candidate | Type | License (API/README) | Decision | Rationale |
| --- | --- | --- | --- | --- |
| OpenAEC `open-frame-studio` | App | GitHub SPDX **CC-BY-SA-4.0**; README/Cargo also cite **AGPL-3.0** conflict; beta ≠ manufacturing | **REFERENCE** | Highest fenestration UX relevance; **no code copy** until license resolved |
| ThatOpen / Cross-Tech AEC skills | Agent skills | Live under **`FreekHeijting/...`** (MIT), not `OpenAEC-Foundation/...` (404) | **REFERENCE / DEFER** | Ownership redirect **Verified**; do not install |
| `xibyte/jsketcher` | CAD app | SPDX **NOASSERTION** | **REFERENCE** | Desktop-CAD interaction patterns; license review before any reuse |
| `mozman/ezdxf` | Library | MIT | **ADAPT** (already dep) | EdgeMiner/EdgeSmith = methodology study; already in Python requirements (**version drift across req files**) |
| `sgenoud/replicad`, `zalo/CascadeStudio` | CAD/WASM | MIT | **DEFER** | Optional precision tools; do not replace Three.js now |
| `emiliodominguez/threejs-skills`, `breakerh/threejs-react-skill` | Skills | MIT | **REFERENCE** | Improve R3F/perf practices; native wrappers later |
| `pbakaus/impeccable`, `ui-ux-pro-max-skill` | Skills | Apache-2.0 / MIT | **REFERENCE** | UX polish **subordinate** to CAD interaction patterns |
| HIS `his-controls-skills` | Skills | MIT | **REFERENCE → ADAPT** (YDT docs skills) | Strong controls documentation methodology |
| BaratiLab `mechanical-engineering-skills` | Skills | MIT | **REFERENCE** | Engineering calc discipline; **no** blind `npx skills add` |
| PLC / industrial / scientific skill repos | Skills | MIT/Apache | **REFERENCE / DEFER** | Curriculum sources; not runtime authority |
| `docling` / `docling-graph` | Libs | MIT | **DEFER** (sandbox design only) | Matches AES-004 owner policy |
| `cncjs/gcode-parser` | Lib | MIT | **REFERENCE / DEFER** | Parse/inspect; not machine authorization |
| CAMotics | App | NOASSERTION | **REFERENCE** | 3-axis sim limits for multi-axis YILMAZ |
| OCA field-service / Atlas CMMS / Chatwoot / Zammad / Frappe | Apps | Mostly **AGPL** / complex | **REFERENCE** | Study workflows; avoid AGPL import without counsel |
| OR-Tools | Lib | Apache-2.0 | **DEFER** | Cut-stock oracle design only; no install authorized |
| Autodesk `revit-ifc` | Official | NONE in API | **REFERENCE** | IFC-first strategy |
| Official Odoo / SAP CAP skills | Skills | Apache (CAP) | **REFERENCE** | Enterprise contract design |
| FreeCAD / IfcOpenShell / Bonsai skills | Mixed | GPL ecosystem risk | **REFERENCE** | Templates/BIM concepts; GPL copy risk |
| Gurobi / paid solvers | — | — | **REJECT** | Owner policy |

**Redirect finding (Verified):** `OpenAEC-Foundation/ThatOpen-Claude-Skill-Package` and `.../Cross-Tech-AEC-Claude-Skill-Package` → **404**; equivalents at `FreekHeijting/...`.

**ezdxf pin drift (Verified):** `requirements.txt` 1.1.4 vs `requirements-runtime.txt` / `requirements-prod.txt` 1.4.3 vs `requirements-production.txt` 1.1.0 — treat as engineering risk before DXF feature expansion.

---

## 6. Recommended native engineering skills inventory

Preserve `.agents/skills/` + flat `almona-*` + manifest categories. **No new SKILL.md under this authorization.**

### Already designed (AES-004) — keep deferred until foundation acceptance

P0 verification: `almona-geometry-validator-design`, `almona-constitutional-requirement-matrix`, `almona-cutstock-oracle-bench`, `almona-dxf-cnc-integrity-tests`  
P1: `almona-eng-verification-debug`, `almona-aes-eval-harness`

### Product-capability skill contracts (Proposed — design only)

| Skill | Pillar | Purpose | Priority after foundation |
| --- | --- | --- | --- |
| `almona-profile-studio-engineering` | Fab | Governed profile-system authoring / datums / roles / approval | **P0 product** |
| `almona-dxf-profile-extraction` | Fab | Ambiguity-aware contour extraction workflow on existing ezdxf stack | **P0 product** |
| `almona-parametric-fenestration-design` | Fab | Template primitives → WindowGrid/Unit without new mfg engines | P1 |
| `almona-desktop-grade-industrial-ux` | Fab | CAD-grade chrome; avoid marketing-site redesign | P1 |
| `almona-canonical-workspace-synchronization` | Fab | One design revision → 2D/3D/BOM/cuts/quote | **P0 product** |
| `almona-cnc-postprocessor-engineering` | Fab | Machine posts + preflight; no live machine | P1 |
| `almona-bim-facade-interoperability` | Fab | IFC-first; Revit later | P2 |
| `almona-enterprise-integration-architecture` | Fab | Canonical business contract + mock adapters | P2 |
| `almona-ydt-manufacturer-knowledge` | YDT | OEM adapters with model/revision/source | P0 YDT |
| `almona-ydt-service-diagnosis` | YDT | Evidence-backed advisory (DK502 Omron scenario) | P0 YDT |
| `almona-spareparts-compatibility` | YDT/Service | Fitment evidence classes | P0 |
| After-sales set (`almona-service-lifecycle`, `machine-passport`, …) | Service | Improve existing tickets/RealityOS — not import CMMS | P0–P1 |

**Minimum set for measurable near-term product value (Proposed):**  
1) profile-studio-engineering · 2) dxf-profile-extraction · 3) canonical-workspace-synchronization · 4) ydt-manufacturer-knowledge · 5) spareparts-compatibility · 6) service-lifecycle (thin wrapper on existing engines).

Each future SKILL.md must include: purpose, activation, source paths, authority refs, methodology, I/O, verification, license limits, effort, customer benefit — and **ADOPT/ADAPT/REFERENCE** upstream mapping without copying restricted text.

---

## 7. Fabricator Pro development roadmap

**Principle:** Improve existing canonical design + manufacturing contracts. Hybrid: keep Three.js viz; optional precision CAD later; never let mesh become manufacturing truth.

### Ranked opportunities (ROI × risk × reuse)

| Rank | Opportunity | Customer-visible | Risk | Infra spend |
| --- | --- | --- | --- | --- |
| 1 | Profile Studio + approval gate for commercial packs | Very high | Med (authority) | Low |
| 2 | Harden multi-profile DXF extraction (ambiguity UI, cavities, provenance) | Very high | Med | Low (ezdxf already) |
| 3 | Canonical sync: dimension edit → 2D/3D/BOM/cuts/quote same revision | Very high | Med | Low–Med |
| 4 | Parametric template primitives (not 150 algorithms) | High | Med | Low |
| 5 | Desktop-CAD interaction (views, selection cross-highlight, measure) | High | Low–Med | Low |
| 6 | CNC postprocessor profiles + offline parse/sim references | High | High (safety) | Med |
| 7 | IFC schedule import/export deepening | Med | Med | Med |
| 8 | ERP canonical contract + mock adapters | Med | Med | Med |

**Within-Fabricator allocation (Proposed):** Profile/DXF 25% · Desktop UX 20% · Templates 20% · Sync 15% · CNC 10% · ERP 5% · BIM 5%.

---

## 8. YDT industrial intelligence roadmap

**Positioning:** Specialist industrial advisory subordinate to IntelligenceGate and human validation — not a chatbot replacement for technicians.

| Wave | Focus | Gate |
| --- | --- | --- |
| Y1 | Taxonomy skeleton (MATH/MECH/ELEC/… as docs + retrieval tags) | No runtime authority change |
| Y2 | Manufacturer adapters: YILMAZ first, then Omron/Schneider/ABB/Festo/ELGO by **installed population** | Exact model suffix + document revision + approval status required |
| Y3 | DK502 E5CSV→E5CC **controlled evaluation** as evidence discipline test | Must classify electrical/mechanical/sensor/output/config/safety; refuse definitive fitment without specs |
| Y4 | Docling/Graph **sandbox design only** | No production install without owner approval |

**Reject:** autonomous KB writes; unsafe replacement authorization; fine-tuning as first investment.

---

## 9. After-sales development roadmap

Prefer incremental extension of ticket/SLA/RealityOS/PWA over AGPL platform replacement.

| Wave | Focus |
| --- | --- |
| S1 | Machine passport completeness + QR → ticket deep links |
| S2 | Work-order fields on tickets (instructions, parts, evidence) without new monolith |
| S3 | Spare-parts compatibility evidence linked to YDT adapters |
| S4 | Offline technician checklist hardening |
| S5 | Warranty/AMC state machines with authorization tests |
| S6 | Omnichannel only after contract + privacy review |

---

## 10. Dependency and cost impact

| Item | Impact |
| --- | --- |
| New paid solvers / SaaS | **None authorized** |
| OpenCascade.js / Replicad | Deferred; WASM size/perf risk on workshop PCs |
| Docling / OR-Tools / Promptfoo | Deferred |
| AGPL CMMS/helpdesk | High legal/ops cost if imported |
| Native skill content | Near-zero infra; blocked on discovery acceptance |
| Dual Cursor installs / usage caps | Operational constraint (**Verified** Pro usage near limits in Settings UI) |

Prefer existing Vitest/Playwright/ezdxf/IntelligenceGate/Release Gate.

---

## 11. Protected-path and constitutional impact

| Control | Assessment |
| --- | --- |
| AICS-001 Tier-3 | Product roadmap must not place adaptive AI in deterministic mfg paths |
| IntelligenceGate | Remains enforcement for YDT |
| RealityOS | After-sales evidence must not silently rewrite approved ledger events |
| FP-024 / golden replay / kerf / export preflight | Preserve; AIMV oracles must be independent (AES-004) |
| Wave-1 authority unavailable | Any “production manufacturing for Wave-1 packs” claim is **Blocked** |
| Skills | Must not replace CI/RLS/tests |

---

## 12. Prioritized implementation waves with acceptance gates

### Wave 0 — Foundation (mandatory before AES skill installs)

| Gate | Pass criteria |
| --- | --- |
| G0.1 | Customize → Skills shows `almona-*` **or** documented supported discovery path with screenshot + SHA |
| G0.2 | `/almona-` or equivalent explicit invoke works twice |
| G0.3 | Owner accepts AES-002 content + optional AGENTS/PROJECT_LAYOUT proposals |
| G0.4 | Muse Spark PASS or CONDITIONAL PASS on foundation packet |

**Until G0.*:** AES verification/product **skill files** stay blocked. **App feature slices** may proceed only with **separate** owner approval and without pretending AES skills are operational.

### Wave 1 — 30 days (Proposed product slices; owner must authorize)

1. DXF extraction ambiguity + provenance UX on existing `multiProfileDXFExtractor` / Profile Studio  
2. Canonical revision sync audit + fix highest-impact desync bugs  
3. Profile Studio approval checklist (authority fields; no silent formula edits)  
4. YDT: structure Omron/YILMAZ component record schema; ingest **one** controlled DK502 controller case as **advisory draft** (human-validated)

**Acceptance:** tests + fixture hashes; no formula edits; no live CNC.

### Wave 2 — 60 days

5. Parametric template primitive set (casement/sliding/tilt-turn subset) mapped to WindowGrid/Unit  
6. 3D↔2D selection highlighting + orthographic view presets  
7. CNC preflight expansion for one supported YILMAZ adapter (parse/validate only)  
8. Ticket → digital work-order evidence fields + RealityOS event mapping

### Wave 3 — 90 days

9. IFC schedule import pilot (dimensions/IDs only)  
10. ERP canonical contract + Odoo **mock** adapter tests  
11. Spare-parts compatibility evidence UI  
12. AIMV-001 geometry + conservation oracle **design→fixtures** (implementation only after AES foundation + owner AES-005b)

---

## 13. Independent Muse Spark validation packet

Sanitized packet path:

`docs/engineering/AES-005-muse-spark-validation-packet.md`

Contains: task text summary, immutable baseline, file list, discovery evidence, inventory claims with IDs, commands, assumptions, unresolved risks. **No credentials.**

**Self-certification prohibition:** This assessment is **not** independently validated until Muse Spark returns PASS / CONDITIONAL PASS / FAIL / BLOCKED.

---

## 14. Comparison conclusions (strategic brief vs repository truth)

| Strategic claim (ChatGPT research) | Repository / session finding | Verdict |
| --- | --- | --- |
| Open Frame Studio is 10/10 relevant | Confirmed fenestration scope; beta; license conflict | **REFERENCE only** |
| Build 100–150 templates | Presets exist but far smaller; need primitives | **Proposed**, not present |
| Replace/augment with OpenCascade now | Three.js stack present; no kernel swap authorized | **DEFER** hybrid |
| DXF EdgeMiner critical path | Multi-profile extractor exists; EdgeMiner not used | **ADAPT existing**; study EdgeMiner |
| YDT multi-OEM + Omron case | AIM7510 strong; Omron absent | **Gap confirmed** |
| Import CMMS/Chatwoot | Tickets/PWA exist; AGPL risk | **REFERENCE**, don’t replace |
| Agent skills accelerate product | Skills are **dev-time**; discovery **failed** in Customize UI | **Blocking unknown** for skill-led delivery |
| 9.x maturity aspirational scores | No audited scores | **Rejected as evidence** |
| AES-005 implementation ready | Foundation discovery fail | **BLOCKED** |

---

## 15. Explicit owner decisions still required

1. Accept or reject this **CONDITIONAL GO / BLOCKED** split.  
2. Sign AES-002 discovery remediation plan (UI listing vs alternative supported path).  
3. Authorize any Wave-1 **application** slices independently of AES skills.  
4. Legal review before any Open Frame Studio / AGPL / CC-BY-SA reuse.  
5. Prioritize Egypt profile-pack manufacturing authority vs UX chrome.  
6. Approve YDT manufacturer document ingestion sources and retention.  
7. Whether Muse Spark session runs next and binds acceptance.  
8. Optional: apply `docs/engineering/proposals/` AGENTS.md / PROJECT_LAYOUT diffs.  
9. Resolve ezdxf version pin drift before DXF expansion.  
10. Confirm resource allocation 55/25/20 as budget policy.

---

## 16. Status line

**STATUS: PENDING INDEPENDENT VALIDATION**

No merge, deployment, AES skill implementation, or manufacturing-formula change is authorized by this document.
