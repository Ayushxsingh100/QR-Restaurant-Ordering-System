# Founder-controlled cloud redeployment

This workflow updates the already running demonstration only. It is not a new
hosting setup, does not enable paid restaurant onboarding, and does not perform
migrations, create resources, configure provider secrets, or change plans. It
builds the same four frontends and existing Fastify Edge Function. It must not be
used for an unqualified schema or breaking API change; the database SQL baseline
is the verified hosted release `7ccd275`.

## One-time setup (founder only)

1. Review and merge the deployment workflow into `release/v1.0.0`. In repository
   Settings, change the default branch to `release/v1.0.0` to expose the manual
   Run workflow button. Do not modify or delete the historical Phase 0 branches.
2. Verify the existing Cloudflare and Supabase projects remain Free and within
   quotas; verify the account has no spending authorization and the repository
   is public. This workflow only runs on standard public GitHub-hosted runners
   and does not upload artifacts or configure caches. If the repository later
   becomes private, it blocks rather than assuming free compute is available.
3. In GitHub Settings → Environments create `dineflow-demo`. Restrict deployment
   branches to `release/v1.0.0` only. Keep repository write access founder-only;
   optionally use environment approval rules if another trusted reviewer is
   available. The job also checks the repository, branch and founder actor,
   including the triggering actor on reruns. Do not create repository-wide copies
   of these credentials.
4. In that environment, add the following **variables**:
   - `DINEFLOW_SUPABASE_PROJECT`: the existing dedicated project reference.
   - `CLOUDFLARE_ACCOUNT_ID`: the existing account ID (32 hex characters).
5. Add the following **environment secrets**, not variables, files or chat:
   - `CLOUDFLARE_API_TOKEN`: a dedicated, expiring account token for the existing
     account with Cloudflare Pages Edit only. Do not use a Global API Key.
   - `SUPABASE_ACCESS_TOKEN`: a dedicated, expiring scoped Management API token
     for the existing project, with Edge Functions read/write and project read
     and any necessary production-branch read permissions. Verify CLI support;
     if a sufficiently scoped token is unavailable, keep deployment local
     rather than storing a broad owner token in CI.

See [Cloudflare's Direct Upload CI guide](https://developers.cloudflare.com/pages/how-to/use-direct-upload-with-continuous-integration/),
[Supabase's Edge deployment guide](https://supabase.com/docs/guides/functions/deploy),
[GitHub environment secrets](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments),
and [Actions billing](https://docs.github.com/en/actions/concepts/billing-and-usage).
The existing application gateway, database, storage, signing and recovery
secrets stay at the providers; CI does not need them. Do not add a card, paid
plan, new project or self-hosted runner for this workflow. Revoke deployment
tokens if monitoring detects misuse or they are no longer needed.

## Each release

After reviewing the release branch and passing its PR checks, verify both
providers are still Free, within quota and no-spend settings are intact. In
GitHub Actions choose **Deploy DineFlow QR demo**, choose `release/v1.0.0`, tick
the explicit Free-plan confirmation and select **Run workflow**. Without these
conditions the deployment job is skipped. No push, pull request or schedule
triggers it. Changing either provider's plan is outside this workflow; it cannot
independently establish billing eligibility or guarantee perpetual free uptime.

The job checks the database and Realtime SQL against the qualified baseline,
validates the current release branch, runs focused tests and the cloud build,
then checks that the existing function, Pages hostname, production branch and
Pages backend reference match. If any check fails it does not start deployment.
It first updates the existing Edge Function and verifies readiness through the
old Pages proxy, then uploads the frontends to the actual existing production
branch. Finally it checks the four public surfaces, readiness and the rejection
of direct unauthenticated Edge access. A passing run is a transport-level smoke
test, not proof of a complete restaurant order. Verify one synthetic QR order
through kitchen and waiter after significant changes.

## Failed run or rollback

Two providers cannot be updated atomically. A failure after the Edge Function
upload may leave the new API with the previous frontend. Do not blindly rerun or
start a database migration. Check the job steps and provider deployment history.
If the new release is unhealthy, restore the previous reviewed source commit
using the founder's authenticated local deployment procedure in
[serverless.md](serverless.md), with the original project, hostname, gateway
configuration, and Cloudflare production branch. Rebuild and redeploy both
surfaces and repeat the health and ordering smoke checks. Never delete or reset
the database, QR tokens, deployment projects or provider secrets. Record the
last known working commit before each rollout. No automatic rollback or paid
onboarding is enabled by this workflow.
