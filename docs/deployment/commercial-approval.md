# DineFlow QR commercial release approval

The review branch targets `release/v1.0.0`. The local preview uses an isolated, in-memory database with synthetic restaurants and staff accounts. The only public contact configuration is the verified business enquiry address.

- [Running local preview](http://127.0.0.1:4192/)
- [Preview accounts and current founder authenticator code](http://127.0.0.1:4192/preview.json)
- [Updated screenshot gallery](../acceptance/commercial-release-previews/README.md)
- Actual additional expenditure: INR 0.

## Verified locally

- Desktop and mobile marketing navigation and responsive hero loading. Chromium requested only one hero image per viewport.
- All four sign-in roles, founder MFA, founder provisioning, private owner and kitchen invitation handoffs, workspace switching, a saved profile, menu and table creation, and a published theme applied to the guest QR menu. The waiter workspace opened without denied management requests.
- A previously seeded permanent QR opened PIN-free into the assigned customer theme and an order proceeded through kitchen and waiter.
- The release probe accepted the matching Edge revision and rejected a stale revision and a release missing workspace discovery. The workspace catalog query was checked before and after migration `0008` under the restricted runtime role.

## Founder acceptance

- [ ] Approve the reviewed commit and customer-facing copy. Set the GitHub `dineflow-demo` environment variable `VITE_DINEFLOW_ENQUIRY_EMAIL` to the verified public business inbox, or explicitly accept the enquiry fallback. Test the resulting email draft on desktop and mobile. The site sends no email itself.
- [ ] Confirm the existing projects are still on Free, with no spending authorization. Check account-wide Workers and Actions consumption and project-level Supabase database, storage, egress, Realtime messages and Edge invocations. Record current usage and headroom. Keep paid onboarding and SmartDukaan inactive.
- [ ] Record the live Pages deployment ID, production branch, stable origin and last working Edge source commit. Confirm automatic production and preview builds are disabled for the existing Pages project and use the existing founder-only GitHub environment.
- [ ] Create and restore-check an encrypted pre-release archive, then apply and verify migration `0008` using the private operator session below.
- [ ] After the gated deployment, sign in through all four roles, verify founder MFA and access to the expected locations, exercise private media and Realtime if configured, and put a synthetic permanent QR order through kitchen and waiter on the existing HTTPS origin. Check at least one previously printed QR against its expected venue without changing its token. Confirm no cross-tenant visibility.

## Deployment sequence

1. Complete the release review and verify the pinned GitHub job is restricted to the repository owner and `release/v1.0.0`. Use the existing hosted projects, restricted logins, restricted bucket, connection TLS CA and gateway binding. Keep `DINEFLOW_PUBLIC_BASE_URL` and the existing signing and encryption keys stable. A replacement public origin would invalidate printed website links. See the [serverless settings](serverless.md) and [manual workflow configuration](one-click.md).
2. From the approved source and a private operator machine, create a fresh archive with `node --env-file=/private/dineflow-backup.env scripts/cloud-backup.mjs create`. Use the existing backup login, bucket-reader secret, independent encryption key and verified TLS settings. Set `DINEFLOW_BACKUP_DIR` to a private absolute directory. Copy only the new encrypted archive into another private directory. Point the restore configuration at that directory and a fresh, disposable loopback PostgreSQL database, then run `node --env-file=/private/dineflow-restore.env scripts/cloud-backup.mjs restore-check`. Record the timestamp, source commit, restore result and media count. Escrow the application key and operator recovery material independently. The archive includes the application schema, data and referenced private media. Supabase Free relies on separately maintained exports. [Supabase backup documentation](https://supabase.com/docs/guides/platform/backups).
3. With the last working application still serving, run `node --env-file=/private/dineflow-operator.env scripts/release.mjs migrate` from the approved checkout. The private operator config supplies `DINEFLOW_MIGRATION_URL` and the session-pooler TLS verification settings. In that same database, confirm the migration ledger contains the reviewed file and the scope tables remain forced-RLS.

   ```sql
   SELECT name, sha256, applied_at
   FROM public.dineflow_release_migrations
   WHERE name = '0008_workspace_discovery.sql';

   SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
   FROM pg_catalog.pg_class c
   JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'dineflow'
     AND c.relname IN ('staff_profiles', 'staff_memberships', 'branches', 'restaurants');
   ```

   Compare the ledger checksum with the checkout by running `node -e "const fs=require('node:fs'),crypto=require('node:crypto');console.log(crypto.createHash('sha256').update(fs.readFileSync('infrastructure/migrations/0008_workspace_discovery.sql','utf8').replace(/\r\n/g,'\n').trim()).digest('hex'))"`. The transaction adds scoped read policies and an index. It leaves restaurant data, QR credentials, media and Realtime publications in place.

4. After the founder merges the reviewed commit to `release/v1.0.0`, dispatch **Deploy DineFlow QR demo** against that branch with both confirmations. The job refuses any unqualified SQL difference. It uploads Edge first, then verifies the exact Git SHA, readiness, ordering and workspace discovery through the current Pages gateway. Pages uploads only after those checks pass. The job checks the release branch again before each upload and verifies the public routes after upload.
5. Record the deployed SHA and both providers' deployment records. Complete the hosted acceptance checks above before widening access.

## Rollback

1. Stop the rollout and record which upload steps completed. If Pages was replaced, in the existing Cloudflare Pages project go to **Deployments**, select the previously recorded successful production deployment and choose **Rollback to this deployment**. This reuses the original hostname and gateway configuration. If that deployment has expired, rebuild the recorded previous baseline and use the fallback below. [Cloudflare Pages rollback](https://developers.cloudflare.com/pages/deployments/rollbacks/).
2. If Edge was replaced and needs to be reverted, check out the last known working source SHA into a separate local worktree. Use the founder's authenticated CLIs, pre-existing project reference and Pages production branch. Keep the original project settings, provider secrets and the additive database migration. Use the prior enquiry configuration if the prior release supported it.

   ```sh
   corepack pnpm install --frozen-lockfile
   export DINEFLOW_PAGES_ORIGIN=https://dineflow-qr-demo.pages.dev
   export DINEFLOW_RELEASE_SHA="$(git rev-parse HEAD)"
   node scripts/build-cloud.mjs
   supabase functions deploy dineflow --workdir dist/cloud --remote="$DINEFLOW_SUPABASE_PROJECT" --use-api --no-verify-jwt --yes
   curl --fail --silent --show-error "$DINEFLOW_PAGES_ORIGIN/health/ready"
   # Pages fallback only if the previous deployment cannot be selected
   wrangler pages deploy dist/cloud/pages --project-name=dineflow-qr-demo --branch="$DINEFLOW_PAGES_PRODUCTION_BRANCH" --commit-hash="$DINEFLOW_RELEASE_SHA" --commit-dirty=false
   ```

3. Verify readiness, the prior public routes, a previously issued QR and one synthetic order through the operating roles. A code rollback leaves live orders and new writes in place. For confirmed data loss, rehearse restoration from the encrypted archive on an isolated database, reconcile subsequent orders and missing media, and obtain separate founder authorization before switching production data. [Disaster recovery procedure](../disaster-recovery/README.md).

## Capacity and limitations

Static Pages routes bypass Functions. API polls, photo reads and health checks consume requests and downstream work. The backend uses restricted connections, a bounded private-media inventory probe for capacity checks, and a lower-cost bucket metadata check for health. Hidden tabs poll more slowly. Configured Realtime sends invalidations, while authorized API reads remain authoritative. Watch peak shift traffic and the separate backup artifact cap. At the configured 85% database or media budget the backend blocks founder provisioning. A full 1,000-object storage listing also conservatively blocks growth until capacity is reviewed. Compare observed headroom with the live dashboards before accepting more restaurants. [Cloudflare Functions usage](https://developers.cloudflare.com/pages/functions/pricing/), [Supabase billing and included quotas](https://supabase.com/docs/guides/platform/billing-on-supabase).

Actual hosted billing settings, production migration, encrypted hosted restore, private media, Realtime and passkey hardware require founder access and approval. Fixed hardware and local network conditions still affect printed scans and live service. Financial settlement, billing integration and online public provisioning remain outside the release.
