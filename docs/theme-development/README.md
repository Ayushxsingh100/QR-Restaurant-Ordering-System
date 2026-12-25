# Theme SDK and publishing

A theme is reviewed React and TypeScript compiled alongside the app. The SDK lives in `packages/theme-engine`, the registry and examples in `packages/themes`, and shared shadcn/ui-compatible component conventions in `packages/ui`. The name and version form an immutable compiled identifier. The Phase 0 view interface takes a surface, heading and validated appearance configuration. Business workflows must enter later as typed view models and action intents; the application layer owns fetching, mutation, pricing, authorization and error states.

## Contract and lifecycle

1. Define an SDK-versioned manifest with a stable theme ID, version and shared/exclusive visibility. Use typed design tokens, supported CSS values and registered React views. Keep components keyboard accessible and responsive.
2. Founder creates a draft with reviewed compiled artifacts and allowed config fields. A future visual editor edits structured configuration only. Tenant customization can alter explicitly granted fields such as approved tokens and layout variants. Exclusive themes specify one approved restaurant.
3. Validate manifest, config, assignment eligibility and target bundle availability. Run visual and functional contract checks for each supported surface. Founder MFA authorizes publication. Published artifacts/manifests are immutable; edits create another draft.
4. Resolve valid published branch assignment, then restaurant assignment, then built-in emergency theme. Missing, withdrawn, invalid, exclusive-to-another-restaurant or uncompiled records cannot execute. Assignments are versioned; rollback selects a retained, approved published version by an audited compare-and-swap update. Global withdrawal can force fallback.
5. Future theme lifecycle writes use the founder management API. Browser applications get a projected assignment and approved config. Bundle sources are imported through the registry and built in CI. Configuration stores no JavaScript, HTML snippets or import URLs. Keep an emergency compiled theme available in every release.

Phase 0 includes a standard and emergency compiled renderer, validated hex colors and density, registry resolution, and relational models for theme definitions, published versions and assignments. Visual editor, publication API, audit events, historical rollbacks, component error boundaries and richer per-theme schemas remain to implement.
