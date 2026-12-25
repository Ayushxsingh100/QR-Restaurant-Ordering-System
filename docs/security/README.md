# Security foundation

| Actor           | Required identity and authorization                                                                                                                                   |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Founder         | Individual identity with phishing-resistant MFA, step-up for grants, theme publication, entitlement changes and emergency actions                                     |
| Owner           | Verified staff identity, active tenant and explicit branch membership. Role can manage permitted restaurant and branch settings.                                      |
| Manager         | Active branch membership, permitted operational configuration and supervision.                                                                                        |
| Kitchen         | Active branch membership and station permission. Minimal operational ticket views.                                                                                    |
| Waiter          | Active branch membership and scoped service workflow.                                                                                                                 |
| Guest           | Short-lived credential bound to server-resolved tenant, branch and a specific active dining session.                                                                  |
| Integration     | Separate machine identity per connection, explicitly granted provider scope and key rotation.                                                                         |
| Founder support | Explicit approved reason, time-boxed restaurant/branch grant and verified MFA. Start and end events are audited. No implicit use of cross-tenant runtime credentials. |

This phase provides a permission function for already verified actor claims, process liveness rate limiting, redacted structured HTTP error handling, SQL RLS and validation utilities. Identity providers, sessions, MFA, support grant issuance, auth routes, credential rotation, production policy and audit enforcement require implementing and verifying identity flows before tenant endpoints exist.

## QR and guest admission

Issue 32 random bytes with Node cryptography, encode as opaque base64url, store only a SHA-256 lookup digest and keep the printed QR unchanged across dining sessions. If reprinting is required, retain the original operator-controlled print artifact securely or explicitly revoke and replace the token. Do not log QR paths or raw credentials. Design a narrowly scoped, rate-limited server lookup for the digest that yields only the resolved table scope. Its role and grant must be independent of the tenant application pool. Missing, revoked and expired tokens use a generic response.

Printed QR possession indicates knowledge of a token. Require an active unexpired dining session and optionally short-lived staff-issued joining verification, rate-limited per table/IP and single-use if configured. Issue a separate revocable guest credential and check session status on each authorization. Limit join and order submission by tenant, branch, table, session and abusive network patterns. Process-level liveness limits in the scaffold cover a single runtime only. A shared limiter or trusted proxy enforcement is a deployment requirement for exposed guest APIs.

Calculate or verify price and availability on the server from the mode-specific authority. Ignore client claims of tenant, table and price entitlement. Deduplicate mutations with scoped idempotency keys, bounded validity and stored canonical request fingerprints. Keep admission, order, history and outbox writes atomic.

## Browser and API hardening

Use cookie-based browser identity with Secure, HttpOnly, appropriate SameSite, CSRF token and exact trusted Origin on unsafe requests. Rotate credentials at session establishment and privilege elevation. Logout revokes server state. Use a strict CSP, output escaping and validated text-only theme values. Cross-origin routes require explicitly allowed origins. Trust forwarded proxy metadata only behind configured proxies. Keep provider secrets out of code, logs and browser bundles. Sanitize integration and audit payloads, restrict support views, review dependency advisories, and verify tenant isolation across normal, admin, worker and cache paths before release.
