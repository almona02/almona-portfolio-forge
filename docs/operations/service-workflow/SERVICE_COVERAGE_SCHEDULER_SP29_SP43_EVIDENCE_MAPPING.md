# SP-29 / SP-43 — evidence mapping (docs only)

**Status:** Mapping only · **no** runtime change · **no** staging · **no** cron · scheduler remains **disabled** by default  
**Correction (preserved):** `0486e6ea966b3a149f6be1a71c09a151b0085df4`  
**Base freeze:** `211e66f4e8667449af816e80bffad735f2e37544`  
**Correction record:** [`SERVICE_COVERAGE_SCHEDULER_CONTINUATION_CORRECTION.md`](./SERVICE_COVERAGE_SCHEDULER_CONTINUATION_CORRECTION.md)

## Spark independent (do not overwrite)

Spark’s **targeted PASS** against correction `0486e6ea` is preserved as Spark-authored. Do not fold Cursor CONT rows into that PASS, and do not treat missing `SP-*` identifiers in the implementation tree as a product defect — those IDs belong to Spark’s independent battery.

## Historical scenario mapping

| Spark ID | Historical scenario (Spark battery sense) | Correction behavior | Cursor supporting analogue |
|----------|-------------------------------------------|---------------------|----------------------------|
| **SP-29** | A coverage that was paused while the chain advanced, then **resumed**, sorts **before** the stale continuation cursor; on the next **fresh** (cursor-free) scan it must generate its eligible occurrences | After the unfinished chain reaches `complete`, selection is cursor-free; resumed earlier coverages are visited | **CONT-01** — resumed coverage before the old cursor gains occurrences on the next cursor-free wake |
| **SP-43** | After a chain **drains**, a **next-day** scheduled wake must revisit **all** active coverages (Spark fixture: **eight**), not only the stale-cursor tail | Latest relevant `complete` → cursor-free; older incompletes must not reactivate the consumed cursor | **CONT-02** — next-day wake after complete is cursor-free across actives (CONT fixture size ≠ Spark’s eight; same selection rule) |

Cursor CONT evidence (supporting only): `.artifacts/slice0/service-workflow/disposable_coverage_scheduler_continuation_results.json` · **CONT-01…CONT-04 4/4 PASS** at correction `0486e6ea`.

## Pre-correction Spark finding (original artifact)

Independent Spark disposable probes against base freeze `211e66f4` recorded **SP-29 FAIL** and **SP-43 FAIL** (overall **54/56**), which motivated the continuation-selection correction.

| Field | Value |
|-------|-------|
| Original path (Spark run folder) | `C:\projects\_sched_verify\runs\verify1\spark_sched_probe_results.json` |
| LF sha256 | `398e1f7d946e3d2494ccd29559b1aff00ccf8292c8ce070772932df6fc14f229` |
| `impl_sha` in file | `211e66f4e8667449af816e80bffad735f2e37544` |
| SP-29 (historical) | **FAIL** — `resumed P generated 0/91 once` |
| SP-43 (historical) | **FAIL** — `next-day scheduled wake covers all actives; gained=1 missed=7 e.g. 3ff2e483` |

That pre-correction FAIL artifact is **not** Spark’s post-correction targeted PASS; both layers stay distinct.
