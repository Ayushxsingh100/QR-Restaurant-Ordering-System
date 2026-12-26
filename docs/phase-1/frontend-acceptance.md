# Phase 1 frontend acceptance

## A. Executive summary

The four existing DineFlow applications now use the Phase 1 API for the customer, restaurant, kitchen and founder workflows supported by the published contract. The approved Phase 0 design review remains available. The customer shell selects one of six compiled layouts for the menu and retains a bundled emergency renderer.

## B. Branch and baseline

- Frontend branch `phase-1/frontend`, developed in a dedicated worktree.
- Base `41e2006e8396c811741be7fa2db5fe64c488416f` from `phase-1/backend`, which includes the backend foundation `f96707c4d1fd84ec3e728a4600fff6e90567f17d` and the Phase 0 frontend integration.
- The published [frontend contract](frontend-contract.md) defines API version `1.0.0`.

## C. Files

| Location                                                                          | Changes                                                                                                                                        |
| --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/*/src/main.tsx`                                                             | Four browser app entry points mount the Phase 1 shell.                                                                                         |
| `packages/themes/src/live/`                                                       | Shared API adapter and form primitives, authentication, onboarding and administration, QR cards, customer menu and theme layouts.              |
| `packages/themes/src/frontend/`                                                   | Reuse of the approved Studio canvas and contrast calculation.                                                                                  |
| `packages/themes/package.json`, `pnpm-lock.yaml`, `docs/dependency-licenses.json` | Shared schemas and pinned local QR dependency.                                                                                                 |
| `vite.shared.ts`                                                                  | Optional same-origin local Vite proxy for Phase 1.                                                                                             |
| `tests/e2e/`                                                                      | Browser integration and API state checks. The existing keyboard test now waits for the lazy view to load before its original focus assertions. |
| `docs/phase-1/`, `docs/acceptance/phase-1-previews/`                              | Integration notes, acceptance report and screenshot handoff.                                                                                   |

## D–E. API integrations and previews

The [integration handoff](frontend-integration.md) records the API-backed operations and the remaining preview-only features for each app. Screenshots use synthetic records in a disposable database. Real Phase 1 mutations affect that test database during verification. The cart and kitchen ticket demo are explicitly labelled. Neither can submit orders or process kitchen work.

## F–G. Screenshots

The [screenshot gallery](../acceptance/phase-1-previews/README.md) includes all four application surfaces and all six customer layouts.

## H. Founder Theme Studio

The Studio reads compiled versions and releases. Founders can edit validated display tokens, use the responsive preview, save drafts and publish an eligible compiled version. Restaurant and branch assignments use the current server revision. Rollback is expressed as assigning an earlier eligible published version. Branding and customization permission controls are in Founder Configuration. Uploading arbitrary code and drag-and-drop layout authoring are outside the current contract.

## I–K. Verification

Verification runs against the pinned workspace dependencies and built applications. The Playwright integration routes browser requests through the actual Fastify handlers and the applied PostgreSQL migrations in a disposable PGlite database. A separate browser test uses labelled contract fixtures to exercise service failure, access restrictions and emergency fallback.

| Check                            | Result                                                                                                                                    |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile` | Passed with pnpm 11.25.0.                                                                                                                 |
| Prettier, ESLint and TypeScript  | Passed.                                                                                                                                   |
| `pnpm test`                      | 25 passed across 6 files, including the existing backend integration tests.                                                               |
| `pnpm build`                     | All five application builds passed.                                                                                                       |
| Chromium Playwright              | 30 passed across desktop, tablet and mobile. The Phase 1 scenarios explicitly check mobile reflow at 320 px.                              |
| Accessibility                    | Keyboard skip-link checks and automated axe WCAG A/AA checks passed for the tested states, including all six customer layouts on desktop. |
| `pnpm audit --audit-level=low`   | No known advisories reported.                                                                                                             |

## L. Performance

The built customer entry is approximately 111 kB gzip. The on-demand public menu module is approximately 4.3 kB gzip. Each individual layout chunk is approximately 0.16–0.21 kB gzip. The approved design review includes a roughly 3.2 MB image contact sheet. The live menu uses signed WebP images. The sizes come from the local build output.

## M–N. Required extensions and known limitations

The [integration handoff](frontend-integration.md#contract-gaps) lists the needed workspace discovery, founder directory, owner theme visibility, dining-session discovery and other API extensions. Staff currently use verified resource reads and manually supplied IDs for context. Mobile reflow is covered by Chromium emulation. Physical QR scanner, printer and device qualification remain outside this acceptance run.

## O. Expenditure

INR 0. The implementation used the existing public repository, local tooling and commercially suitable open-source dependencies.

## P. Acceptance gate

The standalone Phase 1 frontend passed the local acceptance checks. Order submission and live kitchen ticket processing are Phase 2 work. Financial features, provider operations and production qualification remain separate.
