# Verification boundaries

Unit tests cover domain and theme contracts. API contract tests use Fastify injection. Integration tests exercise adapter behavior using synthetic evidence. Security tests use an embedded PostgreSQL engine and a restricted role. Browser tests exercise built surfaces on desktop, mobile and tablet viewports.

Future concurrency tests should use distinct processes/connections to verify idempotency conflicts, row-version races, stock-coupled delivery and lease recovery without duplicate provider effects. Use an isolated PostgreSQL server with the target connection pool topology. Future load tests measure headroom on qualified hardware and free-tier settings, and failover drills restore backups to a separate environment. Do not use real restaurant or payment data in any test.
