# DineFlow QR

DineFlow QR is a multi-tenant restaurant ordering and operations platform. The current standalone release candidate is `v1.0.0-rc.2`. The [installation and operations guide](docs/deployment/commercial-release.md) covers venue setup, portable backups, and the remaining launch checks.

## Local setup

Use Node.js 24 LTS and pnpm 11.25.0. The four browser apps have live workflows and clearly labelled design previews. The API exposes liveness, release readiness and OpenAPI.

```sh
pnpm install --frozen-lockfile
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm exec playwright install chromium
pnpm test:e2e
```

Run the API with `pnpm --filter @dineflow/cloud-api dev` and open `http://127.0.0.1:3000/health/live` or `/openapi.json`. The listener defaults to loopback. Copy `.env.example` to `.env` only to override local settings. Run an individual browser app with `pnpm --filter @dineflow/customer-web dev`.

## Engineering references

- [Product requirements and roadmap](docs/product-requirements/README.md)
- [Architecture and state machines](docs/architecture/README.md)
- [Data ownership](docs/data-ownership/README.md)
- [Database design](docs/architecture/database.md)
- [SmartDukaan boundary](docs/smartdukaan-connect/README.md)
- [Theme SDK and publishing](docs/theme-development/README.md)
- [Security model](docs/security/README.md)
- [Zero-cost deployment](docs/deployment/README.md)
- [Disaster recovery](docs/disaster-recovery/README.md)
- [Acceptance and project status](docs/acceptance/README.md)
- [Phase 0 completion report](docs/acceptance/phase-0-report.md)
- [Phase 0 frontend acceptance and screenshots](docs/acceptance/frontend-phase-0-report.md)
- [Phase 1 frontend API contract](docs/phase-1/frontend-contract.md)
- [Phase 1 local setup and security boundaries](docs/phase-1/operations.md)
- [Phase 1 backend acceptance report](docs/phase-1/acceptance.md)
- [Phase 1 frontend setup and integration](docs/phase-1/frontend-integration.md)
- [Phase 1 frontend acceptance and screenshots](docs/phase-1/frontend-acceptance.md)
- [Phase 2 standalone ordering and local operation](docs/phase-2/ordering.md)
- [Phase 3 business management and theme development](docs/phase-3/business-and-themes.md)
- [Phase 4 integration and automation setup](docs/phase-4/integration-and-automation.md)
- [v1.0.0 release candidate and installation](docs/deployment/commercial-release.md)
- [Antigravity handoff](docs/handoff.md)
- [Dependency licenses](docs/dependency-licenses.md)
