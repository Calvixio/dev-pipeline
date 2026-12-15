# Staging checklist

`deploy-cloudflare` is first proven against staging, never production. Each
project needs its own staging set below before its deploy workflow runs for
real. Creating these resources is **Ask first** (they cost money or create
secrets), so prepare the exact commands and get Dan's yes.

## Per project

- [ ] **Staging Supabase project**: a separate project, not a branch of
      production. Same region. Migrations applied from the repo with
      `supabase db push` against staging, then `seed.sql` (see
      [seed-data.md](seed-data.md)). Never copy production data in.
- [ ] **Staging Worker**: a `staging` environment in `wrangler.jsonc`
      (`env.staging`) with its own Worker name (e.g. `<app>-staging`), its own
      route or `workers.dev` URL, and staging bindings. Same `account_id` as
      production so the account pin is tested too.
- [ ] **Staging R2 bucket**: `<bucket>-staging`, bound under the same binding
      name in `env.staging`. A handful of test files only.
- [ ] **Stripe test mode**: test-mode keys and a test-mode webhook endpoint
      pointing at the staging URL, with its own `whsec_…`. Test products and
      prices created by the app's setup script, not by hand.
- [ ] **Staging secrets** set with `wrangler secret put --env staging`
      (Supabase URL/keys, Stripe test keys, webhook secret, gate password).
      Never in `wrangler.jsonc`, never in chat.
- [ ] **GitHub environment `staging`** (deployment branches: `main` only),
      named in the caller's `environment:` input (v1.2.0+).
- [ ] **CLOUDFLARE_API_TOKEN** as a secret of the `staging` environment, not
      a repository secret: scoped to the one account, Workers Scripts: Edit
      plus only the bindings it uses. A separate staging-only token, so it
      rotates on its own. Cloudflare cannot scope a token to one Worker, so
      only the workflow keeps it on staging. The caller still passes it by
      name (`CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}`), or it
      is empty in the deploy job.
- [ ] **Smoke secrets** (gate word, test sign-ins) as secrets of the same
      environment. The caller passes each in a slot (`SMOKE_SECRET_1: …`), and
      `smoke_secret_names` names them.
- [ ] **Public build values** (`NEXT_PUBLIC_*`) as **repository** variables:
      `build_env` is evaluated in the caller job, which cannot see
      environment variables.
- [ ] **Gate**: the staging Worker keeps the shared-password gate on, so a
      crawler never indexes it.

## Proving deploy-cloudflare on staging

Before the first staging run, the release itself is proven on a throwaway
canary repo and Worker (see `CHANGELOG.md`, v1.2.0).

1. Caller with `environment: staging`, `wrangler_env: staging`,
   `deployed_url:` the staging URL, and `allowed_ref: refs/heads/main`. An
   environment limited to `main` gives its secrets to no other branch, so
   test from `main` (dispatch-only first).
2. Good deploy: the job summary shows the version ID, the previous version
   and the URL; smoke passes; the run shows one `staging` Deployment.
3. Bad deploy: Dan merges a commit that makes `/` return 500 (or throws behind
   the gate, if the smoke test reaches past it). Expect: smoke fails,
   `wrangler rollback` to the previous version, the rollback is
   **verified**, the job fails, a `Deploy failed (staging): <repo> <sha7>`
   issue labelled `deploy-failed` and `staging` is opened and assigned, and
   the staging URL serves the previous version again.
4. Only after both pass does the production caller get merged.
