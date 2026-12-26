# DineFlow QR Phase 1 backend acceptance report

## A. Executive summary

Phase 1 adds a PostgreSQL-backed, standalone onboarding and public menu flow to the existing Fastify service. The implementation includes founder and staff authentication, restaurant and branch administration, standalone menu and media, permanent table QR tokens, dining and guest sessions, and founder-managed theme releases. Phase 0 browser shells and the emergency theme remain available.

## B. Branch and commit information

The backend work is on [phase-1/backend](https://github.com/Ayushxsingh100/QR-Restaurant-Ordering-System/tree/phase-1/backend). It descends from backend foundation `f96707c4d1fd84ec3e728a4600fff6e90567f17d` through the integrated frontend foundation `8f0e97d56652984af5c5a1b1a259c755341a6877`, preserving both deliveries. The implementation commit is identifiable in the branch history.

## C. Early frontend contract checkpoint

Commit `f57f7c874632bff5568a1c6152c78a71c3c4ebd1` published the contract before implementation. It includes the Zod/TypeScript route definitions, OpenAPI 3.1 JSON, synthetic UI fixtures, auth and scope rules and endpoint capability flags. The only request shape change for existing clients is an additive optional branding field in the founder policy request. [Frontend contract](frontend-contract.md)

## D. Implemented API endpoints

| Area             | HTTP surface in v1                                                                                                          |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Discovery        | `GET /v1/capabilities` and `GET /v1/openapi.json`                                                                           |
| Identity         | Login, founder MFA enrollment and verification, invitation acceptance, recovery code issuance, recovery, session and logout |
| Organization     | Founder onboarding and policy, owner profile, branch create/list/update, staff invite/list/role/revoke                      |
| Catalogue        | Branch-scoped category create/update/archive, paged menu, item create/update/archive and image upload                       |
| Dining           | Table create/list/update, QR read/rotate/revoke, and dining session open/close                                              |
| Theme governance | Compiled catalogue, drafts, publish, restaurant and branch assignment reads and compare-and-swap assignment                 |
| Public           | QR-scoped menu, guest join, guest session proof, and WebP media served through short-lived grants                           |

The definitive path, method and schema for all 44 contract operations is in [OpenAPI v1](openapi.v1.json). Phase 0 `/health/live` and `/openapi.json` retain their original shape.

## E. Authentication and authorization

Passwords use salted scrypt. Founder TOTP enrollment requires a separately delivered initial setup code. OTP time steps and challenges are replay-protected. Founder privileges require a recent MFA login. There are opaque staff/founder sessions, hashed recovery codes, time and revocation checks, branch-scoped invitation acceptance and audit events. Roles are checked against the database and verified context on requests. Kitchen staff can view scoped table status; kitchen mutation, founder support, and order workflows are outside Phase 1.

## F. Database migrations

[Migration 0002](../../infrastructure/migrations/0002_phase1.sql) extends the existing organization, menu, table, guest and theme records. It adds account credential infrastructure, media metadata, modifier groups, scoped invitations, onboarding receipts, normalized uniqueness rules and separate runtime and digest lookup roles. Both migrations ran in embedded and native PostgreSQL tests. The native suite used separate restricted logins and concurrent pool connections. Production role provisioning, connection pooler and grants require host qualification.

## G. Restaurant and branch management

Founders can onboard a restaurant and first branch transactionally with an idempotency key, initialize operational entitlements, persist the brand/profile and issue an owner invitation. Owners can manage profile and branches within their permission scope and manage non-owner staff memberships. A founder can change restaurant status, branding and delegation policy. Restaurant mode and currency are set at onboarding. Changing authority or currency later requires an explicit migration.

## H. Menu engine

Standalone menu management covers categories and sort metadata, descriptions, integer minor-unit prices, image references, dietary and allergen metadata, variant deltas, modifier selection limits, visibility, temporary and branch-local scheduled availability, and monotonic branch revision tracking. The public projection does not include internal restaurant/contact data or unpublished catalogue state. The focused image pipeline limits input, pixels, output size and stored quota. SmartDukaan-dependent catalogue and table writes return a capability error.

## I. QR engine

Permanent opaque tokens resolve via a separate digest lookup connection. Authorized staff can retrieve the printed URL, revoke it or rotate it. The at-rest reprint ciphertext is encrypted and bound to the table. No internal table identifier or integration secret appears in the printed code. Normal dining sessions do not change the QR.

## J. Guest session status

Staff can open and close a single active session per branch table. Database constraints and row locks prevent competing sessions. Guest admission accepts an optional short-lived PIN. Multiple distinct guests can join under bounded limits. Guest authority expires independently and is rejected when a dining session closes or expires. Physical presence and financial settlement are separate concepts.

## K. Theme status

The API reads compiled definitions from the same versioned metadata used by the frontend. Foundation SDK v1 tokens and density are validated on draft and publication. Exclusive releases are scoped by founder policy. Restaurant defaults and branch overrides are version-pinned and audited. Assignment replacement handles rollback. The customer projection falls back to the restaurant assignment or the bundled emergency configuration. Restaurant customization in Phase 1 covers branding where specifically delegated. Visual authoring remains with Antigravity.

## L. Actual verification

| Command                                                                                              | Result                                                                                                                              |
| ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile`                                                                     | Passed                                                                                                                              |
| `pnpm format:check`, `pnpm lint`, `pnpm typecheck`                                                   | Passed                                                                                                                              |
| `pnpm test`                                                                                          | 25 passed in six files, including unchanged Phase 0 tests and eight new API cases                                                   |
| `pnpm exec vitest run tests/integration/phase1.api.test.ts` with a fresh local native PostgreSQL URL | Eight passed, including the competing session-open requests through independent restricted pools                                    |
| `pnpm build`                                                                                         | Five applications built                                                                                                             |
| `pnpm test:e2e`                                                                                      | All 24 existing Chromium checks passed across desktop, mobile and tablet                                                            |
| Built server smoke test on loopback                                                                  | Liveness, Phase 1 capabilities, versioned OpenAPI and anonymous-session rejection worked with distinct restricted PostgreSQL logins |
| `pnpm audit --json`                                                                                  | Zero vulnerabilities reported by the registry advisory scan                                                                         |

Local test timings are fixture timings. The verification does not use real restaurant, guest or integration data.

## M. Security findings

The scoped tests passed for cross-restaurant and cross-branch denials, role escalation rejection, MFA replay, session and recovery revocation, public field projection, exclusive release authorization and separate lookup grants. Scrypt parameters follow OWASP's scrypt recommendation. TOTP is usable for this acceptance phase. The production security assessment still needs a phishing-resistant founder authenticator and a recovery exercise. [OWASP password storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) · [NIST authentication guidance](https://pages.nist.gov/800-63-4/sp800-63b.html)

## N. Performance findings

Public reads use bounded pages and aggregate variant/modifier lookups rather than per-item network requests. Native PostgreSQL 17.12 selected an index scan on `qr_tokens_token_digest_key` for the restricted QR lookup. Branch menu reads and writes use transaction-local scope and revision locks. DB pools, timeouts, decoded uploads, password computation and image decoding have explicit process bounds. The native suite used a tiny fixture and does not establish commercial throughput, latency or free-tier capacity.

## O. Zero-cost compliance

INR 0 expenditure. The phase uses existing hardware, an isolated local PostgreSQL instance for tests and commercially suitable open-source packages. No paid provider, domain, notification channel or production deployment was activated.

## P. Known blockers and limitations

- SmartDukaan capabilities need independently qualified public contracts. DineFlow does not reach its private systems.
- Hosted PostgreSQL restrictions, reverse-proxy controls, restore, key rotation, audit and throttle retention, durable media backup and capacity remain rollout qualification work.
- Recovery requires a privately held code, the existing second factor for founders and a verified operator process for lost recovery material. There is no paid or automated delivery.
- Order submission, advanced kitchen processing, financial operations, automated messaging and a local edge service remain outside this phase. Frontend binding is Antigravity's work.

## Q. Antigravity integration

Start with [the versioned contract and examples](frontend-contract.md). Gate screens on capabilities. Use a volatile bearer context, handle explicit deny/stale/unsupported outcomes and leave QR tokens out of telemetry. The browser reads the opaque value from the URL fragment and sends it in the menu or join body. Use the authoritative API response for display prices and eligibility, and preserve app-specific presentation controls and emergency fallback. Run the API locally using [the operations guide](operations.md).

## R. Phase 1 acceptance assessment

The local backend gate covers the standalone onboarding, menu, QR, guest-session, authentication and theme flows. The Phase 0 frontend remains a labelled preview until Antigravity binds these contracts. Commercial rollout and any next phase need a separate decision after qualification.
