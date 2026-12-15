# dev-pipeline

Reusable GitHub Actions workflows that build, test, review, deploy and roll
back Calvix projects without anyone running commands. Agents author PRs; a
human merges every one, and the merge is what starts a deploy. Each project
adopts them with short caller files. This repo holds no secrets.

| Workflow | What it does |
| --- | --- |
| `ci-opennext.yml` | lint, typecheck, unit tests, OpenNext build, then **starts the built Worker locally and loads real pages** in Playwright at 390 and 1440 wide: HTTP 200, no console errors, screenshots as an artifact. Optional local Supabase, started in the background during `npm ci`, with `supabase_exclude` to skip containers the smoke pages never use. |
| `reviewer.yml` | independent Claude review of the diff (read-only, no write token), posted as a PR review; fails on a blocking finding. Flags rebases and hands over the range-diff. |
| `risk-gate.yml` | classifies the PR from changed **paths only** as `ask-first`, `standard` or `low-risk`; ask-first fails until an approver approves the current head commit. The verdict is the **`risk-gate` commit status** (since v1.0.3): require that, not the job check, because the approval run overwrites it. |
| `deploy-cloudflare.yml` | deploy on push to main (account pinned), smoke the live URL with `smoke.mjs` or your own command, and on any failure after the deploy starts: `wrangler rollback`, **verify** the old version is live, and open a GitHub issue naming the environment. Runs in a GitHub environment so the token can be an environment secret. Needs **v1.2.0+**; see [Deploy](#deploy-v120). |

## Adopt it in a project

1. Copy `templates/workflows/pr-checks.yml`, `risk-gate.yml` (and later
   `deploy.yml`) into the project's `.github/workflows/`.
2. Pin `uses: …@v1` **and** `pipeline_ref: v1` (the templates already do).
   Never pin to a branch. See [Versions and pinning](#versions-and-pinning).
3. Set `smoke_paths` to the home page, a data-backed page and a gated or
   signed-in page. Add `use_supabase: true` if the app needs a database
   ([seed convention](docs/seed-data.md)).
4. Add **one** reviewer credential as a repository secret (Dan does this;
   never through chat). See [Reviewer auth](#reviewer-auth).
5. Optional: `templates/risk-paths.yml` → `.github/risk-paths.yml` for extra
   ask-first paths. `templates/CODEOWNERS` → `.github/CODEOWNERS`.
6. Open a PR and confirm every check runs and is green.
7. **Ask first:** apply branch protection with
   `scripts/set-branch-protection.sh OWNER/REPO` (dry run) then `--apply`.
8. Deploy only after the [staging checklist](docs/staging-checklist.md) is done.
9. `autonomy: on` only when every box in
   [`templates/AGENTS-autonomy.md`](templates/AGENTS-autonomy.md) is ticked,
   including a separate [agent identity](docs/agent-identity.md).

Minimal caller:

```yaml
on:
  pull_request:
jobs:
  ci:
    uses: Calvixio/dev-pipeline/.github/workflows/ci-opennext.yml@v1
    permissions: { contents: read }
    with:
      pipeline_ref: v1
      smoke_paths: |
        /
        /account | Sign in
```

## Versions and pinning

| Ref | Moves? | Use it when |
| --- | --- | --- |
| `v1` | Yes, to each v1.x release | Default for projects: picks up fixes without editing callers. |
| `v1.0.0`, `v1.0.1`, … | Never | You want to choose when to upgrade. |
| A release's commit SHA | Never, and can't be faked | **Strongest pin.** Nothing anyone pushes later can change what runs with your secrets. |
| A branch (`main`, feature branches) | On every push | **Never.** Whatever is on the branch receives the caller's secrets. |

Find a release's SHA with
`git ls-remote https://github.com/Calvixio/dev-pipeline refs/tags/v1.0.0^{}`.
Whatever you pin, set `pipeline_ref` to the same value. It defaults to `v1`,
never `main`.

Tags only resist tampering once the tag ruleset is applied: release tags
can't be moved or deleted, and only admins can move `v1`. See
[docs/tag-ruleset.md](docs/tag-ruleset.md) (applying it is Ask first).

**Third-party actions that receive a secret are pinned by commit SHA too.**
`reviewer.yml` hands the caller's Claude credential to
`anthropics/claude-code-action`, so it uses a full commit SHA with a comment
naming the version, never a moving tag like `@v1`. Its code can then change
only through a dev-pipeline release. To upgrade: resolve the new version with
`git ls-remote https://github.com/anthropics/claude-code-action 'refs/tags/vX.Y.Z^{}'`,
read its changes, update the SHA and the comment in one PR, and release.
Since v1.2.0, every action in `deploy-cloudflare.yml` is pinned the same way
(`actions/checkout`, `setup-node`, `cache`, `upload-artifact`), because
that job holds the deploy token.

## Reviewer auth

`reviewer.yml` accepts either secret. If both are set, it uses
`CLAUDE_CODE_OAUTH_TOKEN`. To switch, swap which one the repo has. The
caller template passes both.

| Secret | Where it comes from | Cost |
| --- | --- | --- |
| `CLAUDE_CODE_OAUTH_TOKEN` | `claude setup-token` on a Claude subscription | **Draws on that subscription's usage limits**: every PR review uses the same allowance as interactive Claude Code, and a busy day of PRs can run it down. |
| `ANTHROPIC_API_KEY` | Claude Console API key (cap its spend in the Console) | Billed per token, separate from any subscription. |

```sh
gh secret set CLAUDE_CODE_OAUTH_TOKEN -R OWNER/REPO   # prompts for the value
# or
gh secret set ANTHROPIC_API_KEY -R OWNER/REPO
```

If neither is set, the review job fails with a message naming both. Secrets
are not available to PRs from forks.

## Deploy (v1.2.0)

`deploy-cloudflare.yml` changed a lot in v1.2.0; see [CHANGELOG.md](CHANGELOG.md).
The `v1` tag does **not** include it, so pin the v1.2.0 commit SHA and set
`pipeline_ref` to the same SHA. With an older `pipeline_ref` the job stops
before building, because the rollback needs `scripts/deployed-version.mjs`.

What a caller sets up:

| What | Where | Notes |
| --- | --- | --- |
| `environment: <name>` | `with:` | The deploy job runs in that GitHub environment. Limit its deployment branches to `main`. |
| `CLOUDFLARE_API_TOKEN` | secret of that environment, **and passed by name** from the caller | `required: true`. The caller job passes `CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}` even though the secret exists only in the environment. GitHub resolves it inside the deploy job's environment, and unpassed it is empty with no error. Never `secrets: inherit`. The job's first step fails if the token is empty. |
| Smoke secrets | secrets of that environment, passed in slots `SMOKE_SECRET_1`…`SMOKE_SECRET_8` | Up to 8. Line *n* of `smoke_secret_names` names the variable slot *n* becomes. Exported to `smoke_command` only, masked. The caller passes each slot by name, e.g. `SMOKE_SECRET_1: ${{ secrets.STAGING_SITE_PASSWORD }}`. |
| `NEXT_PUBLIC_*` build values | **repository** variables, passed in `build_env` | Inputs are evaluated in the caller job, which cannot read environment variables. |
| `permissions` | caller job | `contents: read`, `issues: write` (unchanged). |

New inputs, all optional. Left unset, each behaves as in v1.0.3 except
`first_deploy` (see the CHANGELOG's behaviour changes):
`environment`, `smoke_command` (with `BASE_URL` set; exactly one of
`smoke_paths` and `smoke_command`), `smoke_secret_names`,
`smoke_artifact_paths`, `smoke_artifact_retention_days`, `issue_assignee`,
`first_deploy` (only for a Worker's first deploy; without it the job will not
deploy when it cannot read the live version),
`preflight_command`. New outputs: `previous_version_id`, `rollback_result`,
`smoke_outcome`.

### Smoke test the new version, not the old one

After a deploy, Cloudflare's edge can keep serving the **previous** version
for longer than `smoke_delay_seconds`. A smoke test that cannot tell the two
apart can then pass against the old version, and a broken new version stays
live with nothing rolled back. The v1.2.0 canary did exactly that (run R6).

So `smoke_command` gets `DEPLOYED_VERSION_ID`, the Worker version ID that was
just deployed. Use it like this:

1. **The app reports its version.** Add the version-metadata binding to
   `wrangler.jsonc`:

   ```jsonc
   "version_metadata": { "binding": "CF_VERSION_METADATA" }
   ```

   Then set a response header from it, for example `x-version-id`. In a
   plain Worker, use `env.CF_VERSION_METADATA.id`. In an OpenNext app, use
   `getCloudflareContext().env.CF_VERSION_METADATA.id` in middleware.

2. **The smoke test waits for that version, with a deadline, before it
   judges anything.** For example:

   ```js
   const deadline = Date.now() + 120_000;
   let res;
   for (;;) {
     res = await fetch(`${process.env.BASE_URL}/`, { cache: "no-store" });
     if (res.headers.get("x-version-id") === process.env.DEPLOYED_VERSION_ID) break;
     if (Date.now() > deadline) throw new Error("new version never served");
     await new Promise((r) => setTimeout(r, 5_000));
   }
   // Only now check the status, the body, the pages.
   ```

   A response from the new version that has no header, a wrong header or an
   error status never matches. The test then waits out the deadline and
   fails, which rolls the deploy back.

The header shows only an opaque version ID. If that is still too much for a
public site, send it only to requests that carry a smoke-test secret.

`smoke_paths` (smoke.mjs) does not do this wait. It relies on
`smoke_delay_seconds` alone, as before.

## Things to know

- **Skipped = passing.** GitHub treats a skipped required check as success.
  That's why the risk gate has its own caller file and both reviewer jobs
  are required.
- **Every workflow run is its own check.** A required check fed by two
  runs (the risk gate's `pull_request` and `pull_request_review` runs)
  counts both, so a failed earlier run blocks after a later run passes.
  Only a re-run of that same run replaces it. That's why the risk gate's
  verdict is a commit status, where the newest write wins.
- **Trust boundary.** On `pull_request` a PR supplies its own caller files,
  so CODEOWNERS on `.github/**` with required code owner review is what stops
  a PR from editing its own checks. See
  [docs/agent-identity.md](docs/agent-identity.md#related-hardening-separate-ask-first).
- **Docs-only PRs**: `docs_only: true` on `ci-opennext.yml` skips the build
  and smoke steps when every changed file is Markdown in `docs/` or the root
  and no code names it. The workflow checks that itself, and the check still
  reports, so it is safe to set always. Never use a `paths` filter on a
  workflow whose check is required: it would stay pending and block merges.
- **Tuning the reviewer**: edit `prompts/reviewer.md`.
- **Default risk paths**: `config/risk-paths.default.yml`.
- **Releasing**: tag, then move `v1`. See [docs/tag-ruleset.md](docs/tag-ruleset.md#releasing-a-new-version).
