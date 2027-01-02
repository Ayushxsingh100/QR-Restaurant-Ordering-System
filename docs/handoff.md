# Codex and Antigravity handoff

## Shared foundation and Phase 1 checkpoint

Use [`integration/phase-0-approved`](https://github.com/Ayushxsingh100/QR-Restaurant-Ordering-System/tree/integration/phase-0-approved) as the shared Phase 0 base. Its approved application and test source revision is `8f0e97d56652984af5c5a1b1a259c755341a6877`, which contains backend foundation `f96707c4d1fd84ec3e728a4600fff6e90567f17d`. The integration branch adds coordination documentation. See the [consolidation report](acceptance/phase-0-consolidation.md).

Antigravity can use the previously published Phase 1 API checkpoint [`f57f7c874632bff5568a1c6152c78a71c3c4ebd1`](https://github.com/Ayushxsingh100/QR-Restaurant-Ordering-System/commit/f57f7c874632bff5568a1c6152c78a71c3c4ebd1). Version `1.0.0` introduced shared TypeScript validators, synthetic fixtures, capability discovery and OpenAPI. For current work use the [published backend contract](https://github.com/Ayushxsingh100/QR-Restaurant-Ordering-System/blob/phase-1/backend/docs/phase-1/frontend-contract.md) and its matching generated OpenAPI. Keep the checkpoint immutable. Communicate additive changes in the handoff, update validators, fixtures and OpenAPI together, and use a new API version for breaking changes.

## Ownership and integration

Antigravity owns theme component trees, responsive layouts, accessible interaction design, visual styles and assets. Codex owns theme engine internals, backend business logic, app bootstrap and routing, persistence, database security, authentication, authorization, API transport, integrations and CI. Codex maintains the API and SDK schemas, with Antigravity reviewing presentation-facing changes. Both owners review shared UI and changes to typed view or intent interfaces.

Use separate backend and frontend worktrees and keep each change independently reviewable. Check ancestry and review a prospective merge before updating an existing phase branch. Merge by fast-forward when possible and use a reviewed merge commit when histories diverge. Push only the intended refs. Existing Phase 1 checkpoint and implementation commits stay in the published history.

Use [theme publishing contracts](theme-development/README.md) for the manifest and theme view props. Add a compiled theme with a distinct ID/version and register it in source. Verify the desktop, mobile and tablet surfaces and retain the emergency renderer. Add accessibly labeled controls and real visual states only when the app can supply the typed data or action. Do not read credentials, call database/provider clients, or trust pricing/state decisions from a theme. Present future domain objects through typed adapters agreed with Codex.

Integration touchpoints are the registry, manifest validation and minimal surface entry points. Keep SDK v1 manifests, validated colors and density, and resolution through branch assignment, restaurant assignment and emergency fallback. Request a versioned SDK extension with a compatibility path for unsupported views and intents. Coordinate intended browser assertion changes. Keep tokens within structured schemas and use compiled assets with documented commercial-use rights.

At the backend handoff, the four routes showed a heading and fallback renderer. The frontend work extends those routes through the existing presentation boundary.

The Phase 0 frontend branch integrates the approved presentation through the existing SDK. Its visual fixtures, ownership boundaries and missing application contracts are documented in the [frontend integration handoff](theme-development/frontend-integration.md).

## UI overhaul (branch `ui-overhaul/product`, awaiting founder review)

The presentation changes span the theme package and a small, additive API extension. See the [delivery report](acceptance/ui-overhaul-report.md).

- A client that sends `X-DineFlow-Media: 1` receives an optional `imageUrl` (signed, branch-scoped, or `null`) on order lines, popular report items and menu listing items. Without the header the response shape is unchanged, so strict older clients keep working. The Cloudflare worker and Edge adapter forward the header.
- Public media now allows 600 requests per limiter window (previously 45, shared sizing with the menu call) and answers with `Cache-Control: private, max-age=300`, matching the ticket lifetime.
- Compiled customer themes are layout presets over one shared ordering experience. The per-theme component files were removed. Theme SDK v1 manifests, resolution order and the emergency fallback are unchanged.
- No migration, SQL or dependency change.

## Cost and release limits

Phase 4 adds migration `0005` and the migration-gated integration, notification, and automation API. The [Phase 4 guide](phase-4/integration-and-automation.md) records which controls are available and which provider contracts are required before live activation.

Phase 5 adds migration `0006` for durable kitchen-action replay. The Cloud API retains order authority; the SQLite worker can reconcile preparation updates only. See [release operations](deployment/commercial-release.md) for startup, onboarding, restore and the remaining deployment qualification.

The cloud adapter adds the optional `operationsRealtime` v1 endpoint for branch-authorized invalidation grants. Kitchen and waiter retain their existing authoritative reads. Media responses can additionally use `image/jpeg` in cloud mode. Founder passkey endpoints require HTTPS and migration `0007`; authenticator verification remains mandatory. The approved theme SDK and layout contracts continue to apply. See [OpenAPI](phase-1/openapi.v1.json) and [serverless operations](deployment/serverless.md).

Table codes survive ordinary dining turnover. Opening a session defaults to PIN-free admission, and an owner can opt into a PIN when opening a session. The existing table availability flag pauses admission and new orders while leaving the printed menu link usable. QR rotation and emergency revocation require owner access.

Mandatory expenditure is INR 0. Use commercially suitable open-source dependencies and assets with notices. External infrastructure, provider access, paid services and production deployment are outside the foundation. Phase 0 previews use synthetic operational data. Phase 1 has separate local acceptance for its implemented scope. Hosted database roles and pooling, founder authentication and recovery qualification, hardware and assistive technology checks, localized font coverage and commercial asset budgets remain release considerations.

## Public experience

The public experience adds the migration-gated GET /v1/auth/workspaces endpoint. It returns the authenticated staff identity's restaurant and branch labels, time zones and eligible membership roles. The v1 session response and existing scoped operations keep their original contracts. See the [public experience review](acceptance/public-experience.md) and [OpenAPI](phase-1/openapi.v1.json).
