# Future SQLite design

A branch-local store would carry its device/branch identity, monotonic operation sequence, durable outbox, versioned migrations and last acknowledged upstream checkpoint. Enable foreign keys and consider WAL with the SQLite backup API and durability testing. Encrypt the disk on approved hardware. Isolate the device key and authenticate sync with revocable branch-bound credentials.

Permit local operational writes only when explicitly enabled for that branch and the last verified menu and entitlement data meet freshness requirements. Use stable operation IDs, deterministic retry semantics and explicit conflict reporting, with the cloud as DineFlow's canonical operational state. SmartDukaan-connected pricing and finance stay external and cannot be reconstructed from offline state. No SQLite database or sync worker is included yet.
