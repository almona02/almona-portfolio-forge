# FP-029 Wave 1 — Nominated systems evidence

## Named systems (W1-E)

| Family | `system_pack_id` | Label | Pack source |
|--------|------------------|-------|-------------|
| Aluminium | `caluminium-ps` | CALUMINIUM PS | `CALUMINIUM_PS_PACK` in `src/data/profileSystems/egyptian/caluminium/ps.ts` |
| UPVC | `kompen_60_eco` | Kompen 60 Eco | `KOMPEN_60_ECO` in `src/data/upvc-systems.ts` |

## What is evidence-backed vs blocked

| Artifact | Status |
|----------|--------|
| CALUMINIUM pack profiles | evidence_backed |
| CALUMINIUM dated EGP prices (`CALUMINIUM_PS_PRICING_EVIDENCE`) | evidence_backed |
| CALUMINIUM kerf / trim / cut allowances | **pending_external_fixture** |
| Kompen pack profiles | evidence_backed |
| Kompen dated price schedule | **pending_external_fixture** (omitted — no invented prices) |
| Kompen weld / burn-off as manufacturing authority | **pending_external_fixture** |
| `fabricator_manufacturing_authority_revisions` for either pack | **unavailable** |

## W1-E BLOCK (correct outcome)

Migration `20261212140000_fp029_w1_catalogue_compatibility.sql` does **not** seed
manufacturing authority rows and does **not** stamp an arbitrary `auth.users`
approver. Until a genuine admin approval supplies supplier-backed kerf/trim,
manufacturing release for these packs must fail closed.

ROCK60 remains out of Wave 1.

## Persisted DB evidence (W1-C pgTAP)

Staging re-run captured in `pgtap-execution-transition.log` (`1..9` all ok on
`apnmoevmvihfzcnttctx`). Source: `supabase/tests/fabricator_execution_transition_test.sql`.
