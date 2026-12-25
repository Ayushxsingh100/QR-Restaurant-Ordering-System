# PostgreSQL

The [baseline migration](../migrations/0001_foundation.sql) is intended for an isolated PostgreSQL database with a restricted runtime role and separately controlled DDL identity. See the [role and schema design](../../docs/architecture/database.md). No provider provisioner or connection secrets are stored here.
