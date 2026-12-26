# Optional edge service

The edge service is a branch-local kitchen continuity console on existing staff hardware. It uses SQLite WAL with synchronous commits to cache the latest 50 active orders and tables and, with management access, the first menu page. It stages prepare and ready updates for orders previously accepted by the primary. An update stays pending until the primary acknowledges its operation ID. Explicit conflicts remain visible and can be discarded after staff review.

Run Node 24 from the workspace with a private environment file:

```sh
node --env-file=/private/edge.env --disable-warning=ExperimentalWarning apps/edge-service/src/server.ts
```

Set `DINEFLOW_EDGE_DATABASE` to an absolute private path, `DINEFLOW_EDGE_RESTAURANT` and `DINEFLOW_EDGE_BRANCH` to the scoped identifiers, and `DINEFLOW_EDGE_UPSTREAM` to the trusted HTTPS origin. Set `DINEFLOW_EDGE_OPERATOR_TOKEN` to a generated 32-byte base64url value. Use a scoped kitchen or management staff account via `DINEFLOW_EDGE_STAFF_EMAIL` and `DINEFLOW_EDGE_STAFF_PASSWORD`, or inject a current scoped bearer via `DINEFLOW_EDGE_STAFF_TOKEN`. Restrict the file and protect the device with encrypted storage and a locked staff session.

Open `http://127.0.0.1:4130/` on the staff computer and authenticate as `operator` with the local token. The listener is loopback-only and exposes limited liveness at `/health/live`. Snapshot reads and pending replay run every 30 seconds when the API is reachable. A stale snapshot expires for staging after 24 hours. The edge service has no new order, price, billing, session or authority controls. A venue needing internet-independent new order acceptance must place its sole full DineFlow primary on the LAN and verify device connectivity and certificate trust. [Release operations](../../docs/deployment/commercial-release.md)
