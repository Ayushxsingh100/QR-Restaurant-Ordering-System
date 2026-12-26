# Phase 1 local operation and security boundaries

Use a new or approved PostgreSQL database. Apply the SQL files in order with an authorized migration identity. Migration 0002 extends the Phase 0 schema and creates two non-login group roles. A managed host must support its DDL and role requirements before it is selected.

For a populated Phase 0 database, check for duplicate normalized branch, active category and table names and multiple active menu presentations of the same standalone item before applying 0002. The transaction aborts on conflicting data so an operator can reconcile it explicitly. Qualify the migration identity's ability to backfill forced-RLS tables on an isolated restore before applying it to tenant data.

```sh
psql -v ON_ERROR_STOP=1 -f infrastructure/migrations/0001_foundation.sql
psql -v ON_ERROR_STOP=1 -f infrastructure/migrations/0002_phase1.sql
```

Provision two distinct logins in the same database with the privileges appropriate to each. The application login is a member of `dineflow_runtime`. The lookup login is a member of `dineflow_lookup`. Neither login may own DineFlow tables, bypass RLS, hold the opposite group, or have privileged PostgreSQL role attributes. Assign passwords using the database operator's private channels. The startup role probe verifies these restrictions. The application does not run migrations by connecting as an owner.

| Configuration                  | Purpose                                                                                                                      |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `DINEFLOW_DATABASE_URL`        | Restricted operational transaction pool                                                                                      |
| `DINEFLOW_LOOKUP_DATABASE_URL` | Separate narrow QR and guest digest lookup pool                                                                              |
| `DINEFLOW_PUBLIC_BASE_URL`     | Existing customer web origin and path. The app puts a QR token in the fragment.                                              |
| `DINEFLOW_SECRET_KEY`          | Canonical base64url representation of 32 cryptographically random bytes, kept out of source control                          |
| `DINEFLOW_MEDIA_DIR`           | Private writable storage on approved hardware. The server controls access through authenticated or short-lived media grants. |
| `DINEFLOW_PG_CA_FILE`          | Optional trusted CA bundle path. Remote PostgreSQL connections require verified TLS.                                         |

The process supports a Phase 0-only mode when the Phase 1 database URLs are omitted. Loopback-only development can use HTTP. Outside loopback, configure HTTPS for the public origin and a verified TLS database connection. Expose the API and apps under the same trusted origin or qualify a reverse proxy, CSP and traffic controls before deploying. The runtime defaults to 8 application connections and 3 lookup connections and checks out one connection per transaction.

Source a private local environment for founder bootstrap with `DINEFLOW_FOUNDER_EMAIL` and `DINEFLOW_FOUNDER_PASSWORD` in addition to the settings above. Run `pnpm --filter @dineflow/cloud-api bootstrap:founder` once on that database. The console prints a one-time setup code. Transfer it privately and clear the environment afterward. The CLI refuses to create a second founder. Keep the setup code separate from the password. The HTTP login and enrollment flow exchanges the code for an authenticator URI; verify a generated OTP to finish enrollment before using founder endpoints.

Visit `/health/live` for process liveness, `/v1/openapi.json` for the versioned contract and `/v1/capabilities` for configured capability status. A live process alone does not establish database readiness.

## Authentication and tenancy

Staff password records use Node's salted memory-hard scrypt. Two password jobs may run concurrently in one process. Founder TOTP uses OTPAuth and stores an encrypted secret. Verified time steps and single-use challenges are checked under database row locks. Founder administrative requests require a recent MFA session. TOTP covers Phase 1 MFA; phishing-resistant authenticator support remains a production security qualification item. [OWASP password storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) · [NIST authentication and OTP guidance](https://pages.nist.gov/800-63-4/sp800-63b.html)

Opaque bearer credentials are hashed at rest and expire. Re-authentication issues a new random credential. Staff sessions live up to eight hours and founder sessions up to four hours with a 15-minute privileged-operation window. Logout and recovery revoke stored sessions. Recovery tokens are issued to signed-in users after password confirmation, are shown once and require secure offline storage. Recovery revokes prior sessions and pending MFA challenges, and the founder's authenticator remains required. There is no email/SMS recovery or paid notification provider. Loss of both a founder authenticator and recovery materials needs a separate, verified operator runbook.

An owner issues branch-scoped invitations and delivers the token by an approved existing channel. Initial invitations expire after 24 hours. An invite for an established identity requires its existing password before activating a new branch membership. Owners can revoke memberships or change manager, kitchen and waiter assignments. They cannot change founder or owner privileges or suspend a global identity belonging to another restaurant. Restaurant policy and branding controls are founder-scoped. Role checks use current memberships rather than permissions asserted by a browser.

RLS uses verified restaurant and branch values set with transaction-local configuration. The SQL driver uses parameter binding for input. The API rechecks branch and session eligibility and records administrative and account events. The lookup pool sees only the target identifier projection for one digest. It has no access to identities, token ciphertext, staff data or menu records. No credential or QR request body appears in normal API logging. [PostgreSQL row security and forced policy behavior](https://www.postgresql.org/docs/current/sql-altertable.html)

## Operational safety

- Slugs and table labels have database uniqueness constraints. Onboarding and owner invitations are transactional. The idempotency receipt stores the original response encrypted and binds it to the authenticated founder and validated request fingerprint. Retain those receipts while frontends can retry. The receipt can return a previously issued invitation until its own expiry or acceptance.
- Restaurant mode and currency are chosen during onboarding. A migration between authority modes or currencies needs explicit reconciliation. Connected restaurants can be configured and supported administratively, while provider-dependent catalogue, table and guest operations fail closed. Shared table records and SmartDukaan remain independent.
- Permanent QR rotation/revocation is serialized with session opening through the table row. Normal session changes leave the QR token stable. Printed codes carry opaque random tokens only. Short-lived guest credentials are checked against the open session, active branch, active restaurant and table on reads. Optional staff PINs expire after 15 minutes or session expiry, whichever comes first. Without a PIN, a copied code can be used during the active session, so enable verification where the venue requires it.
- Menu writes increase the branch revision under a row lock. Public reads hold a shared lock while retrieving a coherent page. The validation checks option limits, price arithmetic and same-day schedule windows. Item/category soft archives preserve operational references. A branch can list 200 active categories at most; pages are capped at 50 items.
- Media upload accepts a bounded base64 request of a static JPEG, PNG or WebP. It checks raster headers, rejects multi-frame images, decodes with pixel limits, transcodes to WebP without attached metadata and bounds dimensions and output size. A restaurant has a 64 MiB stored asset allowance. Temporary uploads and signed access grants need no paid bucket. The filesystem is private, and a failed/ambiguous DB commit can leave an unreferenced file; qualify retention, orphan cleanup and backups before rollout.
- Theme governance uses only compiled catalogue metadata. Drafts may be published after SDK validation. An exclusive theme is constrained to its restaurant and a published version is immutable. A rollback replaces a scoped version using the expected assignment revision. Invalid projections fall through safely to the next eligible assignment and then the bundled emergency appearance. No stored JavaScript executes.
- Database locks and queries have timeouts. Retries for conflict and temporary unavailability must honor idempotency and current revisions. HTTP IP limits are per process. Shared PostgreSQL buckets protect credential and joining operations across app processes. Aggressively distributed abuse, reverse-proxy behavior, bounded retention of throttle/credential expiry rows and quota monitoring need host qualification. There is no automatic background processor or deployment.

## Verification procedure

```sh
pnpm install --frozen-lockfile
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm test:e2e
```

The Phase 1 suite runs migrations using embedded PostgreSQL by default. For native verification, set `DINEFLOW_TEST_POSTGRES_URL` to a **fresh isolated loopback** database with a name starting `dineflow_phase1_test`. Use a migration/test admin for the isolated fixture. The test creates separate restricted logins and tests concurrent requests through independent pooled connections. Never point the test fixture at an existing or production database. Native PostgreSQL behavior and the chosen hosted provider's roles, pooler, TLS, quotas, capacity and backup/restore must be verified independently. Follow dependency license notices when distributing the API and native image tooling.
