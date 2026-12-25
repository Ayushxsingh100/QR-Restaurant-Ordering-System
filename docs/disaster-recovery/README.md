# Disaster recovery

Use scheduled portable encrypted PostgreSQL exports onto founder-controlled storage. Configure a separate encrypted copy where existing approved capacity allows it. Preserve the app commit, migration manifest, tenant boundaries and restoration instructions. Provider snapshot availability is supplemental. Split database, secrets and hosted account recovery. Log backup freshness and test restoring to an isolated instance without real tenant credentials in test infrastructure.

Proposed initial operational objectives are a 24-hour RPO and four-hour RTO subject to successful drills and venue requirements. Measure downtime and data loss. Use the backup's age and the last acknowledged order/outbox checkpoint during reconciliation. Verify restored counts, schema versions, role grants, RLS and sampled integration reference consistency before reopening mutation routes. Rotate affected credentials and revoke compromised QR or session tokens if needed.

For provider outage, preserve read-only mode only when data is safe to show. Return explicit failure for mutations if there is no durable acceptance path. Keep integration deliveries retryable with their original idempotency keys and reconcile externally known states before resend. There is no Phase 0 failover automation or offline-order deployment.
