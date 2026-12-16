# Changelog

Releases are tags (`vX.Y.Z`, never moved). The `v1` tag is moved only by
hand and is **not** moved to v1.2.0. Earlier releases are described in their
tag and PR (#1–#4).

## v1.3.0 — site profile (not tagged yet)

For static client sites on Cloudflare Pages. The existing workflows, their
inputs and their job names are unchanged. Guide: README, "Site profile".

**Not proven yet.** No run has deployed to a real Pages project. Do the checks
below on a throwaway project before tagging.

### Added

- **`site-check.yml`**: PR check. `npm ci` and build if `package.json` exists,
  `html-validate` with the HTML standard's rules, an offline internal link
  check, and `wrangler pages functions build` if `functions/` exists. No
  secrets. Check name: `<caller job> / build + html + links + functions`.
- **`deploy-pages.yml`**: `wrangler pages deploy` to a Direct Upload project.
  `staging` goes to the `staging` branch alias; `production` refuses any ref
  but `main`. Each runs in the GitHub environment of the same name. Before
  deploying it checks that the project is Direct Upload with production branch
  `main`. Afterwards it checks that Cloudflare recorded the right environment.
  The build runs in its own job, without the environment or its secrets, and
  a `_worker.js` in its output is refused.
- `scripts/site-links.mjs`, `scripts/pages-deploy.mjs`,
  `config/htmlvalidate.site.json`, and three `templates/workflows/site-*.yml`.

### Know before using it

- **Production may not wait for approval.** GitHub has no required reviewers
  on private repos on Free, Pro or Team. There, `workflow_dispatch` is the
  only gate.
- **No smoke test and no automatic rollback**, unlike `deploy-cloudflare.yml`.
- **`pipeline_ref` still defaults to `v1`**, which does not have these scripts.
  Both workflows stop early and say so.
- Direct Upload projects cannot also use Pages Git integration. New sites are
  created as Direct Upload; existing Git-integrated sites stay as they are
  until migrated on purpose.

### Checks before tagging

1. Staging: `https://staging.<project>.pages.dev` serves the push, and the live
   URL does not change.
2. Production from `main` changes the live URL. From another branch it is
   refused.
3. A project with another production branch, and a Git-connected project, are
   both refused before anything is uploaded.
4. The token with only *Cloudflare Pages: Edit* is enough for both targets.
5. A Function answers on staging with the Preview variables.

## v1.2.0 — deploy workflow (2026-12-01)

Only `deploy-cloudflare.yml` changes, plus a new `scripts/deployed-version.mjs`.
`ci-opennext.yml`, `reviewer.yml` and `risk-gate.yml` and their job names are
unchanged. Design: bible-in-song `docs/plans/release-yml-design.md`, section 3.

**Proven on a canary:** docs/canary-v1.2.0.md (pass 2, candidate `51037bc`).

### Fixed

- **Rollback gap (item 8).** In v1.0.3, a deploy that went live but whose
  `deployments status` read failed counted as a failed deploy, so it was
  never rolled back. Deploy and "Read deployed version" are now separate
  steps. The rollback runs whenever the Deploy step started and the run
  failed or was cancelled. It first checks whether the previous version is
  still live (`not needed`).
- **Rollback is verified (item 9).** After `wrangler rollback`, the live
  version is read back up to 3 times over 30 s and must be the recorded
  previous version at 100%.
- **Actions pinned by SHA (item 11):** checkout v7.0.1, setup-node v7.1.0,
  upload-artifact v7.0.2, cache v6.1.0.

### Added

| Input / output | Default | What it does |
| --- | --- | --- |
| `environment` | `""` (none) | The deploy job runs in this GitHub environment, so it can read its secrets, and GitHub records a Deployment with `deployed_url`. |
| `smoke_command` | `""` | Your own smoke test, run in the repo with `BASE_URL` and `DEPLOYED_VERSION_ID` (the version just deployed). Set exactly one of it and `smoke_paths` (which is no longer required). |
| `smoke_secret_names` + secrets `SMOKE_SECRET_1`…`8` | `""` / unset | Up to 8 secrets for `smoke_command` only, one per value. The caller passes each value in a declared slot (`SMOKE_SECRET_1: ${{ secrets.STAGING_SITE_PASSWORD }}`), and line *n* of `smoke_secret_names` names the variable slot *n* is exported as. Every line is masked. A named slot that is empty fails the run; a passed slot with no name only warns. `CLOUDFLARE_*`, `GITHUB_*`, `RUNNER_*`, `ACTIONS_*`, `NODE_*`, `NPM_*`, `LD_*` and `PATH`-like names are refused. Fixed slots because a reusable workflow only sees secrets the caller passes (GitHub's "Reuse workflows" page). |
| `smoke_artifact_paths` | `""` (smoke.mjs screenshots) | What to upload from the smoke test. Paths naming a trace, zip or video are refused. |
| `smoke_artifact_retention_days` | `30` | 1–90. |
| `issue_assignee` | `""` | Assign the failure issue (GitHub Mobile notifies on assignment). |
| `first_deploy` | `false` | Allows a deploy with no rollback target, for a Worker's very first deploy only. |
| `preflight_command` | `""` | A repo check after `npm ci`, before the build, **without** the token (e.g. `check-staging-target.mjs`). |
| `previous_version_id` (output) | | The rollback target. |
| `rollback_result` (output) | | `not attempted`, `not needed`, `verified`, `ROLLBACK UNVERIFIED`, `ROLLBACK FAILED`, or `impossible (no previous version recorded)`. |
| `smoke_outcome` (output) | | `success`, `failure`, `cancelled` or `not run`. |

With `smoke_command`, the repo's own Playwright gets its browsers, cached on
`~/.cache/ms-playwright` by version and installed **before** the deploy.

### Changed

- **`CLOUDFLARE_API_TOKEN` can live in the environment, but the caller still
  passes it.** Store it as a secret of `environment` and pass it by name
  (`CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}`). GitHub resolves
  the name inside the deploy job's environment. An unpassed secret is an
  empty string with no error, per GitHub's "Reuse workflows" page: "The caller
  workflow must still pass the secret". It stays `required: true`, as in
  v1.0.3, so a caller that forgets it fails at the start. A first step also
  fails clearly if the value is empty (for example, the secret is not set in
  that environment).
- **Failure issue:** title `Deploy failed (<env>): <repo> <sha7>`, where `<env>`
  is `environment`, else `wrangler_env`. With neither set, the v1.0.3 title is
  kept. It gets the prefix `ROLLBACK FAILED:` when the rollback failed or was
  unverified, and labels `deploy-failed` and `<env>`, created if missing. If
  `gh issue create` fails (for example, a label is rejected), the issue is
  opened again with no labels and no assignee. GitHub does **not** reject an
  `issue_assignee` who cannot be assigned. It drops that assignee silently,
  and the issue opens with its labels, no assignee and no warning, so nobody
  is notified (canary R11). Check the login before relying on it.
- The artifact is named `deploy-smoke-report` when `smoke_artifact_paths` is
  set (otherwise `deploy-smoke-screenshots`, as before).

### Behaviour changes

These apply even to a caller that sets none of the new inputs:

- **`deploy-failed` label.** Every failure issue is labelled `deploy-failed`
  (created in the repo if missing), even with no `environment` or
  `wrangler_env`. The title for such a caller is unchanged.
- **An issue on a cancelled run.** A run cancelled after the Deploy step
  started now rolls back (if the deploy went live) and opens a failure issue.
  v1.0.3 opened no issue on cancel.
- **No rollback target, no deploy.** If the live version cannot be read, the
  job now fails before deploying, unless `first_deploy: true`. v1.0.3
  deployed anyway with nothing to roll back to.
- **The smoke test may still be talking to the previous version.** After the
  delay, Cloudflare's edge can still serve the previous version. A smoke test
  that cannot tell old from new then passes, and a broken version stays live
  with no rollback. Canary R6 (run 46663156108) did exactly this: it deployed
  a Worker returning 500, smoke saw the old version's 200, and the run was
  green. v1.0.3 had the same gap. Now `smoke_command` gets
  `DEPLOYED_VERSION_ID`, but nothing changes unless the test uses it. The app
  should expose `CF_VERSION_METADATA` as an `x-version-id` header, and the
  test should wait until that header equals `DEPLOYED_VERSION_ID`, with a
  deadline, before judging (README, "Smoke test the new version, not the old
  one"). `smoke_paths` does not wait. A smoke secret named
  `DEPLOYED_VERSION_ID` cannot override the value.
- **Rollback after a failed deploy command, and verification.** These are the
  item 8 and 9 fixes above. They change outcomes only for runs that would
  otherwise have left a bad or unsmoked version live.

### What a caller must change

- Pin `uses:` **and** `pipeline_ref` to the v1.2.0 commit SHA. The job stops
  before building if `pipeline_ref` lacks `scripts/deployed-version.mjs`. The
  `pipeline_ref` default is still `v1`, which does not have it.
- To use an environment: create it (deployment branches: `main` only), move
  `CLOUDFLARE_API_TOKEN` (and any smoke secrets) into it, set
  `environment:`, and keep passing `CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}`
  in the caller's `secrets:`. Never `secrets: inherit`.
- Public build values for `build_env` must be **repository** variables, not
  environment variables.
- The very first deploy of a new Worker needs `first_deploy: true` for that
  run only. Remove it afterwards.
- With `smoke_command`, make the app send its version (`x-version-id` from
  the `CF_VERSION_METADATA` binding), and make the test wait for
  `DEPLOYED_VERSION_ID` before judging. Without this, a failed deploy can
  pass smoke.
- Permissions are unchanged: `contents: read`, `issues: write`.

### Canary checks before tagging

Run from a throwaway private repo (for example `HelpOnTheWay-bit/deploy-canary`) with
a hello-world Worker, its own environment `canary` (branches: `main`), a
canary-only token, and a dummy smoke secret. The caller pins the release
candidate's commit SHA for both `uses:` and `pipeline_ref`. Each check names
what to look at.

1. **Environment secret passed by name** (items 1, 2). Token only in the
   `canary` environment. The run deploys, and the job page shows environment
   `canary` with the Worker URL.
2. **Empty environment name means no environment** (item 12). A second
   caller with no `environment` that still passes `CLOUDFLARE_API_TOKEN` by
   name. The token exists only as the `canary` environment secret, so it
   must resolve empty here. The job shows
   no environment, and no Deployment is created.
3. **Missing token** (item 2). That same run fails at "Require the Cloudflare
   token" before checkout, and an issue is opened with the deploy step
   `skipped`. No secret is removed and re-entered, and no repository secret
   is created. See `docs/canary-v1.2.0.md`, run R20.
4. **Good deploy** (item 5). Smoke passes, the summary shows the new and
   previous version, `previous_version_id` is set, `rollback_result` is
   `not attempted`, and one Deployment is created.
5. **Masking** (item 4). The caller passes `SMOKE_SECRET_1`/`2` from the
   environment-only secrets `CANARY_DUMMY` and `CANARY_DUMMY_MULTI`, with
   `smoke_secret_names` naming them, and a `smoke_command` that prints them.
   The log shows `***`, never the value, and a multi-line value is masked on
   every line. A third name whose slot (`SMOKE_SECRET_3`, from the unset
   `CANARY_NOT_SET`) is empty fails with "SMOKE_SECRET_3 (for CANARY_NOT_SET)
   is empty".
6. **Deliberate bad deploy that must roll back** (items 3, 9, 10). Deploy a
   good version, then deploy a commit whose `smoke_command` fails (`exit 1`,
   then again with a Worker that returns 500 on `/`). The canary's smoke test
   first waits until `x-version-id` equals `DEPLOYED_VERSION_ID`, so the 500
   is judged on the new version, not on the old one the edge may still
   serve. Expect `smoke_outcome`
   `failure`, `wrangler rollback`, `rollback_result` `verified`, a red run, an
   issue titled `Deploy failed (canary): <repo> <sha7>` labelled
   `deploy-failed` and `canary` and assigned, and the Worker URL serving the
   previous version (`wrangler deployments status`).
7. **Status read fails after a live deploy** (item 8, the v1.0.3 gap). Make
   `deploy_command` deploy and then `exit 1`. Expect a rollback with
   `rollback_result` `verified`, not a live unsmoked version.
8. **Deploy fails before going live** (item 8). A `deploy_command` of
   `exit 1`. Expect `rollback_result` `not needed` and the previous version
   still serving.
9. **First deploy with `first_deploy: true`, smoke fails.** On a fresh
   Worker name, expect a warning that there is no rollback target, the
   deploy going ahead, `impossible (no previous version recorded)`, and an
   issue saying so. Then run once more with `first_deploy: true` against the
   now-live Worker: expect a warning to remove the flag, and the live
   version recorded as the rollback target.
10. **Rollback cannot verify** (item 9). Best effort: point the rollback at a
    version that is not live, or check by reading the code path. Expect the
    `ROLLBACK FAILED:` title prefix.
11. **Unassignable assignee** (item 10). Set `issue_assignee` to a user who
    cannot be assigned (`ghost`). GitHub drops the assignee silently, so the
    issue still opens, with its labels but no assignee and no warning. The
    retry with no labels and no assignee covers a failed `gh issue create`,
    and was proven locally with a stub `gh`.
12. **Repo Playwright** (item 6). `smoke_command: npx playwright test` with
    `@playwright/test` in the canary. The first run installs browsers, and the
    second restores them from the cache.
13. **Artifacts** (item 7). `smoke_artifact_paths: playwright-report/` with
    retention 7. The artifact contains no `trace.zip` and expires in 7 days.
    A path naming `trace` is refused.
14. **Cancel mid-smoke.** Cancel the run during a long `smoke_command`. Expect
    a rollback and an issue (or record that GitHub does not run them on
    cancel, and document it).
15. **`preflight_command`** runs before the build and **cannot** see the
    token: a command that prints `${CLOUDFLARE_API_TOKEN:-unset}` prints
    `unset`. Make it
    `exit 1`: nothing is built or deployed.
16. **Old `pipeline_ref`.** `pipeline_ref: v1`: the run stops at "Move
    dev-pipeline scripts" before building.
17. **No rollback target without `first_deploy`.** On another fresh Worker
    name, with `first_deploy` unset: the run fails at "Record currently
    deployed version" with "Not deploying". The Deploy step is skipped,
    `wrangler deployments list` for that name shows nothing, and an issue is
    opened with the deploy step `skipped`.

Then tag (Dan), and pin bible-in-song's callers to the tag's commit SHA.

## Later

- **Pin the other workflows' actions by SHA, in a separate release:**
  `reviewer.yml` first (it hands the Claude credential to its steps), then
  `ci-opennext.yml` and `risk-gate.yml`. These still use moving tags such as
  `actions/checkout@v7`. The release must not rename any job:
  `ci-opennext`'s `build + preview smoke` and the risk gate are required
  checks.
- **A token-holding pre-build check, in the release that builds task 11**
  (bible-in-song `scripts/check-worker-secrets.mjs`). That check runs
  `wrangler secret list` (Worker secret names only), so it needs
  `CLOUDFLARE_API_TOKEN` before the build. Since v1.2.0, `preflight_command`
  deliberately has no token (design section 5.2), so the check needs its own
  step. It should be read-only by contract and separate from
  `preflight_command`, and the token must stay out of every other repo-code
  step.
- **Warn when the assignee does not stick.** After the issue is created,
  read its assignees back (`gh issue view --json assignees`). If
  `issue_assignee` was set but the issue has no assignees, write a
  `::warning::` naming the login. A typo or a login without access then shows
  up, instead of silently cutting the phone notification (canary R11, run
  46687378358).
