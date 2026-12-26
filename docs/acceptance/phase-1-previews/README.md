# Phase 1 frontend screenshots

Captured from the Phase 1 applications in desktop Chromium. The browser connects to the actual Phase 1 API handlers and a disposable database containing synthetic restaurant records. The founder's preview canvas and the kitchen's linked station demo are labelled synthetic.

## Application surfaces

| Surface                   | Capture                                                             |
| ------------------------- | ------------------------------------------------------------------- |
| Customer QR menu          | [Customer, Modern Minimal](customer-modern-minimal.jpg)             |
| Restaurant administration | [Tables and QR](restaurant-tables.jpg)                              |
| Kitchen Display           | [Kitchen queue and verified branch connection](kitchen-display.jpg) |
| Founder administration    | [Theme Studio](founder-theme-studio.jpg)                            |

## Customer themes

| Theme              | Capture                                          |
| ------------------ | ------------------------------------------------ |
| Modern Minimal     | [Customer menu](customer-modern-minimal.jpg)     |
| Royal Luxury       | [Customer menu](customer-royal-luxury.jpg)       |
| Traditional Indian | [Customer menu](customer-traditional-indian.jpg) |
| Fast Food          | [Customer menu](customer-fast-food.jpg)          |
| Café Classic       | [Customer menu](customer-cafe-classic.jpg)       |
| Urban Dark         | [Customer menu](customer-urban-dark.jpg)         |

Run `pnpm build`, then run the desktop Playwright project with `DINEFLOW_CAPTURE_PHASE1=1` to refresh the captures. The capture flag is limited to the desktop project. Restoring the test database is unnecessary because the test starts from fresh migrations.
