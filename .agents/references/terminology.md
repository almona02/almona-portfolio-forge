# ALMONA terminology (AES shared reference)

**Not a skill.** Load when labels collide or when classifying work.

## AICS-001 decision tiers (authoritative for governance)

Source: `docs/AICS-001_ALMONA_INDUSTRIAL_COMPUTING_SPECIFICATION.md` §5.10.2

| Label | Meaning | Automation |
| --- | --- | --- |
| **Tier 1** | Authoritative automation (Strategic Gate) | YDT mandatory via `IntelligenceGate.strategic()` |
| **Tier 2** | Collaborative Intelligence (Execution Choice) | YDT + pattern/ML contribution; defined in spec |
| **Tier 3** | **Protected Determinism** | **No** YDT / adaptive intelligence in the deterministic runtime path |

Implementation contract: `src/lib/ydt/IntelligenceGate.ts` (`DecisionTier.DETERMINISTIC`).

## UX product tiers (non-governance)

Source: `docs/architecture/TIERED_SYSTEM_ARCHITECTURE.md`

That document uses “Tier 1/2/3” for **user interaction complexity** (Smart Wizard / Pattern Library / Expert Canvas). Those labels are **not** AICS decision tiers.

| UX label in that doc | Preferred AES phrasing | Must not call |
| --- | --- | --- |
| Tier 1 Smart Wizard | UX Wizard | AICS Tier 1 |
| Tier 2 Pattern Library | UX Pattern Library | AICS Tier 2 |
| Tier 3 Expert Canvas | **UX Expert Canvas** | **AICS Tier 3** |

**Conflict (verified):** The same numeric “Tier 3” string means Protected Determinism in AICS-001 and Expert Canvas in the UX architecture doc. Skills and agents must disambiguate explicitly. Do not silently rewrite either document in AES-002.

## Backend entrypoint vocabulary

| Term | Meaning |
| --- | --- |
| Production / Railway FastAPI target | `apis.main:app` (`python_backend/railway.json`, Dockerfiles) |
| Legacy / alternate module | `api.prestige_endpoints:app` (module still exists; not the Railway startCommand) |
| Local harness notes | `AGENTS.local.md` is **local** guidance; not versioned constitutional authority |

## Evidence labels (required in agent output)

| Label | Meaning |
| --- | --- |
| **Verified** | Observed in this checkout with path, command, or citation |
| **Assumption** | Inferred; not proven in this session |
| **Proposed** | Recommendation; not implemented / not approved |
| **Blocked** | Cannot proceed without human decision or missing evidence |
