# Codex and Antigravity handoff

Antigravity owns theme component trees, responsive layouts, accessible interaction design, visuals and assets under `packages/themes` and visual styles in the browser apps. Codex owns `packages/theme-engine`, data and API contracts, business logic, app bootstrap and routing, persistence, security, integration and CI. Treat `packages/ui` as a shared boundary. Coordinate component API changes with both owners. Keep backend branch and visual changes in independently reviewable commits or branches.

Use [theme publishing contracts](theme-development/README.md) for the manifest and theme view props. Add a compiled theme with a distinct ID/version and register it in source. Verify the desktop, mobile and tablet surfaces and retain the emergency renderer. Add accessibly labeled controls and real visual states only when the app can supply the typed data or action. Do not read credentials, call database/provider clients, or trust pricing/state decisions from a theme. Present future domain objects through typed adapters agreed with Codex.

Integration touchpoints are the registry, manifest validation and minimal surface entry points. Request SDK extensions for typed menu, cart, kitchen and staff view models before implementing those interactions. Preserve the test fixture's headings or coordinate intentional changes to browser assertions. Keep tokens within the structured schema and use compiled assets with documented commercial-use rights.

At the backend handoff, the four routes showed a heading and fallback renderer. The frontend work extends those routes through the existing presentation boundary.

The Phase 0 frontend branch integrates the approved presentation through the existing SDK. Its visual fixtures, ownership boundaries and missing application contracts are documented in the [frontend integration handoff](theme-development/frontend-integration.md).
