# Lean restaurant operations

This change is based on the PIN-free permanent QR release. It is a review
branch, not a production rollout. No database migration, hosting change,
paid service, billing or inventory implementation is required.

## Removed from normal use

- Drag-and-drop table floor plan and coordinate editing. Existing floor
  coordinates remain stored; table setup uses a simple grid.
- Public television/menu display, including the old public display API
  (retired with a not-found response and an unsupported capability).
- Suggested add-on relationships and automatically computed popular-dish
  badges. Manually featured dishes remain. The public automation endpoint
  no longer performs the popularity aggregation.
- Kitchen speech synthesis. The standard sound and volume remain.
- Telegram delivery and its controls. Technical warnings are still
  recorded and visible to authorized founders.
- Unqualified provider configuration pages in the normal founder and
  restaurant interfaces. Standalone onboarding is the default; existing
  provider adapter, guarded server contracts and entitlement controls
  remain for separately qualified SmartDukaan integration.
- Drag-and-drop theme layer handling. Accessible up/down controls,
  previews, release publishing, assignment and rollback remain.

## Simplified

- Tables & QR is for table setup and permanent QR printing. Live service
  is the single workspace for orders, table sessions and service requests.
  Staff can open or close a table there; PIN and duration settings are
  optional. QR replacement and revocation remain owner-only security
  actions behind a separate disclosure.
- Owners enter normal currency amounts instead of minor-unit integers;
  conversion happens at the form boundary. The API, quotes and persisted
  money values retain their existing integer-minor-unit representation.
- Menu scheduling and additional analytics are expandable rather than
  occupying the primary workflow. Existing allergens, options, availability,
  customer feedback, reports and CSV exports remain.
- Featured dishes, reminders and WhatsApp contact share one settings page.
  Support remains accessible in the owner business workspace.
- The owner live overview uses the existing scoped real-time/adaptive
  polling hook and requests summary reports less frequently. A hosted
  Realtime connection is not assumed or enabled by this change.
- Founder theme design and compiled theme releases remain separate
  functions, with clearer labels. System health retains the isolated
  demo and technical-warning view.

## Compatibility and limits

Older automation clients can still read and send the existing contract
shape, but retired display and recommendation fields are returned disabled
and are ignored on save. The display storage and historical technical
warning delivery timestamps are not deleted. Existing table QR tokens,
restaurant data, order histories and theme versions are not rewritten.
Tenant authorization, audit, idempotency, price validation, backups,
MFA/passkeys and the separate self-hosted package remain intact.

The inspected release does not expose guest name/mobile collection in the
live QR ordering contract: this change neither removes such data nor
implements new personal-data storage. A dedicated, privacy-aware customer
contact feature and automatic account-to-branch discovery require separate
contract and authorization work. Existing manual workspace references are
retained as the fallback. This change does not claim to replace or qualify
the billing integration, hosted Realtime, cloud backup, or venue readiness.
