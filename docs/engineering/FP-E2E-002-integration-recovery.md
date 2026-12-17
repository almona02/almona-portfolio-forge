# FP-E2E-002 — Application Integration and Operator Workflow Recovery

| Field | Value |
| --- | --- |
| Document ID | FP-E2E-002 |
| Date (UTC) | 2026-12-15T14:30:00Z |
| Worktree | `C:\projects\almona-fp-e2e-002` (isolated) |
| Branch | `engineering/fp-e2e-002` |
| Selected baseline SHA | `059dab538108e3fdd2ca56733a30f0ceee86cc7e` (FP-DXF-002/CLOSE checkpoint) |
| FP-3D-002A checkpoint | **Not used** — owner-approved checkpoint was not created; DXF-002/CLOSE selected |
| Evidence | `.artifacts/fp-e2e-002/` |
| Detached checksum | `.artifacts/fp-e2e-002/evidence-manifest.CHECKSUM.txt` |
| Prior | FP-E2E-001 (`C:\projects\almona-fp-e2e-001`) — authenticated workflow BLOCKED; blockers B1–B8 |
| Manufacturing authority | **unavailable** |
| Commercial (FP-ALU-001) | **SOURCE DATA BLOCKED** |
| Status | **PARTIAL RECOVERY — boot/API/config recovered; authenticated operator workflow remains BLOCKED** |

**Software qualification only — not physical manufacturing certification.**  
No push, merge, deployment, formula/authority/dependency/migration changes. FP-3D-002B not started. True mitres deferred.

---

## Separate verdicts

| Area | Verdict |
| --- | --- |
| Development boot | **PASS** (INT-T01, INT-T02) |
| API integration | **PASS** (INT-T04, INT-T06, INT-T07, INT-T08) |
| Runtime configuration | **PASS** (INT-T05 — canonical `getApiBase`) |
| Authentication | **BLOCKED** — no authorized test environment/account (INT-T09+) |
| Operator workflow | **BLOCKED** — requires authenticated Profile Studio (INT-T09–T14) |
| Browser-local revision integrity | **PASS** at Vitest same-origin lock path (INT-T15); Playwright same-context multi-page **UNVERIFIED** without auth UI |
| Durable server persistence | **UNVERIFIED** |
| Manufacturing authority preservation | **PASS** — remains `unavailable` |

---

## 1. Exact root causes (from FP-E2E-001) and corrections

| ID | Root cause | Correction |
| --- | --- | --- |
| B1 | `resourceBoundary(publicDir)` 404’d Vite `?import` locale JSON under `/locales/…` (files live in project `locales/`, not `public/locales/`) | Exempt development requests with `?import` from the publicDir existence check (`vite.publicResources.ts`). Boundary still 404s missing public machine-readable resources. |
| B3 | Vite proxy `rewrite` stripped `/api` while FastAPI mounts `/api/v2` | Removed rewrite; proxy preserves `/api` → `localhost:8000`. |
| B4 | Competing `VITE_API_URL` / `VITE_API_BASE_URL` and `:8003` vs `:8000` | Canonical `src/lib/apiBase.ts`: prefer `VITE_API_URL`, accept agreeing legacy base, **throw** on contradiction; DEV default empty same-origin base; port **8000**. |
| B5 | Recognition workspace lacked stable hooks | Added `data-testid` / labels on upload, candidates, layers, datum, confirm, save, preview, authority; Tune buttons get `data-testid="open-tuning-studio"`. |
| B6 | Concurrency methodology | INT-T15 exercises same-origin concurrent `commitWorkshopEngineeringRevision` under shared lock; durable/server/device classes remain UNVERIFIED. |
| B2/B7 | No authorized Supabase / E2E credentials / CLI | Documented requirements; **not provisioned** this workstream. Authenticated workflow stays BLOCKED. |

---

## 2. Before / after reproduction

### Boot (B1)

| | Before (FP-E2E-001) | After (this worktree) |
| --- | --- | --- |
| `npm run dev` → `/` | “ALMONA is temporarily unable to load…”; 112–130× `/locales/…json?import` 404 | EN boots (`unable=false`, `dir=ltr`); AR switch → `dir=rtl` / `lang=ar`; `locale404Count=0` |
| Evidence | `almona-fp-e2e-001/.artifacts/fp-e2e-001/boot-probe.json` | `.artifacts/fp-e2e-002/boot-probe.json`, `boot-en.png`, `boot-ar.png` |

### API proxy (B3)

| Probe | Before | After |
| --- | --- | --- |
| `GET :3000/api/v2/health` | 404 | **200** (`proxy-health.txt`) |
| Direct `:8000/api/v2/health` | 200 | **200** |
| `POST :3000/api/v2/profile-import/extract-contours` (synthetic DXF) | 404 | **200**, 3 candidates, net **3500** mm² |
| Invalid upload | — | **400** (`extract-bad.json`) |
| `GET :3000/api/v2/auth/users/me` | — | **401** Not authenticated |
| Wrong port `:8003` health | competing default | Connection timeout (dead competitor) |

### Resource boundary (INT-T03)

| Probe | Result |
| --- | --- |
| `/ai-catalog.json` (missing) | **404** `text/plain` “Not found” — not SPA HTML |
| `/locales/en/products.json` (present under public) | **200** `application/json` |
| Vitest `publicResources.test.ts` | Locale `?import` passes; missing JSON 404 |

---

## 3. Configuration contract

| Rule | Value |
| --- | --- |
| Canonical helper | `getApiBase()` / `isApiAvailable()` in `src/lib/apiBase.ts` |
| Primary env | `VITE_API_URL` |
| Legacy env | `VITE_API_BASE_URL` only if unset primary **or** identical after trim/slash normalize |
| Contradiction | Explicit throw + console.error — no silent routing |
| Development default | `''` (same-origin) → browser calls `/api/...` → Vite proxy → `http://localhost:8000` |
| Canonical local backend | `http://localhost:8000` (`CANONICAL_LOCAL_BACKEND_ORIGIN`) |
| Forbidden | Hard-coded `:8003` fallbacks (removed from DXF/importer/services) |
| Production | Must set `VITE_API_URL`; **not changed** in this authorization |
| Secrets | No service-role / secret keys exposed to frontend |

Consumers updated to import `getApiBase`: recognition workspace, DXF importer, ProfileStudioLite, and the listed `src/services/*Api.ts` modules that previously defaulted to `:8003`.

---

## 4. Authorized test environment requirements (owner action)

Prefer **local non-production** over staging. Do **not** use production customers. Do **not** disable RLS/auth.

| Requirement | Exact need |
| --- | --- |
| Frontend | `npm run dev` on `:3000` with this worktree; optional `PLAYWRIGHT_BASE_URL=http://127.0.0.1:3000` |
| Backend | `python -m uvicorn apis.main:app --host 127.0.0.1 --port 8000` from `python_backend/` |
| Supabase | Local `supabase start` **or** owner-authorized staging project URL + **anon** key only |
| Env (frontend) | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (or publishable) |
| Test accounts | Two password users for multi-tab/tenant checks — `E2E_USER_EMAIL` / `E2E_USER_PASSWORD` (+ optional second pair). Never production. |
| Workshop seed | `npx tsx scripts/e2e-seed-mfg-1018.ts` → `E2E_MFG_PROJECT_ID` / `E2E_POSE_DESIGN_URL` |
| Playwright | Chromium already available; existing `tests/e2e/` + `playwright.config.ts`; `E2E_OPTIONAL` must stay unset/0 for qualification |
| Supabase CLI | Currently **absent** on PATH — install needs separate owner authorization |
| Credentials | **Do not commit**; do not put service-role in Vite env |

Until provisioned: INT-T09–T14 remain **BLOCKED**.

---

## 5. Stable browser interaction

Accessible labels preferred; `data-testid` added only where needed:

- Workspace: `dxf-recognition-workspace`, `-upload`, `-candidates`, `-candidate-*`, `-source-overlay`, `-layers`, `-datum-x/y`, `-datum-error`, `-role`, `-confirm`, `-save-workshop`, `-preview-status`, `-saved-revision`, `-authority`, `-phase`, `-stale`
- System pack: `open-tuning-studio` (+ aria-label)

No workspace redesign.

---

## 6. Operator workflow / geometry / concurrency

| Item | Status |
| --- | --- |
| Sign-in → Profile Studio → … full chain | **BLOCKED** (no auth env). Guards verified: studio routes redirect to `/login`. |
| Geometry | Function-level oracle PASS: fixture A net **3500 mm²**, 60×60 mm, cavity 100 mm² → contour_derived section 0.06 m. **Browser-rendered** mesh measurement **UNVERIFIED**. |
| Track spacing | Fixture-specific; no universal spacing claim. System Studio adjustment **BLOCKED** without auth. |
| INT-T15 | Concurrent same-origin commits preserve distinct revisions (Vitest). Independent browser / durable server: **UNVERIFIED**. |
| Dev auth bypass | **Not used** (not authentication evidence). |

---

## 7. Acceptance gates

| Gate | Result |
| --- | --- |
| INT-T01 Dev boot | **PASS** |
| INT-T02 EN + AR locales | **PASS** |
| INT-T03 Resource boundary | **PASS** |
| INT-T04 Dev proxy → FastAPI | **PASS** |
| INT-T05 Canonical backend config | **PASS** |
| INT-T06 DXF extract via proxy | **PASS** |
| INT-T07 Invalid extract 400 | **PASS** |
| INT-T08 Unauthenticated protection | **PASS** (401 API + login redirect) |
| INT-T09…T14 Authenticated operator path | **BLOCKED** |
| INT-T15 Same-origin revision integrity | **PASS** (Vitest); multi-page Playwright **UNVERIFIED** |
| INT-T16 Engineering regressions | **PASS** — 118 tests / 14 files |
| INT-T17 Manufacturing authority | **PASS** — `unavailable` |

---

## 8. Ranked remaining workflow blockers

1. **Authorized test environment / accounts** (Supabase + `E2E_USER_*` + seed) — gates T09–T14.  
2. **Supabase CLI install approval** (if local path chosen).  
3. **Playwright same-context two-page** concurrency harness on real UI (after auth).  
4. **Browser WebGL/geometry instrumentation** for rendered mesh (optional; function oracle done).  
5. Node `v22.17.0` below engines `>=22.19.0` (low; CI pins newer).

---

## 9. Changed-file inventory

| Path | Role |
| --- | --- |
| `vite.publicResources.ts` | Dev `?import` locale exemption |
| `vite.config.ts` | Proxy preserves `/api` |
| `src/lib/apiBase.ts` | Canonical URL contract |
| `src/lib/publicResources.test.ts` | Boundary + locale import tests |
| `src/components/fabricator/smartscan/DxfProfileRecognitionWorkspace.tsx` | `getApiBase` + testids |
| `src/components/fabricator/smartscan/DXFProfileImporter.tsx` | Canonical API base |
| `src/components/fabricator/tuning/ProfileStudioLite.tsx` | Canonical API base |
| `src/components/fabricator/SystemPackTuningStudio.tsx` | Stable open-tuning testids |
| `src/services/*Api.ts` (14 modules) | Remove `:8003`; use `getApiBase` |
| `src/tests/fabricator/fpE2e002/*` | INT-T05/T15/geometry oracle |
| `docs/engineering/FP-E2E-002-*.md` | This report + Muse packet |

Unrelated FP-3D / ALU worktrees **not modified**.

---

## 10. Verification commands

```text
npx vitest run src/lib/publicResources.test.ts src/tests/fabricator/fpE2e002 \
  src/tests/fabricator/fpDxf002 src/tests/fabricator/fpDxf001 \
  src/tests/fabricator/fpStudio003 src/tests/fabricator/fpStudio001 \
  src/tests/fabricator/fpStudio002 src/tests/fabricator/fpQs001a
# 118 passed / 14 files

npm run type-check
npm run lint -- --quiet
npm run validate:constitutional
```

Network/console evidence under `.artifacts/fp-e2e-002/` (`boot-probe.json`, health/extract logs, `auth-guard.json`).

---

## 11. Rollback

Revert the changed-file inventory on `engineering/fp-e2e-002`. Preserve baseline `059dab53`. Do not delete FP-E2E-001 evidence.

---

STATUS: **PENDING INDEPENDENT VALIDATION.**
