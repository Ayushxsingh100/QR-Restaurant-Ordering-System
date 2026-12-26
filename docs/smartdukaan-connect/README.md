# SmartDukaan Connect boundary

The supplied directive reports SmartDukaan Connect v1 revision 1.6.0, public REST/OpenAPI, capability discovery, SDKs, scoped credentials, manifests, signed events, idempotency and reference mapping. These are supplied compatibility claims. This repository has no independently verified SmartDukaan specification, endpoint, credentials, SDK calls or private-system access. Restaurant-specific public kitchen integration is unavailable.

| Item                | Phase 0 boundary                                                                                                                                                                       |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Billing adapter     | An interface returns explicit availability for catalogue, table, kitchen, charge, invoice and payment capabilities. Standalone returns unsupported for provider operations.            |
| SmartDukaan adapter | Fails closed for every capability pending public contracts and tenant-scoped verification.                                                                                             |
| Synthetic adapter   | Test-only evidence models matching branch scope, expected revision and positively supported capabilities. It makes no external calls.                                                  |
| References          | Unique mapping by restaurant, branch, connection, resource kind and local/external ID. Financial reference tables contain status and identifiers.                                      |
| Delivery            | Inbox deduplicates by connection and provider event ID; outbox deduplicates by connection, operation and idempotency key. Both carry durable status, bounded retries and lease fields. |

A future verified public client must negotiate the exact revision and scopes and bind every reported capability to an approved-operation contract. Unknown or revoked abilities return unsupported. Public kitchen calls remain disabled until documented and verified. Never synthesize provider records or fall back to standalone authority for a connected tenant.

Validate signatures on the original bytes using the provider's official SDK or documented scheme and enforce timestamp/replay constraints before normalization. Persist event ID and digest first. An identical replay returns the recorded result. The same key with a different digest is a conflict and audit event. Process only minimal allowlisted fields. For outbox delivery, commit business mutation plus enqueue atomically. Claim rows using a transactional lease, keep the same idempotency key across retries, and resolve remote timeouts by reconciliation before any retry that could duplicate work. Store credentials as references to injected secrets and sanitize request logging.

The [Phase 4 integration guide](../phase-4/integration-and-automation.md) records current qualification, branch configuration, and the durable queue verification. Issuer trust, production event verification and actual synchronization await the public provider contracts and scoped credentials.
