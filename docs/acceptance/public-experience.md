# Public experience review

Open the [local preview](http://127.0.0.1:4191/) and the [desktop and mobile gallery](public-experience-previews/README.md). The preview keeps synthetic accounts and orders in memory. Its local-only [/preview.json](http://127.0.0.1:4191/preview.json) lists review accounts and the current founder authenticator code. The browser exercises the real API against this seeded database.

## Implemented

- Ported the public pages, role selection, responsive navigation and visual assets from the supplied interactive reference. The public product images use the existing synthetic product captures. Figtree and Mukta are served locally with their SIL Open Font License notices.
- The interactive website walk-through is at /try-demo. Existing product demo links at /?demo=1 and /demo use the application demo capability. Printed customer URLs with /#qr=TOKEN enter the guest menu directly. The customer, kitchen, waiter and founder applications still use their existing workflow APIs.
- The branded account screens use the existing email/password, invitation, code-based recovery, session expiry and founder authenticator flows. Founder passkeys remain available when the existing server capability is configured.
- Staff location discovery uses GET /v1/auth/workspaces. The API reads only active memberships for the verified identity under forced RLS. The UI filters by workspace role, opens a sole eligible location, revalidates remembered locations and supports switching by name. Location labels use the saved branch name and time zone.
- The owner setup guide links its six steps to the real profile, branding upload, menu, table QR and staff tools. Readiness reads the persisted records. Founder provisioning and the existing restaurant theme rules still apply.

## Deployment after founder approval

1. Run the existing local build and review checks in this branch. For a fresh local preview, use Node 24, run `corepack pnpm install --frozen-lockfile` and start `node scripts/preview/server.mjs`. Set `DINEFLOW_PREVIEW_PORT=4191` in the shell to match the links above.
2. Configure `VITE_DINEFLOW_ENQUIRY_EMAIL` with a founder-verified public enquiry address at build time. The form opens the visitor's email client with a draft. The local preview displays the unavailable state when this variable is absent.
3. Back up the existing dedicated Supabase Free project and apply migration `0008_workspace_discovery.sql` using the existing restricted-role release process. Deploy the updated Edge Function before publishing the Pages assets. Follow the [serverless deployment guide](../deployment/serverless.md) for founder-owned credentials, stable Pages origin and deployment commands.
4. Build with `node scripts/build-cloud.mjs`. Deploy `dist/cloud/pages` to the existing Cloudflare Pages project from the reviewed release. Keep the origin used by existing printed QR codes. Verify a permanent QR, workspace discovery and one PIN-free synthetic order through kitchen and waiter on the hosted release.

## Verification

- The frozen lockfile installed with Node.js 24 and pnpm 11.25.0. The workspace production build, Cloudflare Pages and Supabase Edge build, strict TypeScript and ESLint passed.
- Nine Phase 1 API integration tests passed on embedded PostgreSQL. The workspace test covered anonymous denial, founder rejection, staff membership isolation and distinct owner, manager and unrelated-restaurant access.
- Chromium passed the marketing and role sign-in checks at 1440 px and 390 px. It exercised the demo, founder MFA, workspace selection and switching, remembered workspace, and all six setup screens. A separate flow opened a permanent QR directly into the assigned built-in theme, submitted a PIN-free order, cooked it and marked it served.
- A real synthetic invitation was accepted through its link. Reuse was rejected. Password recovery revoked the old session, rejected the previous password and allowed the new password.

## Remaining

A verified public enquiry address and hosted Cloudflare/Supabase smoke checks are pending founder review. The local database fixtures exercise the migration and application flows. Hosted passkey, provider and physical-device checks remain release checks. Actual expenditure for this assignment was INR 0.
