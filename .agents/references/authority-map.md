# Authority map (AES shared reference)

**Not a skill.** Load to resolve which document or control wins.

## Supreme / constitutional

| Rank | Asset | Path |
| --- | --- | --- |
| 1 | AICS-001 | `docs/AICS-001_ALMONA_INDUSTRIAL_COMPUTING_SPECIFICATION.md` |
| 2 | RealityOS Constitution | `docs/architecture/REALITYOS_CONSTITUTION.md` |
| 3 | Service ticketing constitution | `docs/constitutional/service_system/` |
| 4 | Institutional overview (living) | `docs/INSTITUTIONAL_OVERVIEW.md` |
| 5 | Project retention / layout policy | `docs/PROJECT_LAYOUT.md` |

Skills sit **below** all of the above. If a skill conflicts with a constitutional document, the constitutional document wins and the conflict must be reported as **Blocked** for human resolution.

## Enforcement (authoritative; not skills)

| Control | Path / command |
| --- | --- |
| IntelligenceGate | `src/lib/ydt/IntelligenceGate.ts` |
| Authority / canonical truth code | `src/core/authority/` |
| Constitutional CI | `.github/workflows/constitutional-compliance.yml`, `constitutional-validation.yml` |
| Constitutional scripts | `npm run validate:constitutional`, `npm run test:constitutional:ml-scan`, `npm run test:constitutional:deterministic` |
| Release gate | `.github/workflows/release-gate.yml` |
| Typecheck semantics | `docs/ci/README.md`, `npm run type-check` |
| RLS isolation proof | `.github/workflows/rls-two-account.yml` |
| Security scans | `.github/workflows/security.yml`, `npm run security:gate1` |

## Instruction authority (development agents)

| Asset | Authority class | Version-controlled? |
| --- | --- | --- |
| `AGENTS.md` | Shared engineering bootstrap | Yes |
| `.agents/**` | Shared engineering contracts (AES) | Yes (intended) |
| `AGENTS.local.md` | Local harness / machine-specific | Local / not constitutional |
| Personal Cursor rules / `~/.cursor/skills` | Personal editor preference | Local |
| `docs/architecture/TIERED_SYSTEM_ARCHITECTURE.md` | UX architecture narrative | Yes — **subordinate** to AICS for tier governance language |

## Backend entrypoint resolution (verified at AES-002 baseline)

| Source | Statement |
| --- | --- |
| `python_backend/railway.json` | `uvicorn apis.main:app ...` |
| `python_backend/Dockerfile` / `.realistic` / prod variants | `apis.main:app` |
| `AGENTS.md` table “Running services” | Still lists `api.prestige_endpoints:app` (**stale relative to Railway**) |
| `AGENTS.md` caveats | Notes Railway uses `apis.main:app` |
| `AGENTS.local.md` | Uses `apis.main:app`; notes docs/prestige drift |
| `README.md` | Mentions both; notes descriptor-specific deploy entry |

**Resolution for agents:** Prefer deployment descriptors and Docker/Railway for production truth (`apis.main:app`). Treat `prestige_endpoints` as an alternate/legacy module unless a specific task proves otherwise. Propose `AGENTS.md` table fix separately; do not silently rewrite constitutional docs.
