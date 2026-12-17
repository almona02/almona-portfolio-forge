# DO-3 staging acceptance — Spark **`STAGING PASS`**

**Recorded:** 2026-11-20  
**Scope:** Staging verification only · **no** production · **no** merge · **no** scheduler · **no** migration reapply · **no** runtime change  
**Accepted / frozen implementation:** `3f6618c4824bfa084ce97a2e7a69541f123de0f1`  
**Preview source:** `bce2b09d0f9dbdf5ff90ab9f662934d455e94e6b` (docs stamp + copy-only helper + LOCAL PASS; runtime intent = frozen impl)  
**Immutable preview:** `dpl_fRErQGGeS581FjwidsYSd3rAASUi` @ `https://almona-portfolio-forge-k2k49viuj.vercel.app`  
**Proposal tip / stamp:** `fd0387c8` / `830ddf15` (B-DO3-1)  
**Migration stamp:** `20261120201710` / `service_daily_ops_do3_customer_workspace`  
**Local acceptance:** [`SERVICE_DAILY_OPS_DO3_LOCAL_ACCEPTANCE.md`](./SERVICE_DAILY_OPS_DO3_LOCAL_ACCEPTANCE.md)  
**Copy-only helper (separate):** `2e3d90c68adf2407b2d7022550c11c0d294b9f47`

---

## 1. Verdict (Spark-authored — preserved; do not overwrite)

| Field | Value |
|-------|-------|
| Status | **`STAGING PASS`** |
| HTTP journey | **19/19** |
| Browser journey | **13/13** |
| Final state | **4/4** |
| Staging ref | `apnmoevmvihfzcnttctx` (`almona02-staging`) |
| Forbidden production | `shfsebdncjnncqqnewfj` (untouched) |

Authoritative Spark artifacts (**do not overwrite**):

- `C:\projects\_do3_verify\runs\verify2\spark_do3_staging_http.json`
- `C:\projects\_do3_verify\runs\verify2\spark_do3_staging_browser.json`
- `C:\projects\_do3_verify\runs\verify2\spark_do3_staging_final.json`
- verify2 `shots/` + scripts

Handoff mirrors: `C:\projects\_almona_handoff\do3-staging-verification\evidence-preserved\verify2\`

Deliberate writes during verification (in-scope, inventoried for cleanup):

1. API accept on revision `…000052` (`spark_do3_staging_http.json`)
2. UI accept on revision `…000051` (`spark_do3_staging_browser.json`; run-2 idempotent re-accept)

---

## 2. Runtime / deployment bindings

| Binding | Value |
|---------|-------|
| Implementation | `3f6618c4824bfa084ce97a2e7a69541f123de0f1` |
| Preview source | `bce2b09d0f9dbdf5ff90ab9f662934d455e94e6b` |
| Deployment | `dpl_fRErQGGeS581FjwidsYSd3rAASUi` |
| Staging project | `apnmoevmvihfzcnttctx` |
| Migration stamp | `20261120201710` |
| Migration LF sha256 | `55b02c37e82a89ed8dfe203718181b45215a8af419a791b1fabe22f5408e6e7c` |
| `get_customer_daily_ops_workspace` def sha256 | `e6ccd6beac16957f06ae202f6f24b4937ece12d7cd9cf218fd06f1bbd06618f2` (**operator-claimed**) |
| `resolve_customer_ticket_focus` def sha256 | `5aaf7038a6b70ae00d123a72e20bd25e027ab6d19acb4ae8694f7f353298770f` (**operator-claimed**) |
| Grants | anon EXECUTE **false** · authenticated **true** |

---

## 3. Evidence attribution

| Layer | Attribution | Result |
|-------|-------------|--------|
| Staging HTTP (Auth + PostgREST) | **Spark independent** | 19/19 |
| Staging browser on immutable preview | **Spark independent** | 13/13 |
| Final read-only state | **Spark independent** | 4/4 |
| Operator apply / preview / fixtures / Auth provision | Cursor | APPLY_VERIFY + handoff |
| Local Cursor disposable / Vitest / stubbed browser | Supporting / local only | 21/21 · 8/8 · 10/10 HTTP-stubbed · **not** a substitute for Spark |

---

## 4. Explicit limitations / non-blocking backlog (travel with the PASS)

1. **Operator-claimed function-definition hashes:** Spark has no `pg_proc` over REST; def sha256 values above remain **operator-claimed**, corroborated by applied migration LF identity, grant checks, and exact staging behavior (HTTP/browser/final).
2. **Unrelated UI observation A — `workspace_snapshots` autosave 404:** Browser journey observed a pre-existing UI-pref POST to `workspace_snapshots` returning **404** (DO3B-RO-01). Non-blocking backlog; not a DO-3 product defect; do not “fix” under this closeout.
3. **Unrelated UI observation B — static HTML `dns-prefetch` to production:** Preview `index.html` still carries a static `dns-prefetch` to `shfsebdncjnncqqnewfj`; runtime JS binds **staging only** (`apnmoevmvihfzcnttctx`). Non-blocking backlog; not a DO-3 binding failure.

---

## 5. Operational closeout status

| Step | Owner | Status |
|------|-------|--------|
| Staging PASS recorded | This document + Spark verify2 evidence | **Recorded** |
| Cleanup inventory | `evidence-preserved/spark_do3_cleanup_inventory.json` | Exact IDs inventoried |
| Fixture + access retirement | Cursor operator | **COMPLETE** — `OPERATOR_CLEANUP_RECEIPT.md` / `CLEANUP_EXECUTION.json` (2026-11-20T20:47:13Z) |
| Zero-confirm | Spark | **COMPLETE** — `SPARK_ZERO_CONFIRM.json` (`operational_closeout: COMPLETE`; sha256 `0ce8fc18…`) |
| Closeout record | Operator | [`DO3_STAGING_CLOSEOUT.md`](./DO3_STAGING_CLOSEOUT.md) — **CLOSED** (evidence unchanged) |

**This acceptance does not authorize** production, merge, scheduler, migration reapply, runtime change, or unrelated UI fixes.
