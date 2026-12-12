# FP-029 Wave 5 — Polish & consolidate (evidence)

Do **not** claim manufacturing-ready, WCAG site-wide pass, speedup, or accuracy % without measured evidence in this folder.

## W5-A — Shell

- Canonical shell: `src/layouts/studio/StudioLayout.tsx`
- Route table: `route-table.md`
- Legacy wizard / `/production` / `/projects` redirect into Studio
- `MasterLayout` deprecated/orphan

## W5-B — Design system + a11y

- Dark Gold Prestige tokens remain in `src/styles/prestige-design-system.css`
- Studio axe + keyboard evidence: `StudioLayout.accessibility.test.tsx` → `a11y-studio-axe.json`
- Color-contrast/region disabled in fragment scans (needs browser for full AA) — **not** a full WCAG claim

## W5-C — Honest public surface

- `RouteAwareSEO` inside `BrowserRouter`: per-route canonical URL; `noindex` on studio/login/admin/ops
- `SEO.tsx`: removed unsupported Industry 4.0 / ML / Digital Twin meta claims
- Landing HTML (`public/fabricator-pro-software*.html`) stripped of % accuracy / ROI / certification claims
- Rework sweep: PrestigeLoader, FabricationServices, EnterpriseClientActivation, SalesAcceleration,
  YilmazService, timelineData, Products comments, chatbot badges, dealer-verification, cost-roi,
  public locales — marketing hype neutralized. Internal AICS/tool “certified” and ServiceROIAnalytics untouched.

## W5-D — Determinism + CI budgets

- Golden: `src/tests/fabricator/fp024c13GoldenReplay.test.ts`
- Conservation: provenance + `machineExportPreflight.gate.test.ts`
- Enforced in:
  - `.github/workflows/release-gate.yml` (required Release Gate)
  - `.github/workflows/wave5-determinism-budgets.yml`
- Budget runner: `npm run benchmark:workshop-scale` vs `docs/evidence/wave3/budgets.json` (exit 1 on path/shift fail)

## F-W3-MOCK-1

Containment mock includes `setIdentityScope` / `scopedKey`.
