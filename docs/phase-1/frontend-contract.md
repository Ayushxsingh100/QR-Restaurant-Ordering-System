# Phase 1 frontend contract v1.0.0

The first contract checkpoint was published at commit `f57f7c874632bff5568a1c6152c78a71c3c4ebd1`. Develop against the [OpenAPI specification](openapi.v1.json), [TypeScript validators](../../packages/contracts/src/phase1.ts) and [synthetic fixtures](../../packages/contracts/src/phase1-fixtures.ts). Use `phase1Endpoints` to derive types with Zod input and output inference. Regenerate OpenAPI with `node scripts/phase1-openapi.mjs`. The per-operation implementation flag and the runtime `GET /v1/capabilities` response distinguish contract shape from live availability. Phase 0 liveness and renderers continue to work. The founder policy request gained an optional branding configuration since the checkpoint.

## Transport and permissions

- Use a same-origin HTTPS reverse proxy for browser clients when qualifying deployment. Local development may use loopback. Send the opaque access token as `Authorization: Bearer …` and keep it in memory. The API does not use ambient authentication cookies. Do not send auth secrets or QR tokens in URLs, logs or analytics. A QR link puts its opaque token in the browser fragment and the shell then puts it in the menu or join request body.
- Onboarding, platform policy and theme release/assignment require a founder session established with MFA. Menu/table management requires owner or manager membership. Staff invitation and role changes require owner membership. Dining-session actions are owner, manager or waiter actions. Staff requests always re-check account and memberships. Guest authorization has a separate token and re-checks the dining session.
- Restaurant and branch IDs in the path are context selectors. Server-side membership determines access. Restaurant-level owner routes take `X-DineFlow-Branch` for the actor's current branch. The public workflow derives scope from QR resolution and accepts no tenant selector.
- Post onboarding with a random `Idempotency-Key` of 16–128 URL-safe characters. Reuse that key only for the same request. A modified request produces a conflict. An owner invitation is returned only to the authorized founder. Staff invitations must be delivered out of band. Accepting an invitation for an existing active account requires proving its existing password.
- Auth flows distinguish an authenticated session from an MFA enrollment/verification challenge. Founder initial MFA setup also requires the separately provisioned setup code. Recovery codes are single-use and require secure offline delivery or storage. Recovery revokes existing sessions and never disables MFA.
- `limit` defaults to 25 and is bounded to 1–50. The UUID cursor is an exclusive resource-ID boundary and is valid only for the same scope and endpoint. `nextCursor: null` ends the list. The public menu has a snapshot revision. Send it with continuation requests and restart on `STALE_REVISION`.

## Endpoint groups

| Area                 | Interface                                                                                                       |
| -------------------- | --------------------------------------------------------------------------------------------------------------- |
| Capability discovery | `GET /v1/capabilities`                                                                                          |
| Identity             | `/v1/auth/*` login, MFA, invitation acceptance, recovery, current session and logout                            |
| Organization         | `/v1/restaurants` and scoped profile, policy, branches and staff routes                                         |
| Menu                 | Branch-scoped category and item operations, aggregate menu reads, media upload                                  |
| Tables and sessions  | Branch-scoped tables, QR retrieval/rotation/revocation and dining-session open/close                            |
| Theme governance     | Founder registry, drafts, publishing, current assignments and assignment replacement                            |
| Customer             | `POST /v1/public/menu`, `POST /v1/public/guests/join`, `GET /v1/public/guests/session`, signed WebP media reads |

## Error semantics

| HTTP      | Codes                                                                            |
| --------- | -------------------------------------------------------------------------------- |
| 400       | `INVALID_INPUT` for malformed or invalid fields                                  |
| 401       | `AUTHENTICATION_REQUIRED`, `INVALID_CREDENTIALS`, `MFA_REQUIRED`, `INVALID_JOIN` |
| 403       | `FORBIDDEN` when a verified actor lacks permission in its permitted scope        |
| 404       | `NOT_FOUND` for unresolvable table or resource                                   |
| 409       | `CONFLICT`, `STALE_REVISION`, `CAPABILITY_UNAVAILABLE`, `SESSION_CLOSED`         |
| 413       | `TOO_LARGE`                                                                      |
| 429       | `RATE_LIMITED`, with `Retry-After` where supplied                                |
| 500 / 503 | `INTERNAL_ERROR` / `UNAVAILABLE`                                                 |

Response bodies carry a safe localized-code candidate and a request ID. Development without a configured database keeps Phase 0 process liveness and reports Phase 1 handlers as unavailable. UI must handle pending/empty/denied/stale and unsupported states. Use integer minor units and the returned currency. Weekly menu slots use branch-local time and supplied weekday; overnight windows should be split at midnight. The public projection contains table label, branding, selected theme, available menu and guest admission requirements. Theme assignment is a CAS update by expected assignment revision; selecting a retained eligible published version is rollback. Keep emergency fallback bundled. A protected theme config contains three SDK v1 colors and density and does not carry executable data.

Standalone authority permits operational menu editing. Connected mode is modeled, while unsupported provider operations return `CAPABILITY_UNAVAILABLE`. Order submission, kitchen processing, financial records, automated notifications and local continuity remain outside this contract.

Changes to fields, permission gates and error semantics require an explicit update to the contract and generated OpenAPI. Coordinate breaking changes through a new API version. Fixture credentials never authenticate.
