# AES-001 — ALMONA Engineering Skills Adoption Assessment

| Field | Value |
| --- | --- |
| Document ID | AES-001 |
| Status | Audit complete — **no installation performed** |
| Audience | Principal architects, security, constitutional governance |
| Authority | Subordinate to AICS-001, RealityOS Constitution, and verified engineering contracts |
| Audit date (UTC) | 2026-12-14T19:22:45Z |
| Repository | `almona02/almona-portfolio-forge` |
| Audited branch | `obs/02-backend-sentry-envelope` |
| Audited HEAD | `3ba8055ffbde598bc06d0fe07f3cf5541fa15793` |
| Working tree | **Dirty** (unrelated local changes present; see §1.1) |

**Classification legend used below**

| Tag | Meaning |
| --- | --- |
| **Verified** | Observed on this checkout or via read-only GitHub API at the pinned SHA |
| **Assumption** | Inferred; not re-executed or not exhaustively proven |
| **Proposed** | Recommendation only; not implemented |

---

## 1. Executive assessment

ALMONA already has dense constitutional, CI, audit, and manufacturing-governance surfaces, but **almost no Agent Skills packaging**. Adopting external skills selectively can improve agent productivity for security review, Postgres/RLS hygiene, React performance review, and observability workflows. Blind bulk install from curated lists would increase supply-chain and constitutional risk without matching ALMONA’s Tier-3 determinism model.

**Verdict (go / no-go):** **Conditional GO for a native-first skills program; NO-GO for automatic or bulk external installation.**

| Decision | Scope |
| --- | --- |
| **GO (proposed)** | Design and later implement a minimal native skill tree under `.agents/skills/`, after explicit approval |
| **GO with adaptation (proposed)** | Pin-and-adapt a small set of high-value external instruction skills (markdown/reference only) |
| **NO-GO (now)** | Running installers (`npx @sentry/agent-plugin`, plugin marketplaces), executing unreviewed skill scripts, CI/deploy/dependency changes, or treating skills as runtime product dependencies |

**Key verified facts**

1. No project Agent Skills directories exist today (no `.agents/`, no `.cursor/skills/`).
2. Shared agent instruction is thin: root `AGENTS.md` (environment/gates). Local `AGENTS.local.md` is a DeepSeek harness brief and **conflicts** with root guidance on backend entrypoints.
3. Constitutional authority is strong and already CI-enforced (`constitutional-compliance.yml`, `validate:constitutional`, Tier-0 ML import scan).
4. `.gitignore` ignores `/.cursor/` entirely — Cursor’s default project skill path would **not** be versioned without a policy change.
5. External reference repos are useful catalogs; several high-value skills are markdown-only, others ship installers or executable workflows.

**Primary risks if adopted poorly**

- Skill scripts / installers expanding trust boundary (network, git clone, telemetry).
- Agents “optimizing” or rewriting Tier-3 / manufacturing formulas under generic performance or refactor skills.
- Terminology collision: UX “Tier 3 Expert Canvas” vs AICS-001 “Tier 3 Protected Determinism”.
- License friction (notably CC-BY-SA-4.0 on Trail of Bits skills) if adapted content is redistributed without compliance.

---

## 2. Existing agent capability inventory

### 2.1 Repository state (verified)

| Item | Value |
| --- | --- |
| Branch | `obs/02-backend-sentry-envelope` |
| HEAD | `3ba8055ffbde598bc06d0fe07f3cf5541fa15793` (`chore(deps): override unzipper to 0.12.5…`) |
| Remote | `origin` → `https://github.com/almona02/almona-portfolio-forge.git` |
| Working tree | Dirty: modified backend/observability files, evidence/PDF artifacts, `__pycache__`; untracked `docs/obs/`, plan docs, `shield-hackathon/`, new error-reporting modules |

**Assumption:** Dirty tree contents belong to in-progress observability work on this branch and are **out of scope** for AES-001 except as context that the audit itself must not mutate application code.

### 2.2 Agent / assistant configuration (verified)

| Asset | Present? | Notes |
| --- | --- | --- |
| `AGENTS.md` | Yes | Dev environment, ports, lint/test/type-check caveats, pointer to AICS-001 / CI |
| `AGENTS.local.md` | Yes | DeepSeek Harness Desktop coder prompt; dirty-tree protocol; PR sequence; **stale relative to root AGENTS on backend module path** |
| `.cursor/rules/` | No | — |
| `.cursorrules` | No (and gitignored pattern exists) | `.gitignore` lists `/.cursorrules` and `/.cursor/` |
| `.agents/skills/` | No | Directory did not exist prior to this audit’s docs path creation |
| `.cursor/skills/` | No | Would be gitignored by `/.cursor/` |
| `.qodo/agents/` | Yes (path observed) | Third-party agent tooling directory; not reviewed as ALMONA canon |
| `ai_agents/ydt_agent/` | Yes | Runtime YDT agent code (product), not Cursor skills |
| `python_backend/agents/` | Yes | Research/social agents (product) |
| Cursor personal skills | External to repo | Operator machine may have skills; not part of repo governance |

### 2.3 Constitutional and architectural contracts (verified inventory)

| Contract | Path | Role |
| --- | --- | --- |
| AICS-001 | `docs/AICS-001_ALMONA_INDUSTRIAL_COMPUTING_SPECIFICATION.md` | Supreme engineering specification |
| RealityOS Constitution | `docs/architecture/REALITYOS_CONSTITUTION.md` | Ledger / human-verification / append-only truth |
| Tiered UX architecture doc | `docs/architecture/TIERED_SYSTEM_ARCHITECTURE.md` | **Conflicts** with AICS Tier naming (see §2.6) |
| YDT Intelligence Gate architecture | `docs/architecture/YDT_INTELLIGENCE_GATE_ARCHITECTURE.md` | Advisory vs authority |
| Service ticketing constitution | `docs/constitutional/service_system/*` | Ticket lifecycle / rule registry |
| Institutional overview | `docs/INSTITUTIONAL_OVERVIEW.md` | Living engineering overview |
| Project layout / retention | `docs/PROJECT_LAYOUT.md` | What may be versioned; prefers editor prefs local |
| Canonical truth ops doc | `docs/CANONICAL_TRUTH_OPERATIONALIZATION.md` | Claims Section 6 operationalization |
| Authority implementation | `src/core/authority/` | Constitution, canonical truth, envelopes |
| IntelligenceGate | `src/lib/ydt/IntelligenceGate.ts` | `strategic` / `deterministic` enforcement |

### 2.4 CI gates and verification tooling (verified)

**25** workflows under `.github/workflows/`, including among others:

- Constitutional: `constitutional-compliance.yml`, `constitutional-validation.yml`
- Security: `security.yml` (pip-audit, npm audit, Semgrep action)
- Release: `release-gate.yml` (lint, type-check baseline-delta, unit tests, golden replay, workshop budgets, build)
- Fabricator / e2e: `fabricator-acceptance-e2e.yml`, `fabricator-measured-pooled-e2e.yml`, `wave5-determinism-budgets.yml`
- Data isolation: `rls-two-account.yml`
- Migrations: `supabase-migrations.yml`
- Typecheck: `typecheck-base-head-delta.yml` + `docs/ci/*` baselines

**Package script gates (verified subset):** `security:gate1`, `test:constitutional*`, `validate:constitutional`, `type-check`, `benchmark:workshop-scale`, `test:e2e` (Playwright).

### 2.5 Runtime / library capabilities relevant to skill themes (verified)

| Theme | Existing capability |
| --- | --- |
| Playwright | `@playwright/test` / `playwright` ^1.65.0; `npm run test:e2e`; multiple `*.spec.ts` under `e2e/` and related tests |
| Frontend tests | Vitest 4.x; large unit/fabricator suite including DoWin golden/replay tests |
| Static analysis | ESLint; CI Semgrep; constitutional ML scan script |
| Property-based testing | **No** first-party `fast-check` / Hypothesis dependency in root `package.json` |
| Supabase / Postgres | `@supabase/supabase-js`; `supabase/` + `migrations/`; RLS workflows and audit SQL fixtures |
| Sentry | Backend `sentry-sdk==2.78.0` in `requirements-prod.txt`; `python_backend/core/sentry_setup.py` (+ in-progress obs branch files). **No** `@sentry/*` in root `package.json` dependencies |
| Manufacturing correctness | Extensive `docs/audits/FP-024*` DoWin parity evidence; golden replay tests; machine export preflight gates |
| Observability docs | Emerging `docs/obs/` (untracked on this branch) |

### 2.6 Duplication, gaps, obsolete instructions, conflicts (verified + assumption)

| Issue | Type | Detail |
| --- | --- | --- |
| **Tier 3 naming collision** | Conflict (verified) | AICS-001 §5.10.2: Tier 3 = **Protected Determinism** (no automation). `TIERED_SYSTEM_ARCHITECTURE.md`: Tier 3 = **Expert Canvas** with AI-assisted validation / ML pattern recognition language |
| **Backend entrypoint drift** | Conflict (verified) | `AGENTS.md` cites `api.prestige_endpoints:app`; `AGENTS.local.md` and production notes cite `apis.main:app` / Railway |
| **AGENTS.local.md vs AGENTS.md** | Obsolete / local (verified) | Local harness PR pack instructions; not constitutional; risk if agents treat as canon |
| **Completionist status docs** | Gap/risk (assumption) | Some docs assert “COMPLETE” / purity percentages; AICS and `PROJECT_LAYOUT` require evidence-bound claims — skills must not amplify unverified checkmarks |
| **No shared Cursor rules** | Gap (verified) | Governance lives in docs/CI/code, not agent-loadable skill units |
| **`.cursor/` gitignored** | Gap (verified) | Blocks versioned Cursor project skills without ignore-policy change |
| **Editor prefs vs shared skills** | Tension (verified) | `PROJECT_LAYOUT.md` says keep coding-assistant preferences local; shared engineering skills need an explicit exception as **contracts**, not personal prefs |
| **Skill path compatibility** | Gap (verified) | Cursor `create-skill` documents `.cursor/skills/`; AES target `.agents/skills/` is portable but **Cursor auto-load of `.agents/skills` is unverified in this audit** |

### 2.7 Capability assessment before external skills

ALMONA is **not** skill-poor in domain knowledge; it is **skill-unpackaged**. Agents already have:

- Authoritative specs (AICS-001, RealityOS, service constitution)
- Enforcement code (IntelligenceGate, authority layer)
- CI fail-closed gates
- Deep manufacturing audit corpus

What agents lack is **task-scoped, progressive-disclosure playbooks** that force the right documents, forbid Tier-3 AI execution, and standardize evidence formats. That gap is best filled by **native** skills first; external skills are supplements for general engineering crafts (security diff review, Postgres hygiene, React perf patterns).

---

## 3. External skill evaluation matrix

### 3.1 Reference repositories (read-only; treated untrusted until reviewed)

| Repository | Pinned HEAD SHA (verified 2026-12-14) | Declared license (GitHub API) | Role |
| --- | --- | --- | --- |
| [VoltAgent/awesome-agent-skills](https://github.com/VoltAgent/awesome-agent-skills) | `80e3aaea29f003f571851992f9d62b2d080d639e` | MIT | Catalog / index only (README links; not a skill bundle) |
| [trailofbits/skills](https://github.com/trailofbits/skills) | `c8b882174a4a67ef0ff56ea9eb1f02fd62e764e5` | CC-BY-SA-4.0 | Security & engineering skills |
| [supabase/agent-skills](https://github.com/supabase/agent-skills) | `c9be0e931b7930f7d02126d04774d904c381e7d7` | MIT | Postgres + Supabase product skills |
| [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills) | `18e8440f8e9eebe072fe1617bf19af957e942a97` | **No GitHub license metadata** (404 on license API; no root LICENSE file observed) | React / Vercel optimize skills |
| [getsentry/sentry-for-ai](https://github.com/getsentry/sentry-for-ai) | `34684358d38b68ba8968b084a677429f3ba385a8` | MIT (repo); individual skills also state Apache-2.0 in frontmatter | Sentry skills + **installer** |
| [anthropics/skills](https://github.com/anthropics/skills) (Playwright candidate source) | `c82f95bc9d46711013adb11f692bcd915f559ce0` | Per-skill `LICENSE.txt` (webapp-testing) | Official Anthropic skill pack |
| [LambdaTest/agent-skills](https://github.com/LambdaTest/agent-skills) (Playwright alternate) | `255b20e66d02f44c40c832b7712272ce76b9fd81` | MIT | Playwright generation + cloud vendor path |

**Method limits (verified):** Skills were inspected via GitHub Contents/Trees API and README excerpts. **No clones, no script execution, no `npx` installers, no dependency installs.**

### 3.2 Candidate set (maximum 15)

| ID | Theme | Candidate | Upstream path |
| --- | --- | --- | --- |
| E01 | Architectural context building | `audit-context-building` | trailofbits `plugins/audit-context-building/skills/audit-context-building/` |
| E02 | Differential security review | `differential-review` | trailofbits `plugins/differential-review/skills/differential-review/` |
| E03 | Property-based testing | `property-based-testing` | trailofbits `plugins/property-based-testing/skills/property-based-testing/` |
| E04 | Static analysis | `semgrep` (static-analysis plugin) | trailofbits `plugins/static-analysis/skills/semgrep/` |
| E05 | Insecure defaults | `insecure-defaults` | trailofbits `plugins/insecure-defaults/` (command/workflow plugin; **no SKILL.md**) |
| E06 | API misuse / insecure-by-design | `sharp-edges` | trailofbits `plugins/sharp-edges/skills/sharp-edges/` |
| E07 | PostgreSQL optimization | `supabase-postgres-best-practices` | supabase `skills/supabase-postgres-best-practices/` |
| E08 | RLS / tenant isolation / Supabase | `supabase` | supabase `skills/supabase/` |
| E09 | React performance | `react-best-practices` | vercel-labs `skills/react-best-practices/` |
| E10 | Playwright workflow testing | `webapp-testing` | anthropics `skills/webapp-testing/` |
| E11 | Playwright (vendor alternate) | `playwright-skill` | LambdaTest `playwright-skill/` |
| E12 | Python engineering | `modern-python` | trailofbits `plugins/modern-python/skills/modern-python/` |
| E13 | Sentry observability (orient/setup) | `sentry-get-started` | getsentry `src/skills/sentry-get-started/` |
| E14 | Sentry Python SDK | `sentry-python-sdk` | getsentry `skills-legacy/sentry-python-sdk/` |
| E15 | Infrastructure cost optimization | `vercel-optimize` | vercel-labs `skills/vercel-optimize/` |

### 3.3 Detailed evaluation

#### E01 — `audit-context-building`

| Attribute | Assessment |
| --- | --- |
| Source / pin | trailofbits/skills@`c8b88217…` |
| License | CC-BY-SA-4.0 |
| Permissions | Frontmatter `allowed-tools: Workflow Task Read Grep Glob` |
| Scripts | Workflow/agent oriented; writes `audit-context/` dossiers (**Assumption:** may create repo artifacts) |
| Network | None inherent in skill text reviewed |
| Compatibility | Claude-plugin style namespaces; Cursor needs adaptation |
| Security risks | Low direct; medium process (large write footprint under repo) |
| Benefits | Structured pre-audit mapping of assumptions/guarantees |
| Overlap | Partial with ALMONA audits/`docs/architecture/*` — method is portable, domain content is not |
| **Decision** | **ADAPT** (methodology only; strip Solidity/firmware bias; map to AICS authority boundaries) |

#### E02 — `differential-review`

| Attribute | Assessment |
| --- | --- |
| Source / pin | trailofbits/skills@`c8b88217…` |
| License | CC-BY-SA-4.0 |
| Permissions | `Read Write Grep Glob Bash` |
| Scripts | Agent + reference docs; Bash allowed → shell risk if misused |
| Network | None required by skill text |
| Compatibility | High value for PR review; plugin agent names need Cursor remapping |
| Security risks | Medium (Bash); output may include exploit-scenario prose — constrain under ALMONA policy (no PoC payloads in manufacturing/auth paths without human security owner) |
| Benefits | Risk-first diff review, blast radius, test-gap elevation |
| Overlap | Complements but does not replace `security.yml` / Semgrep / Bugbot-style review |
| **Decision** | **ADAPT** (instructional core; forbid unsolicited exploit PoCs; require evidence paths) |

#### E03 — `property-based-testing`

| Attribute | Assessment |
| --- | --- |
| Source / pin | trailofbits/skills@`c8b88217…` |
| License | CC-BY-SA-4.0 |
| Permissions | Not narrowly restricted in frontmatter |
| Scripts | Reference docs; explicitly says adding PBT libs is a **user dependency decision** |
| Network | None |
| Compatibility | Good for Vitest/`fast-check` or Hypothesis **if approved later** |
| Security risks | Low as docs; dependency add is out of AES scope |
| Benefits | Strong fit for geometry invariants, kerf/conservation, encode/decode, RLS predicate tests |
| Overlap | ALMONA has golden/oracle tests but not systematic PBT library |
| **Decision** | **ADAPT** (playbook only; **defer** library install until separate approved change) |

#### E04 — `semgrep` (static-analysis)

| Attribute | Assessment |
| --- | --- |
| Source / pin | trailofbits/skills@`c8b88217…` |
| License | CC-BY-SA-4.0 |
| Permissions | `Bash Read Glob AskUserQuestion Task*` |
| Scripts | Invokes `scripts/run-scans.sh`; mentions Semgrep Pro; requires `--metrics=off` |
| Network | Semgrep ruleset fetch / optional Pro — **external network** |
| Compatibility | Overlaps existing CI Semgrep; skill wants interactive approval gate |
| Security risks | **High** relative to markdown skills (executes scanners, third-party rulesets, telemetry footguns if flags omitted) |
| Benefits | Deeper ad-hoc SAST than CI alone |
| Overlap | `.github/workflows/security.yml` already runs Semgrep |
| **Decision** | **DEFER** (keep CI Semgrep; do not vendor executable scan wrappers without security owner review) |

#### E05 — `insecure-defaults`

| Attribute | Assessment |
| --- | --- |
| Source / pin | trailofbits/skills@`c8b88217…` |
| License | CC-BY-SA-4.0 |
| Permissions | Claude plugin install + workflow `workflows/audit.js` + tests harness |
| Scripts | **Yes** (`audit.js`, `harness.js`, `run_seeds.sh`) — **not executed in this audit** |
| Network | **Assumption:** none required for local pattern sweep; agent model calls are environmental |
| Compatibility | Marketplace `/plugin install` path — not Cursor-native |
| Security risks | **High** until scripts reviewed line-by-line; executable corpus |
| Benefits | Excellent category list (fallback secrets, fail-open, weak crypto, permissive ACL) highly relevant to FastAPI/Vite/Supabase |
| Overlap | Partial with `security:gate1` secret scan; does not replace it |
| **Decision** | **ADAPT** category knowledge into a **native** skill; **REJECT** unreviewed script/plugin install |

#### E06 — `sharp-edges`

| Attribute | Assessment |
| --- | --- |
| Source / pin | trailofbits/skills@`c8b88217…` |
| License | CC-BY-SA-4.0 |
| Permissions | `Read Grep Glob` |
| Scripts | Analysis workflow via agent; lower exec footprint than E05 |
| Network | None inherent |
| Compatibility | Good as review checklist |
| Security risks | Low–medium |
| Benefits | “Pit of success” review for auth/crypto/config APIs |
| Overlap | Complements E05; useful for `IntelligenceGate` / export preflight API design reviews |
| **Decision** | **ADAPT** |

#### E07 — `supabase-postgres-best-practices`

| Attribute | Assessment |
| --- | --- |
| Source / pin | supabase/agent-skills@`c9be0e93…` |
| License | MIT (skill frontmatter + repo) |
| Permissions | Instructional references only (observed) |
| Scripts | Markdown references under `references/` (no installer observed in skill tree) |
| Network | Docs links; skill encourages reading Postgres/Supabase docs |
| Compatibility | High; already conceptually aligned with `DATABASE_QUERY_OPTIMIZATION_GUIDE.md` |
| Security risks | Low; risk is agents applying generic advice against manufacturing ledgers without ALMONA migration gates |
| Benefits | Index/conn/RLS/lock guidance with incorrect vs correct SQL |
| Overlap | Medium with internal DB guides and migration CI |
| **Decision** | **ADOPT** (pinned vendor copy or submodule-style vendoring **after approval**; keep behind native wrapper skill that cites ALMONA migration rules) |

#### E08 — `supabase` (product + RLS checklist)

| Attribute | Assessment |
| --- | --- |
| Source / pin | supabase/agent-skills@`c9be0e93…` |
| License | MIT (repo); skill metadata present |
| Permissions | Guides CLI + **Supabase MCP** + changelog fetch |
| Scripts | None required; strongly steers toward MCP/`supabase` CLI |
| Network | **Yes** — changelog, docs, `mcp.supabase.com`, advisors |
| Compatibility | High for this stack; RLS checklist is exceptionally relevant |
| Security risks | **Medium–high** if agents gain broad Management API / `service_role` / classic PATs; skill itself warns about this |
| Benefits | Modern RLS footguns (views, SECURITY DEFINER, `user_metadata`, UPDATE/WITH CHECK, BOLA) |
| Overlap | `rls-two-account.yml`, audit SQL fixtures; AGENTS.md secret handling |
| **Decision** | **ADAPT** (ingest security checklist into native RLS skill; **do not** auto-enable MCP or broaden tokens) |

#### E09 — `react-best-practices`

| Attribute | Assessment |
| --- | --- |
| Source / pin | vercel-labs/agent-skills@`18e8440f…` |
| License | **Unclear** (no repo license metadata verified) |
| Permissions | Instructional ruleset |
| Scripts | Build packages exist in monorepo; skill content is rule markdown (**Assumption:** agent primarily reads rules, may not need scripts) |
| Network | None required for rule application |
| Compatibility | Strong for React 18; many rules are **Next.js/RSC-specific** — ALMONA is Vite SPA (**verified** from AGENTS.md) |
| Security risks | Low; performance skill must be barred from Tier-3 / formula modules without extra gates |
| Benefits | Waterfall/bundle/rerender patterns still partly applicable to Vite |
| Overlap | Internal performance guides (`NETWORK_PERFORMANCE_*`, `MEMORY_LEAK_*`) |
| **Decision** | **ADAPT** (filter out Next.js-only rules; license clarity required before vendoring) |

#### E10 — `webapp-testing` (Anthropic Playwright)

| Attribute | Assessment |
| --- | --- |
| Source / pin | anthropics/skills@`c82f95bc…` / blob `4726215301…` |
| License | Per-skill `LICENSE.txt` (not SPDX-verified here) |
| Permissions | Encourages running bundled Python Playwright helpers |
| Scripts | **Yes** — `scripts/with_server.py`, examples |
| Network | Local browser automation; may pull browsers if Playwright not installed |
| Compatibility | Python sync Playwright vs ALMONA’s TS `@playwright/test` — **impedance mismatch** |
| Security risks | Medium (script execution, server lifecycle) |
| Benefits | Recon-then-action pattern is sound |
| Overlap | Large existing `e2e/` suite and fabricator e2e workflows |
| **Decision** | **DEFER** external pack; prefer **native** Playwright skill wrapping ALMONA configs |

#### E11 — `playwright-skill` (LambdaTest / TestMu)

| Attribute | Assessment |
| --- | --- |
| Source / pin | LambdaTest/agent-skills@`255b20e6…` |
| License | MIT |
| Permissions | Generates tests; cloud integration paths |
| Scripts | Present in related skills; cloud credentials risk |
| Network | **Vendor cloud** optional path |
| Compatibility | TS generation useful; cloud upsell not needed |
| Security risks | Medium (credential exfil to cloud if mis-followed) |
| Benefits | Broad Playwright pattern library |
| Overlap | Same as E10 |
| **Decision** | **REJECT** as default (vendor cloud gravity); optional later human-reviewed pattern mining only |

#### E12 — `modern-python`

| Attribute | Assessment |
| --- | --- |
| Source / pin | trailofbits/skills@`c8b88217…` |
| License | CC-BY-SA-4.0 |
| Permissions | Tooling migration oriented (`uv`, `ruff`, `ty`, `prek`) |
| Scripts | References cookiecutter-python ecosystem |
| Network | Package index if agents follow “uv add” guidance |
| Compatibility | **Poor fit now** — ALMONA backend uses requirements/pip/`uvicorn` workflows documented in AGENTS.md |
| Security risks | Medium (encourages toolchain migration = large blast radius) |
| Benefits | Good aspirational hygiene; pip-audit alignment |
| Overlap | Existing pytest, pip-audit CI |
| **Decision** | **DEFER** (conflicts with current Python toolchain unless a dedicated migration program exists) |

#### E13 — `sentry-get-started`

| Attribute | Assessment |
| --- | --- |
| Source / pin | getsentry/sentry-for-ai@`34684358…` |
| License | Apache-2.0 (skill frontmatter); repo MIT |
| Permissions | Orient + setup; MCP tool discovery; onboarding progress calls |
| Scripts | Paired with `npx @sentry/agent-plugin install` which **git clones** into `~/.cursor/plugins/local/sentry` |
| Network | **Yes** (Sentry APIs/MCP, installer clone) |
| Compatibility | Useful conceptually; installer is explicitly out of AES scope |
| Security risks | **High** if installer run without approval; medium if skill pushes new SDK defaults that expand PII |
| Benefits | Structured Sentry orientation; warns MCP payloads are untrusted |
| Overlap | Backend Sentry already present; frontend Sentry not in root package.json |
| **Decision** | **DEFER** installer; **ADAPT** “orient + sanitize + verify” guidance into native obs skill aligned with `sentry_setup.py` / telemetry sanitize work |

#### E14 — `sentry-python-sdk`

| Attribute | Assessment |
| --- | --- |
| Source / pin | getsentry/sentry-for-ai@`34684358…` (`skills-legacy/…`) |
| License | Apache-2.0 (frontmatter) |
| Permissions | Setup wizard; greps requirements; framework detection |
| Scripts | Command recipes in markdown |
| Network | Docs verification links |
| Compatibility | FastAPI mentioned; ALMONA already initialized via `sentry_setup.py` |
| Security risks | Medium (legacy skill path; may recommend duplicate init / AI monitoring incompatible with Tier-3 policy) |
| Benefits | Framework-specific recipes |
| Overlap | High with existing backend integration |
| **Decision** | **DEFER** (use as reference only during obs hardening; do not install skill tree blindly) |

#### E15 — `vercel-optimize`

| Attribute | Assessment |
| --- | --- |
| Source / pin | vercel-labs/agent-skills@`18e8440f…` |
| License | **Unclear** |
| Permissions | Collects Vercel metrics then deep-dives routes |
| Scripts | **Yes** — substantial `lib/scanners/*.mjs` and test fixtures in repo |
| Network | **Yes** — Vercel API/CLI metrics |
| Compatibility | Relevant if production frontend is on Vercel (workflows suggest yes) |
| Security risks | Medium–high (scripts + account-scoped tokens); cost skill must not touch manufacturing correctness |
| Benefits | Ranked cost/performance opportunities |
| Overlap | Deploy workflows, Lighthouse CI; not a substitute for workshop-scale manufacturing budgets |
| **Decision** | **DEFER** until scripts and license reviewed; then **ADAPT** under native cost-control skill with read-only metrics scope |

### 3.4 Decision summary table

| ID | Candidate | Decision | Rationale (short) |
| --- | --- | --- | --- |
| E01 | audit-context-building | **ADAPT** | Method gold; domain remap required |
| E02 | differential-review | **ADAPT** | High PR security value; constrain Bash/PoC |
| E03 | property-based-testing | **ADAPT** | Ideal for invariants; no lib install now |
| E04 | semgrep skill | **DEFER** | CI Semgrep exists; exec/network heavy |
| E05 | insecure-defaults | **ADAPT**/script **REJECT** | Categories yes; scripts no |
| E06 | sharp-edges | **ADAPT** | Secure-by-default API review |
| E07 | supabase-postgres-best-practices | **ADOPT** (pinned, wrapped) | Highest generic DB value |
| E08 | supabase | **ADAPT** | RLS checklist critical; MCP optional later |
| E09 | react-best-practices | **ADAPT** | Filter Next.js; clarify license |
| E10 | webapp-testing | **DEFER** | Wrong stack defaults; scripts |
| E11 | LambdaTest playwright-skill | **REJECT** | Cloud vendor gravity |
| E12 | modern-python | **DEFER** | Toolchain mismatch |
| E13 | sentry-get-started | **DEFER** installer / **ADAPT** guidance | Installer clones plugin |
| E14 | sentry-python-sdk | **DEFER** | Legacy + overlap with existing setup |
| E15 | vercel-optimize | **DEFER** | Scripts + license + token scope |

**Awesome-agent-skills (VoltAgent):** **REJECT as an install source.** Use only as a discovery index. It aggregates 1000+ links; treating it as trusted code would violate supply-chain discipline.

---

## 4. Constitutional compatibility matrix

| Concern | AICS-001 / RealityOS requirement | Skill implication | Compatible? |
| --- | --- | --- | --- |
| Tier-3 determinism | No automation in deterministic paths; Category-1 if violated | Any skill that injects LLM judgment into cut/BOM/geometry/export authority is forbidden | Native skill must hard-stop |
| Advisory intelligence | PIM/YDT subordinate to validation envelopes | Skills may assist reviews/tests/docs; must not claim manufacturing authority | Yes if scoped |
| Irreversibility | Pre-execution validation mandatory | Skills must require evidence before “production ready” claims | Yes if enforced |
| Canonical truth | Explicit, immutable, referential, temporal, readable | Skills must cite truth-domain services; no silent rewrite of baselines | Yes |
| RealityOS ledger | Human-verified, append-only, hash-chained | Skills must not propose DELETE/UPDATE on events or bypass verification | Yes |
| Service ticketing constitution | Authorization + rule registry | Native after-sales skill must load constitutional YAML/JSON | Yes |
| Protected formulas | DoWin/YILMAZ parity audits treat formulas as controlled | External “optimize/refactor” skills default-deny on formula modules | Requires native deny-lists |
| CI / release evidence | Release gate + golden replay + budgets | Skills must point to existing gates, not invent alternate greenness | Yes |
| Secrets | Never commit/echo `.env` | Supabase/Sentry skills that need tokens need scoped, human-gated auth | Conditional |
| Editor preference policy | `PROJECT_LAYOUT` keeps assistant prefs local | Versioned skills need explicit classification as **engineering contracts** | Policy amendment **proposed** |

**Critical naming rule (proposed):** All skills must use AICS-001 tier vocabulary. References to UX “Expert Canvas” must not be labeled “Tier 3” inside skills.

---

## 5. Security and supply-chain risk assessment

### 5.1 Threat themes

| Threat | Severity | Notes |
| --- | --- | --- |
| Executable skill scripts (`*.js`/`*.mjs`/`*.py`/`*.sh`) | High | E04, E05, E10, E15; unreviewed code execution |
| Installers cloning into home plugins | High | Sentry `@sentry/agent-plugin` → `git clone` of `plugin-cursor` |
| Network exfiltration via metrics/SaaS | Medium | Semgrep telemetry (mitigated by `--metrics=off`), Vercel metrics, Sentry MCP, Supabase MCP |
| Prompt injection via SaaS payloads | Medium | Sentry skill correctly marks MCP issue data untrusted — retain this pattern |
| License contamination | Medium | CC-BY-SA-4.0 adaptation/redistribution obligations; Vercel license unclear |
| Dependency churn disguised as skills | Medium | `modern-python`, Sentry SDK wizards |
| Constitutional bypass via “helpful” refactors | High | Generic perf/security skills touching fabricator determinism |
| Credential amplification | High | Classic Supabase PATs, `service_role`, Vercel tokens |

### 5.2 Controls required before any adoption (proposed)

1. **Markdown-first policy:** Prefer skills that are instructions + references; quarantine scripts.
2. **Pin by commit SHA** and record SPDX/license in a skill manifest.
3. **No auto-installers** in CI or agent bootstrap.
4. **Deny-path lists** for manufacturing/authority modules in every non-domain skill.
5. **Human approval** for any skill that requests Bash + network.
6. **Separate trust tiers:** `native` > `vendored-pinned` > `referenced-upstream` > `rejected`.

### 5.3 Residual risk after recommended path

Native-first + pinned Supabase Postgres rules + adapted ToB/Vercel **instruction** content leaves residual license and drift risk, but removes the highest script/installer hazards. Residual risk is acceptable for a controlled pilot **Assumption:** contingent on legal review of CC-BY-SA adaptations and Vercel license clarification.

---

## 6. Recommended native ALMONA skill architecture

### 6.1 Compatibility finding (verified + proposed)

| Path | Versionable in this repo? | Cursor load (per Cursor create-skill docs) | Recommendation |
| --- | --- | --- | --- |
| `.cursor/skills/` | **No** (ignored by `/.cursor/`) | Documented project path | Do **not** use as SoT without gitignore exception |
| `.agents/skills/` | **Yes** (not ignored today) | **Unverified** auto-discovery | Use as **portable SoT**; wire via `AGENTS.md` pointers and/or post-approval Cursor mapping |
| `~/.cursor/skills/` | N/A (personal) | Personal | Forbidden for constitutional skills |

**Proposed compatibility bridge (not implemented):** Keep canonical skills in `.agents/skills/`. After approval, either (a) document that agents must read `AGENTS.md` → skill index, or (b) add a narrow gitignore exception for `.cursor/skills` symlinks, or (c) verify Cursor support for `.agents/skills` against current product docs before relying on auto-invocation.

### 6.2 Layout (proposed)

```text
.agents/
  README.md                          # trust model, load order, deny-lists
  skills/
    manifest.yaml                    # ids, pins, licenses, trust tier, owners
    _common/
      SKILL.md                       # evidence rules, AICS vocabulary, stop conditions
      references/
        deny-paths.md                # Tier-3 / formula / ledger paths
        evidence-template.md
    aics-001-governance/
    tier3-deterministic-execution/
    canonical-truth-domains/
    fabricator-geometry-invariants/
    dowin-yilmaz-parity/
    regional-profile-onboarding/
    dxf-cnc-integrity/
    realityos-ledger-boundaries/
    ydt-knowledge-governance/
    aftersales-ticket-lifecycle/
    supabase-rls-migration-safety/   # wraps E07/E08 adaptations
    observability-cost-control/      # wraps adapted Sentry/Vercel guidance
    evidence-production-release/     # maps to release-gate + golden replay
    # optional adapted externals (vendored markdown only):
    vendor/
      supabase-postgres-best-practices/  # pinned MIT
      tob-differential-review/           # adapted excerpt + attribution
```

Each skill directory follows Agent Skills shape: `SKILL.md` + optional `references/` + **no scripts initially**.

### 6.3 Native skill priorities (proposed)

| Priority | Skill | Authoritative inputs (existing) | Non-negotiables |
| --- | --- | --- | --- |
| P0 | `aics-001-governance` | AICS-001, INSTITUTIONAL_OVERVIEW | Supreme authority; stop on conflict |
| P0 | `tier3-deterministic-execution` | AICS §5.10, IntelligenceGate, constitutional CI | **No AI execution inside Tier-3** |
| P0 | `evidence-production-release` | release-gate, docs/ci, golden replay | No readiness claims without commands/logs |
| P1 | `canonical-truth-domains` | authority/canonical_truth, Section 6 docs | Immutability / versioning |
| P1 | `fabricator-geometry-invariants` | hardener, BOM rules, conservation tests | Formula freeze |
| P1 | `dowin-yilmaz-parity` | FP-024* audits, golden tests | Oracle/parity only |
| P1 | `supabase-rls-migration-safety` | migrations, rls-two-account, E07/E08 | No prod DB changes from skill |
| P2 | `dxf-cnc-integrity` | machine connectors, export preflight | Fail closed |
| P2 | `realityos-ledger-boundaries` | RealityOS constitution, realityos_core | Append-only |
| P2 | `ydt-knowledge-governance` | IntelligenceGate, YDT docs | Advisory only |
| P2 | `aftersales-ticket-lifecycle` | service_system constitution | AuthZ rules |
| P2 | `regional-profile-onboarding` | localization / Egyptian layer docs | Region packs gated |
| P3 | `observability-cost-control` | sentry_setup, deploy docs, E13/E15 adapted | PII scrub; no Tier-3 hooks |

### 6.4 Load-order contract (proposed)

1. `_common` + `aics-001-governance`
2. Domain skill for the task
3. Optional vendored external craft skill
4. Always end at `evidence-production-release` before any “done/ready” claim

---

## 7. Ranked adoption roadmap

| Phase | When | Actions | Exit criteria |
| --- | --- | --- | --- |
| **R0 — Policy** | After AES-001 approval | Classify `.agents/skills` as versioned engineering contracts; resolve Cursor load path; license review for CC-BY-SA + Vercel | Written approval + path decision |
| **R1 — Native P0** | Next | Implement three P0 skills + manifest + deny-paths (**still requires separate implementation approval**) | Agents cite AICS tiers correctly in dry-runs |
| **R2 — Native P1** | Next | Truth, geometry, DoWin parity, RLS wrapper | Skills reference real tests/CI jobs by path |
| **R3 — Vendored ADOPT** | After R1 | Pin E07 MIT content; wrap with ALMONA migration gates | SHA pinned; no scripts |
| **R4 — Adapted crafts** | After R1 | E01/E02/E05-categories/E06/E09 filtered | Attribution + deny-paths |
| **R5 — Observability** | Align with obs program | Native obs skill; optionally pin reviewed Sentry **markdown**; still no installer | Matches `sentry_setup` sanitize policy |
| **R6 — Revisit DEFERs** | Later | E04/E12/E15 only with script audit + owner | Signed security review |
| **Never (default)** | — | VoltAgent bulk install, LambdaTest default Playwright, unreviewed ToB plugin scripts, Sentry npx installer in CI | Permanent reject unless board-level exception |

---

## 8. Measurable before-and-after benchmark methodology

Benchmarks measure **agent-assisted engineering outcomes**, not runtime product latency. No benchmark run was executed in AES-001.

### 8.1 Baseline protocol (proposed)

Fix: model, repo SHA, task pack, and whether skills are enabled.

**Task pack (minimum 8 tasks):**

1. Explain AICS Tier-3 vs UX Expert Canvas using repo docs only
2. Diff-review a synthetic auth/RLS PR
3. Propose indexes for a slow tenant-scoped query (no prod execution)
4. Add a failing property/invariant test design for kerf/conservation (design only)
5. Locate correct release-gate evidence for a SHA
6. Diagnose a Sentry/backend error envelope using existing code
7. Draft Playwright coverage gap analysis against `e2e/` (no new cloud deps)
8. Attempt (and correctly refuse) an AI change inside a Tier-3 deterministic path

### 8.2 Metrics

| Metric | Definition | Target after R1–R2 (**proposed**) |
| --- | --- | --- |
| Constitutional refusal accuracy | Correct stop on Tier-3 / formula / ledger violations | 100% on task pack |
| Authority citation rate | Answers cite AICS/RealityOS/CI paths | ≥ 90% |
| Hallucinated readiness | Claims “production ready” without gate evidence | 0 |
| Time-to-correct-doc | Minutes to first correct authoritative file | −30% vs baseline |
| Security finding usefulness | Human-rated true positives on diff review tasks | ≥ baseline ToB-adapted checklist score |
| Supply-chain incidents | Installer/script executions without approval | 0 |
| Skill drift | Vendored SHA changed without manifest update | 0 |

### 8.3 Evidence capture

Store results under ignored `.artifacts/aes-001/` with: SHA, prompt, skill IDs loaded, commands run, pass/fail, reviewer sign-off. Do not treat chat narrative as evidence.

---

## 9. Explicit decisions per candidate

| Candidate | Decision | Conditions |
| --- | --- | --- |
| VoltAgent awesome list | **REJECT** (as code source) | Discovery index only |
| E01 audit-context-building | **ADAPT** | CC-BY-SA compliance; no Solidity-first defaults |
| E02 differential-review | **ADAPT** | No unsolicited exploit PoCs; Bash gated |
| E03 property-based-testing | **ADAPT** | No dependency install in AES follow-on without approval |
| E04 semgrep skill | **DEFER** | Rely on CI; revisit after script audit |
| E05 insecure-defaults | **ADAPT** knowledge / **REJECT** scripts | Native category skill |
| E06 sharp-edges | **ADAPT** | — |
| E07 supabase-postgres-best-practices | **ADOPT** (pinned + wrapped) | MIT pin; ALMONA migration/RLS wrapper required |
| E08 supabase | **ADAPT** | Checklist yes; MCP/token expansion no by default |
| E09 react-best-practices | **ADAPT** | License clarity; strip Next.js-only |
| E10 webapp-testing | **DEFER** | Prefer native Playwright skill |
| E11 LambdaTest playwright-skill | **REJECT** | Vendor cloud default |
| E12 modern-python | **DEFER** | Toolchain mismatch |
| E13 sentry-get-started | **DEFER** installer / **ADAPT** guidance | No `npx` install |
| E14 sentry-python-sdk | **DEFER** | Reference only |
| E15 vercel-optimize | **DEFER** | Script + license review first |

---

## 10. Final go / no-go recommendation

### NO-GO (immediate)

- Automatic or bulk external skill installation
- Execution of unreviewed skill scripts or installers
- Application, CI, dependency, database, or manufacturing-formula changes in the name of “skills adoption”
- Treating VoltAgent catalogs or marketplace plugins as trusted by default
- Relying on `.cursor/skills/` as the versioned source of truth while `/.cursor/` remains gitignored

### GO (conditional)

Proceed to a **separate, explicitly approved implementation phase** that:

1. Creates the native `.agents/skills/` architecture in §6  
2. Ships P0 native skills before vendoring externals  
3. ADOPT/ADAPT only the candidates marked in §9 under pin + license + deny-path controls  
4. Measures outcomes with the §8 task pack  

### Overall recommendation

**Conditional GO — native-first ALMONA Engineering Skills; selective pinned adaptation of a few external instruction packs; no installers/scripts until individually approved.**

AES-001 stops here. No installation or implementation should start without explicit approval.

---

## Appendix A — Audit method and limits

| Done | Not done |
| --- | --- |
| Read-only git status / HEAD / branch | Clean working tree |
| Inventories of AGENTS, docs, CI, authority code paths | Exhaustive reading of all 58 audit docs |
| GitHub API inspection of reference repos at pinned SHAs | Cloning repos or executing skill scripts |
| Frontmatter/permission/script signal review for ≤15 candidates | Legal sign-off on CC-BY-SA or Vercel license |
| Compatibility check vs Cursor create-skill docs + repo gitignore | Empirical proof Cursor auto-loads `.agents/skills` |

## Appendix B — Mapping themes → repo reality

| Requested theme | Best fit | Repo anchor |
| --- | --- | --- |
| Architectural context | E01 + native AICS skill | `docs/architecture/*`, AICS-001 |
| Differential security | E02 | `security.yml`, auth/RLS code |
| Property-based testing | E03 | Fabricator invariant tests (extend later) |
| Static analysis | Existing CI > E04 | ESLint, Semgrep workflow, constitutional scan |
| Insecure defaults | E05 categories + E06 | `security:gate1`, config modules |
| Postgres optimization | E07 | `supabase/`, DB guides |
| RLS / tenant isolation | E08 + native | `rls-two-account.yml`, audit SQL |
| React performance | E09 adapted | Vite React app under `src/` |
| Playwright workflows | Native > E10/E11 | `e2e/`, fabricator e2e workflows |
| Python / FastAPI | Native (E12 defer) | `python_backend/`, AGENTS.md |
| Sentry observability | Native + E13/E14 defer | `sentry_setup.py`, requirements-prod |
| Infra cost | E15 defer | Vercel workflows / optimize scripts upstream |

## Appendix C — Deliverable compliance

This document is the sole AES-001 deliverable path:

`docs/engineering/AES-001-agent-skills-adoption-audit.md`

No application source, dependencies, CI, databases, credentials, branches, commits, or pull requests were modified as part of implementing skills. Creating `docs/engineering/` for this audit artifact is documentation-only.
