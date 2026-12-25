# Phase 0 frontend integration and SDK handoff

The frontend foundation consumes the existing compiled SDK v1 and uses its registry resolver without modifying resolver code or schemas. The four existing Vite shells still mount `FoundationSurface` with their original surface and heading. All fixture content, markup, styles and assets live under `packages/themes/src/frontend`. The standard renderer and emergency renderer retain their original view, manifest and configuration. Registry precedence stays branch assignment, restaurant assignment, then emergency fallback.

## Compiled preview surfaces

Six customer concepts each have an SDK v1 manifest with a stable slug, version `1` and shared visibility. Their React views use the approved Eleven & Olive art direction. The selector in the customer shell resolves one compiled theme using a local allowlisted publication fixture. The fixture is an input to the existing resolution API; the preview has no publication service. Restaurant, kitchen and founder share a compiled operational preview renderer with a fixed neutral visual system.

Each concept uses the three existing hex tokens, the density setting and compiled styling. Guest asset choice, button styles, structure and typography come from reviewed code. The Studio demonstrates typography and layouts from a bounded set of registered concepts. Its preview fields change component state only and reset on reload. The Studio never writes configuration, creates a theme, publishes a version, or changes assignments. There is no execution or import of code stored as configuration.

## Visual assets and primitives

- The existing `@dineflow/ui` Button is consumed with theme-level classes. The shared component's public API and styling defaults are unchanged.
- Manrope, Newsreader and Barlow Condensed Latin WOFF2 files were taken from the approved preview's Fontsource packages. Their unmodified SIL Open Font License files ship with the assets. Source package versions were Manrope 5.2.8, Newsreader 5.3.1 and Barlow Condensed 5.2.8. A later multilingual rollout needs font coverage and locale-specific typography beyond these Latin subsets.
- The menu contact sheet is the same original AI-generated food artwork approved in the design workspace. The six crops are CSS framing of that unchanged asset. The image depicts the fictional venue's sample menu and needs no provider access. Review photo sizes and real menu imagery with the customer application contracts before roll-out.
- Lucide React 0.468.0 provides interface icons. `@axe-core/playwright` 4.11.1 is a development-only checker. See the [dependency license inventory](../dependency-licenses.md).

## Contracts to coordinate with Codex

The existing view receives `surface`, `heading` and validated `config`. It supplies no verified identity, tenant or branch projection, publication metadata, operational facts or actions. Future extension should use an explicit new SDK version and a compatibility path for existing SDK v1 themes.

| Area                            | Required boundary                                                                                                                                                                                                                                                                          |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Theme assignment read           | A public, server-projected eligible assignment, branch inheritance, version and asset identities. Keep the existing fallback order and validate the manifest/config before committing it to the UI.                                                                                        |
| Customer catalogue and session  | Typed public venue/branch/table and optional verified guest session projections; localized catalogue, server-provided pricing/availability, variants, modifiers and declared allergens. Resolve authorization on the server.                                                               |
| Customer actions and errors     | Shell-owned guest admission, cart validation, idempotent order submission, explicit retry/conflict/unknown outcomes and authorized request flow. Expose allowlisted, typed intents to themes.                                                                                              |
| Restaurant administration       | Scoped order, table and guest-session reads, service queue, verified staff capabilities and explicit operational-value estimates. Add command-specific permission and conflict states.                                                                                                     |
| Kitchen                         | Station-authorized ticket projection, server times, explicit partial readiness, optimistic version state, mutation results, reconnect cursor and stale/offline status.                                                                                                                     |
| Founder catalogue and lifecycle | Read-only version history, reviewed artifact identity, draft and published config, exclusivity, branch/restaurant eligibility and customization grants. Authenticated founder commands must audit create, duplicate, publish, assign and rollback with actor, scope, version and revision. |
| Studio editing and validation   | Versioned allowlisted config schemas, layout and font IDs, asset references, effective permissions, bounded values, contrast and viewport checks. Use trusted release metadata and server-side scope validation.                                                                           |
| Application shell               | Stable loading, empty, error, expired and stale states, safe rendering fallback and bundle measurement. Full localization and screen-reader and assistive-technology evaluation remain release gates.                                                                                      |

Keep API calls, authoritative composition, permission enforcement and form side effects in application-owned boundaries. The example prices, counts, times and version assignments on this phase branch are illustrative fixtures.

The previous independent prototype remains an art-direction reference. This integration intentionally ships only SDK-supported compiled presentation and safe local preview controls.

[Frontend Phase 0 acceptance report](../acceptance/frontend-phase-0-report.md)
