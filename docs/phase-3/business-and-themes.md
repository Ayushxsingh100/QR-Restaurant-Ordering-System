# Business management and theme development

Apply `infrastructure/migrations/0004_phase3_business.sql` after migrations 0001–0003 using the migration role. Back up an existing database before migration, then restart the API with the restricted runtime roles described in [local operations](../phase-1/operations.md). The server detects the migration before exposing the business and visual-theme APIs. The live applications use the existing same-origin API and authenticated branch selection. See the [OpenAPI contract](../phase-1/openapi.v1.json) for the additive endpoints.

## Managing restaurants

The owner dashboard uses the selected branch's time zone for calendar reporting. Reports summarize order counts and ordered menu value from operational records. Ordered value measures submitted orders and does not establish settled payments, verified revenue or financial accounts. Preparation and service durations use recorded state transitions. Older records may lack these timestamps. Table utilization describes recorded session activity. Branch comparisons only include branches the signed-in owner can manage. CSV exports are scoped and bounded.

Configure a branch's suggested kitchen station names in Menu management. A dish can have an explicit route or inherit its menu category. Station list changes preserve existing routes. Edit restaurant hours, QR presentation and white-label settings in the restaurant workspace. Kitchen and office appearance settings preserve the operational controls.

Founder MFA is required for platform operations. Set the resource limits, feature flags, entitlement validity and grace period for each restaurant in the directory. Capacity alerts compare actual counts to configured 50%, 70%, 85% and 95% thresholds. Suspension or archival is guarded while work is in progress. Grant scoped, time-limited support access from the owner workspace. The founder can read the authorized branch report while the grant is active, and access is audited. External host telemetry and connected-provider usage are unavailable in this setup.

## Visual themes

Use Founder Theme Studio to create or duplicate a configuration, reorder sections and preview at three widths. Draft edits stay private. Publishing validates the configuration and creates a release usable by assignments without a code build. An assignment can be global, restaurant-wide or branch-specific. Branch assignments take precedence. An exclusive design is only eligible for its restaurant. Roll back by selecting an eligible prior published release. Archived and unavailable releases resolve to an eligible default or the bundled emergency renderer.

Owners can choose permitted themes and edit the branding fields delegated by the founder. English and Hindi welcome and banner text can be supplied independently. Visual configurations store validated presentation data. Preview dishes in the studio are sample data.

## Compiled Theme SDK

1. A compiled customer theme is a layout preset on the shared ordering experience: list, grid or compact dishes, a heading style and an optional dark scheme. Add the preset in the [compiled registry](../../packages/themes/src/live/menu/registry.tsx) and keep extra CSS scoped to `.g-app[data-theme='<id>']` in [guest.css](../../packages/themes/src/live/guest.css). Menu, cart, tracking and table service are shared, so a theme cannot break them.
2. Declare a unique theme ID, semantic version and supported SDK version in [catalogue.ts](../../packages/themes/src/catalogue.ts). Register the preset under the same ID. The SDK validates registered manifests and applies only the assigned preset at runtime; an unknown or unreadable theme falls back to the bundled emergency presentation.
3. Run `pnpm --filter @dineflow/customer-web dev` for local preview with live API configuration, and assign the compiled theme to a test restaurant in Founder Theme Studio. Run `pnpm typecheck`, `pnpm test` and `pnpm build` before publishing a source release. Publish the reviewed application build and select its compiled version in the console.

Keep theme CSS scoped to the theme. Use supported tokens, typed properties and configuration for presentation. The server retains all authority over membership, QR sessions, pricing and order state. Stored configuration cannot supply executable JavaScript, TypeScript or HTML.
