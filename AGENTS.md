# DineFlow QR engineering rules

- Preserve founder ownership and the INR 0 mandatory spend policy. Payment plans, automatic upgrades, external deployment and Phase 1 are outside Phase 0.
- Use separate branches for phases. Verify locally, record failures, and push completed work to the authorized GitHub repository. Review staged files for credentials, tenant data and unrelated changes before pushing.
- Maintain strict TypeScript, exact direct dependency versions and a frozen pnpm lockfile. Review transitive licenses and security advisories when dependencies change. Keep examples secret-free.
- Resolve restaurant and branch scope from verified server-side identity and membership. Apply authorization and validation at the use-case boundary and force PostgreSQL RLS with a restricted runtime role. Never trust caller IDs, QR possession or prices as authority.
- Keep financial records, payment verification, statutory billing and inventory authority external. Connected and standalone authority are mutually exclusive. Never infer SmartDukaan endpoints or access its private systems.
- Preserve transactional tenant checks, scoped idempotency, audit and inbox/outbox guarantees. Do not equate operational completion and financial settlement.
- Themes consume typed presentation props and intents. Publish only reviewed, compiled React sources with validated manifests and versioned configuration. No runtime evaluation of stored source.
- Codex owns core, contracts, database, API, authorization, integration, shared theme contracts, security and tests. Antigravity owns visual theme components, layouts, assets and tokens. Coordinate changes to shared contracts through the handoff document. See [handoff](docs/handoff.md).
- Clearly label implemented, scaffolded, proposed, blocked and unverified work. Use the acceptance checklist to stop at the current phase.
