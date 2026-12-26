# SQLite continuity

A branch-local store would carry its device/branch identity, monotonic operation sequence, durable outbox, versioned migrations and last acknowledged upstream checkpoint. Enable foreign keys and consider WAL with the SQLite backup API and durability testing. Encrypt the disk on approved hardware. Isolate the device key and authenticate sync with revocable branch-bound credentials.

The [edge service](../../apps/edge-service/README.md) persists branch-bound kitchen snapshots, pending actions and primary receipts in SQLite WAL. A stable operation ID and optimistic primary order revision prevent replay from applying a stale action or duplicating recovery after a lost response. New orders remain authoritative only on the explicit PostgreSQL primary. [Backups](../backups/README.md) include an online SQLite snapshot when the operator supplies its protected file path.
