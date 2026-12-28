# DineFlow QR UI/UX overhaul: delivery report

Branch `ui-overhaul/product`, created from `release/v1.0.0` at `ccb1916`. Not merged and not deployed. The public demo is unchanged, and rollback is simply not merging the branch.

## What changed

- **One design system** for type, spacing, colour, controls, status, loading, empty and error states, and dark mode.
- **Customer menu**: restaurant and table header, search, diet filters, sticky categories, dish photos, a dish sheet with sizes, add-ons and instructions, a persistent cart bar, "Send to kitchen", order tracking, and table service (waiter, water, bill) with status.
- **Today**: order value, orders, active tables, new, preparing, ready and delayed; table cards with state, value, elapsed time and next action; best sellers with photos; busy hours.
- **Tables & QR**: table cards with occupancy; each opens its session, permanent QR, download, print and settings.
- **Menu management**: photo list with search, category filter and an availability switch. Essential fields first, everything else under "Advanced options".
- **Analytics, feedback, support**: column charts, dish photos, review cards and a clear support access status.
- **Kitchen and waiter**: large tickets with elapsed time, photos, quantities and instructions; waiting table requests on top for waiters.
- **Founder console and Theme Studio**: restyled; the Studio preview now uses the real customer menu markup.

## Controls removed or simplified

| Where             | Change                                                                                                                             |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Appearance        | "Dashboard navigation" removed: it had no visible effect. The stored value is kept.                                                |
| Theme Studio      | "Checkout" and "Scheme" hidden, and the "menu" navigation option hidden: no visible effect. Stored values are kept.                |
| Customer ordering | The separate "Review order" step is gone. A changed price still asks for confirmation.                                             |
| Menu              | The photo uploads when chosen (no separate button). Reordering, bulk availability and kitchen stations moved to "More menu tools". |
| Tables            | The QR preview loads with the table. Regenerate and revoke stay owner-only under "QR security".                                    |
| Live service      | Raw "Table ID filter" hidden; duplicate "Orders today" and "Average time to ready" removed.                                        |
| Analytics         | "Active tables" and "Pending orders" removed from the date-range report; Today shows the current state.                            |

No backend capability or production data was deleted.

## Backend and contract changes

- Optional request header `X-DineFlow-Media: 1` adds a signed `imageUrl` to order lines, popular report items and menu listings. Without it, responses are as before.
- Public photo requests: limit raised from 45 to 600 per limiter window, and `Cache-Control: private, max-age=300`.
- Cloudflare worker and Edge adapter forward the new header. OpenAPI regenerated.
- **No migrations, SQL schema changes or new dependencies.**

Compiled customer themes are now layout presets over one shared ordering experience; the seven small per-theme component files are gone. A future theme with a truly different structure would need a new extension point.

## Verification

Run locally on Windows against the in-process database, with Chromium.

| Check                                  | Result                                                                                                                                                              |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Type check, lint, format check         | Pass                                                                                                                                                                |
| Unit and API tests                     | 34 passed                                                                                                                                                           |
| Production build                       | Pass                                                                                                                                                                |
| Browser tests (desktop, tablet, phone) | 32 passed, 4 skipped by the suite's own device conditions                                                                                                           |
| Covered by those tests                 | PIN-free QR ordering, cart submission and retry, kitchen progression, refusal and undo, waiter completion, theme assignment, appearance persistence, founder access |
| Photo access                           | Valid link 200; altered link and link reused for another photo 404; missing ticket 400; other restaurant 403; signed out 401; no `imageUrl` without the header      |
| Layout                                 | No horizontal page overflow on the main captured pages at 320, 390, 768, 1280 and 1440 px (dialogs were not swept)                                                  |
| Table QR printing                      | Single and bulk print layouts rendered in print emulation                                                                                                           |

Test steps in `tests/e2e/phase1-live.spec.ts` were updated for the new screens.

## Not verified

- The hosted Cloudflare and Supabase path, including header forwarding there.
- Physical phones, Safari, Firefox, screen readers, a paper printer and kitchen sound on real hardware.

## Known limitations

- A customer's cart and table session are lost if the page is reloaded (unchanged behaviour).
- Each photo has one stored size; it is lazy loaded, with no separate thumbnail.
- Unavailable dishes are hidden from customers rather than shown as unavailable.
- The application has no customer name or phone collection, so there was none to preserve and none was added.
- No set of 65 review images was found in the repository, so the gallery follows the application's own pages.
- Street Market remains a light design.

## Cost

Mandatory additional expenditure: **INR 0**. No paid service, font, kit or API was added.

## Local preview

Requires Node 24.

```sh
corepack pnpm install --frozen-lockfile
node scripts/preview/server.mjs
```

The command builds the apps, seeds synthetic data and prints the customer, restaurant, kitchen and founder addresses (port 4180) with the sample accounts. The founder's current authenticator code is the `founderCode` field at `http://127.0.0.1:4180/preview.json`. Data resets on each start.

## Screenshots

[Gallery with desktop and phone views](ui-overhaul-previews/README.md)
