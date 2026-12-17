# Dependency audit (PR4) — 2026-12-13

`npm audit --package-lock-only --ignore-scripts --json` **exit 1**.

Severity totals (lockfile only): **critical 0, high 2, moderate 6, low 0, info 0** (8 findings). October 23 brief (3 critical / 17 high / 27 moderate) is stale.

## Already on current HEAD

- `dompurify` is **3.5.1** (past 3.4.17). Malicious-markup regression: `src/lib/sanitize/dompurify.ticketHtml.test.ts`.
- `@storybook/*` is **not** a dependency of this package.json; 10.6.0→10.6.3 does not apply.

## Remaining high (not force-fixed)

| Advisory path | Range | Reachability |
|---------------|-------|----------------|
| `exceljs` → `unzipper` Zip Slip | `unzipper` ≤0.12.4 | `exceljs` is a production dependency used for profile/Excel import (`src/lib/import/ProfileImporter.ts`, `src/utils/excelImport.ts`). Zip Slip is a **file-write** class of bug in unzipper; browser import of xlsx is not established as the same sink. **No `npm audit fix --force`.** Compatible unzipper override not applied in this PR (would rewrite the lockfile). |

## Python

`pip-audit -r python_backend/requirements-prod.txt` was not run in a disposable Python 3.11 env on this host in this PR. Status: **not established**.

## Policy

Lockfile and existing `overrides` were not rewritten. No blanket upgrades.
