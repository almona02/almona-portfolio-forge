# First-Pilot Cutover — CB-1: production Railway auto-start suppression (proposal for review)

**Status: CB-1 stays OPEN. This is a proposal for Spark's review. It is not accepted, not authorized and execution is not requested.** The watch-pattern hold recorded at amendment §8.1 is **not accepted and not authorized for production** (approver, 2026-12-03); it is not rehearsed here and no suppression experiment was added to the Option P rehearsal. No production setting was changed or read for this file, no branch was pushed, nothing was merged. Production inputs are the read-only recordings already in amendment §7.2. Nothing below adopts Option P, and nothing below touches the X-7 disposition ([`FIRST_PILOT_CUTOVER_X7_DISPOSITION.md`](./FIRST_PILOT_CUTOVER_X7_DISPOSITION.md)), P-6 or C-3.

## 1. The blocker, restated with new measurements

Production `almona-portfolio-forge` (`15f6ec34-8920-4686-90ca-ee5b90fc6f1d`, env `production`) follows branch `main`, has `checkSuites: true` ("Wait for CI") and **no `watchPatterns`** (amendment §7.2). Every recent deployment was created within seconds of a `main` merge (`e7a960f3` merged 13:47:53Z, deployment created 13:47:56Z). Merging #159 at T4 would therefore create a production deployment, ending L4 before SR-open (Decision Sheet W7) and putting a privileged Storage writer in front of the smoke.

New, read-only (GitHub, this repo): with "Wait for CI" the record appears at once but the **start is delayed until every GitHub Actions check suite on the commit has concluded**. On the last three `main` pushes (first-attempt `push` workflow runs, first run created to last run updated) the suites concluded after **908 s** (`e7a960f3`, 9 runs), **859 s** (`13faec98`, 9 runs) and **1042 s** (`ce78d8d4`, 13 runs). Railway documents the wait state as `WAITING`, a failing workflow as an immediate skip, and a two-hour cap after which the deployment is skipped. So an unwanted deployment would be **visible within seconds and would start up to about 15 minutes later**; the check must not stop at "no deployment running after 2 minutes" (amendment §8.1 H-2).

## 2. What the Railway control plane documents (basis for this proposal)

| # | Statement | Source |
|---|---|---|
| D1 | `connect-service-source` with `commitSha` pins the service to one commit: "the service deploys exactly this commit and pushes to the branch no longer deploy it, **until the source is connected again without `commitSha`**". It "builds immediately". By default it applies to the service **in all environments**; `staged: true` with `environmentId` limits it to one environment and nothing builds until `accept-deploy` | Railway MCP tool contract (`connect-service-source`, `accept-deploy`) |
| D2 | `update-service` changes "apply on the service's next deployment (use `redeploy` to apply immediately)", including `watchPatterns` | Railway MCP tool contract (`update-service`) |
| D3 | Watch paths: changes that match no pattern "skip creating a new deployment" | `docs.railway.com/builds/build-configuration` |
| D4 | "Disable automatic deployments": the Disable control stops deploying on new commits; "Deploy Latest Commit" deploys the latest commit of the connected branch manually | `docs.railway.com/deployments/github-autodeploys` |
| D5 | Wait for CI: deployments sit in `WAITING` until all GitHub Actions check suites on the commit finish; a failing workflow skips the deployment; after two hours unfinished suites skip it | same page |
| D6 | `list-deployments` can filter on `WAITING`, `QUEUED`, `NEEDS_APPROVAL`, `INITIALIZING`, `SKIPPED`, `BUILDING`, `DEPLOYING`, `SUCCESS`, `FAILED`, `REMOVED`, `CRASHED`, `REMOVING`, `SLEEPING` and reports who triggered each | Railway MCP tool contract |

Rehearsal evidence that the pin mechanism behaves as documented on the **staging** service (`optionp-staging-rehearsal/`): `connect-service-source` with a `commitSha` switched `slice0-api` to `fbced95d`, created the deployment **8.2 s after the call** (16:30:26.7 → 16:30:34.8Z) and reached `/health` 200 after **234 s**; connecting back to the original branch and commit restored the source with **no diff** against the recorded original on the recorded compares (`cfg_compare_after_source_restore.json`, `cfg_compare_final.json`; the packet counts three reads). What this does **not** show: a push to a pinned branch, unpinning to a branch head, or `checkSuites` handling (staging has no `checkSuites`).

## 3. The four recorded uncertainties (amendment §8.2) and where each stands

| # | Recorded uncertainty | Resolution | Status |
|---|---|---|---|
| 1 | The control plane may be unable to return `watchPatterns` to the original "absent" state, so "restore exact original" could fail | The proposal below **does not touch `watchPatterns`**; they stay absent. The equivalent question moves to the source block and `checkSuites`: pin and unpin must return `{repo, branch: main}` with **no `commitSha`** and `checkSuites: true`. Staging shows exact source restore (section 2) but cannot show `checkSuites`, because slice0 has none | **Reduced to staging test T-3** (`checkSuites` survives pin and unpin); not resolved by documentation |
| 2 | `SKIPPED` with `checkSuites: true`, and whether a `SKIPPED` deployment can be redeployed to build **its own** commit | **Eliminated.** M1 creates no skipped deployment and relies on none: the candidate is deployed by the explicit unpin (which builds the branch head, the merge commit), not by redeploying a skipped record | Eliminated by mechanism; residual (does a real push to a pinned branch create nothing?) is **staging test T-2** |
| 3 | The config change might itself deploy, and the event window might be too short | **Resolved.** `watchPatterns` changes do not deploy (D2). The **pin does deploy** (D1), so it is timed where a deployment of the same commit is acceptable (T-1, section 4) and its event window is measured: record created 8.2 s after the call, healthy at 234 s (section 2) | Resolved by documentation plus staging measurements; production timing re-measured at T-1 |
| 4 | Check-suite waiting could delay the deployment past the point where the check looks | **Resolved by changing the observation rule.** The record appears in `WAITING` within seconds (§7.2: 3 s) and `list-deployments` can list it (D6). H-2 below is not complete until all suites on the merge commit have concluded **and** five more minutes pass with no deployment record of any status; the expected span is 14 to 17 minutes (859 s, 908 s and 1042 s measured) and the cap is two hours (D5). A `WAITING` deployment is removed before it starts | Resolved for the observation rule; whether `WAITING` deployments show up in `list-deployments` on a pinned service is confirmed in **T-2** |

Net: uncertainty 3 is resolved, 2 is eliminated (with one residual), and 1 and 4 each leave one question that only a staging push can answer. **Execution is therefore not requested.**

## 4. Proposed mechanism M1: commit pin, explicit unpin as the candidate deploy

| Step | When | Action | Verification (observer repeats each) |
|---|---|---|---|
| **H-0** | T-1 | Record `describe-service` JSON for production (SHA-256), the live deployment ID (the rollback target), the list of **environments** in the project, `checkSuites`, the absent `watchPatterns`, the staged-changes list (must be empty), the Railway project member list (everyone who can redeploy), and the check-suite workflow list for `main` | JSON hash recorded; staged changes empty; environments listed |
| **H-1** | T-1, after the T-1 checklist and before GO-0; a recorded production configuration change | Stage the pin: `connect-service-source` `repo almona02/almona-portfolio-forge`, `branch main`, `commitSha` = the full SHA of the commit running in production (`e7a960f3…`), `staged: true`, `environmentId` = production, so the diff is reviewable. Then `accept-deploy` for that environment. The pin builds **the same commit that is running**, so the deployment is a redeploy of identical code; re-record the **new** live deployment ID as the rollback target | Before accept: staged diff is exactly the source pin. After: deployment `SUCCESS`, **its commit equals the pinned full SHA (read from `list-deployments`; CB1-S 5.1 found a pin that deployed the branch head)**, `describe-service` differs from H-0 only by `source.commitSha` (and the deployment ID), `/health` per-check table equals the N-2 record |
| **H-2** | T4, after the merge | No Railway action. Observe: at merge +1 min, +5 min, **and when every check suite on the merge commit has concluded (expected about 15 minutes) plus 5 minutes**, run `list-deployments` for the service with no status filter and with `WAITING`, `QUEUED`, `INITIALIZING`, `BUILDING`, `DEPLOYING`, `NEEDS_APPROVAL`, `SKIPPED`. Also `N5` (non-200) | **Pass: no deployment record newer than H-1 in any status.** Any record: remove it at once (a `WAITING` record before it starts) and take the T4 rollback row (Decision Sheet §7) |
| **H-3** | RO-2 | `connect-service-source` same repo, `branch main`, **no `commitSha`**: this unpins and builds the branch head, which is the merge commit. This **is** the candidate deployment, so it replaces "deploy the candidate". Record the new deployment ID and its commit SHA | new deployment `SUCCESS`; deployed SHA equals the merge commit; `describe-service` equals H-0 **except** the deployment ID; if `checkSuites` differs, re-enable "Wait for CI" in the dashboard and re-read; the final diff against H-0 must be empty or the approver records a named waiver |
| **H-4** | any abort or rollback before RO-2 | **Do not unpin.** Redeploy the recorded T-1 deployment ID (`redeploy` with that ID); keep the pin until the approver confirms the state of `main`. Unpinning with a merged `main` would deploy the merge commit | live deployment equals the recorded ID; config equals H-1 state |

**Freeze effect (stated, not hidden).** Between H-1 and H-3 no push to `main` deploys the backend, including unrelated hotfixes. That is intended for the window but needs an owner decision on when T-1 happens.

### 4.1 Alternative M2: disable automatic deployments (documented, dashboard only)

Use D4: Disable at H-1, re-enable at RO-2, then "Deploy Latest Commit" (builds the merge commit). Advantages: no deployment at H-1 and no source change. Costs: the toggle is not shown in `describe-service` output (the staging config has no such field), so the **state is verified only from the dashboard** by the observer, and re-enabling does not by itself say whether a skipped push gets deployed. It is the fallback if T-3 shows the pin cannot be unpinned exactly. Not preferred, because its verification is weaker.

### 4.2 The watch-pattern hold (amendment §8.1): not recommended

Of the four uncertainties it leaves 1 (restoring an absent `watchPatterns` through a tool that only sets values), 2 (`SKIPPED` redeploy semantics) and the ordering of `WAITING` versus skip unanswered by any documentation read, and it needs a production edit whose restore cannot be shown exact. It stays recorded, unaccepted.

### 4.3 Other start paths (inventory, T-1.11)

The pin governs the GitHub push trigger only. Anyone with Railway access can still redeploy or create a deployment; that is held by L6 and the member list in H-0. Variable changes in the dashboard stage a deploy and need an explicit apply; none is planned. **GitHub workflows:** the amendment §2.5 row "GitHub workflows with secrets: none reference secrets" is imprecise for the RC: `production.yml` and `vercel-deploy.yml` run on `main` pushes and use `DOCKER_*` and `VERCEL_*` repository secrets (Docker Hub image push, Vercel production deploy). Neither reaches Railway or the database (the backend deploy step only prints instructions), so they are **not** a Railway start path, but the T4 Vercel deploy may be triggered by them as well as by Vercel's own integration, and the inventory wording should say so.

## 5. Staging test CB1-S (separately authorized; executed 2026-12-03 after the X-7 package finished; results in 5.1)

Purpose: answer T-2 and T-3 and nothing else, on the staging service `slice0-api` only, with an exact restore to the recorded original (`staging_source_config_ORIGINAL.json`, SHA-256 `82860f6098a914641bb8b09d1417f00a3ec1ce0d9cd8228d3a1219d1859e1165`), baseline deployment `1022a30d…` / build `3f2e86d2…`. No production system, no `main`, no merge.

| Step | Action | Observed / pass |
|---|---|---|
| S-0 | Record the staging config and live deployment; in the dashboard enable "Wait for CI" on `slice0-api` and use a scratch branch named `feature/cb1-hold-test` (so a push-triggered workflow exists; `constitutional-compliance.yml` runs on `feature/**`); record that `describe-service` now shows `checkSuites: true` | `checkSuites` visible in `describe-service` |
| S-1 | **Positive control.** Point the service at the scratch branch unpinned (`connect-service-source`, builds immediately); push a commit that matches `python_backend/**`; | a deployment record appears (`WAITING` until the suites conclude, then builds). Measure record latency and the `WAITING` duration. Proves the push webhook and `list-deployments` see `WAITING` |
| S-2 (T-2) | **Pin.** `connect-service-source` with `commitSha` = the scratch head; push a second matching commit | **no new deployment record in any status**, observed at +1, +5 and after the suites conclude + 5 min |
| S-3 (T-3) | **Unpin.** `connect-service-source` without `commitSha` | builds the scratch head (the second commit); `describe-service` has no `commitSha`, and **`checkSuites` is still `true`**; diff against the S-1 state is empty |
| S-4 | **Restore.** Original source (branch `feat/service-workflow-b1-planning`, `commitSha 96f1d833`), then redeploy the baseline build; turn "Wait for CI" off if it was off; delete the scratch branch | config diff against the recorded original = none; `/health` per-check table equals the recorded baseline (degraded `redis`, unhealthy `railway_services`, not relabeled); deployment `SUCCESS` |

Pass for CB-1 readiness: S-1 shows a record, S-2 shows none, S-3 shows exact unpin including `checkSuites`, S-4 shows exact restore. A failure of S-3's `checkSuites` equality does not break safety but means H-3 needs the dashboard step and a named waiver if it cannot be restored; it is reported, not absorbed.

### 5.1 Results (staging `slice0-api`, 2026-12-03 22:28 to 22:57Z; evidence outside git: `optionp-followup/cb1-s/CB1S_RESULT.md`)

| Step | Result |
|---|---|
| S-0 | **PASS.** "Wait for CI" is a dashboard-only toggle (no MCP field); after it, `describe-service` shows `source.checkSuites: true`. The pinned service shows "Auto deploy is disabled" in the dashboard |
| S-1 | **PASS.** Push of commit A: deployment record `WAITING` 2 s after the push, `DEPLOYING` once the suite concluded (about 53 s later), visible in `list-deployments` |
| S-2 (T-2) | **PASS.** Pin with the full SHA, then a push of commit B: **no record newer than the pin deployment, in any status**, at +1.1 min, +5.2 min and suites-concluded + 5.0 min (unfiltered and each of WAITING, QUEUED, INITIALIZING, BUILDING, DEPLOYING, NEEDS_APPROVAL; one unrelated old SKIPPED record). `checkSuites` was not read between the pin and the unpin |
| S-3 (T-3) | **Builds the head: PASS. `checkSuites` equality: FAIL.** Unpin built commit B, removed `commitSha`, and **reset `checkSuites` to `false`** (dashboard Wait for CI off). Reported, not absorbed: **H-3 needs the dashboard re-enable and the final diff or a named waiver** |
| S-4 | **Restored exactly after a correction.** Config equals the recorded original and `/health` per-check statuses equal the baseline (`degraded` redis, `unhealthy` railway_services). **The restoring staged connect (`commitSha 96f1d833`, short form) deployed the branch head `1cd5e09`, not the pin**, although the stored config showed the pin; corrected by `redeploy` of baseline build `1022a30d` (new deployment `fbbacefc`, commit `96f1d83`). Scratch branch deleted |

**Consequences for M1.** (1) H-3 must re-enable "Wait for CI" and re-read `describe-service`. (2) H-1 must use the **full** SHA and verify that the deployed commit equals the pin, not only `describe-service`; the cause (short SHA or staged path) is not isolated, and in H-1 the pin equals the branch head so the commit would be identical, but H-4 restores while `main` may have moved. (3) The staging suite (about 53 s) is not the production merge-commit suite (14 to 17 min); the `WAITING` interval there is not tested. M1 remains **unapproved** and CB-1 **open**.

## 6. Required before CB-1 can close (CB1-S done; the rest not)

(a) Spark's review of M1; (b) CB1-S executed (5.1; S-3 `checkSuites` reset and the S-4 short-SHA finding to be accepted or addressed in M1); (c) the approver's written authorization of the production configuration changes in H-1 and H-3; (d) the §2.5 inventory entry (T-1.11) pointing at H-0 and the member list; (e) the wording fix for the workflow-secrets row (section 4.3). CB-1 remains a cutover blocker until then. P-6 and C-3 are unaffected except that H-1's redeploy adds a T-1 step before the window, not inside it.
