# Built-in workspace designs

The restaurant owner can open **Settings → Appearance**, select a design card,
and click **Save appearance**. The change is persisted for that restaurant,
not just for the current device. Classic is the existing layout and remains
the default; Street Market is an optional alternative. Waiter and kitchen
workspaces read the same saved appearance when opened or refreshed.
Restaurant data, customer menus, order states, table QR tokens, reports and
staff permissions do not change when designs are switched.

## Street Market

Adapted from the provided restaurant POS reference: warm cream canvas,
deep navy sidebar, orange outlined buttons, Inter body text and Bangers
display headings, white cards, warm dividers and compact status controls.
The kitchen has a dark navy board by default with New/Cooking/Ready lanes
when viewing all tickets; its existing light/dark, station, sound, refusal,
undo and service controls still work. The current responsive navigation is
retained rather than forcing a small-screen register layout.

The template styles the live owner overview, order/service workspace,
tables and QR, dishes, reports, branding, reminders and related forms.
It deliberately does not build the referenced cash register, receipt printing,
payment processing, shift cash accounting, tax invoicing, inventory or
financial reconciliation. Those are outside DineFlow QR's operational scope.
The six guest menu themes remain independent.

## Storage and permissions

The existing scoped appearance contract accepts an optional `template` key
with values `classic` and `street-market`. Older records without a key are
valid and render Classic. Saving Classic omits the key; other existing
appearance fields and customer branding remain intact. The existing
restaurant owner authorization, tenant scoping, storage and audit path
are used; ordinary staff inherit the setting without permission to edit it.
Founder platform appearance may be selected separately from founder platform
settings. This does not grant any extra customer theme or branding privileges.
Deploy the UI and API together: older strict clients cannot parse the new
optional response property when Street Market is selected. No migration,
hosted resource or paid plan is required.

## Adding future designs

1. Add a reviewed template ID to `workspaceTemplate` in
   `packages/contracts/src/business.ts`.
2. Add the name, description and preview to the compiled registry in
   `packages/themes/src/live/BusinessDesign.tsx`.
3. Scope the new CSS tokens and layout rules to that template in
   `workspace-templates.css`; keep the Classic fallback and business actions.
4. Update the saved-value contract and generated OpenAPI documentation.
5. Verify owner selection, a refreshed staff/kitchen screen, returning to
   Classic, role/tenant isolation and mobile reflow.

No database-stored code, remote stylesheets or external font calls are used.
The Latin Bangers and Inter fonts are bundled from the Fontsource 6.0.1
packages, using SIL Open Font License 1.1. The full copyright and license texts
are in `packages/themes/src/live/workspace-fonts/`. Existing Mukta supplies
Devanagari fallback and system fonts cover unsupported scripts.
