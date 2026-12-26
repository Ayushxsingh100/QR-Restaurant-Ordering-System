BEGIN;
SET LOCAL search_path = dineflow, public;

ALTER TABLE operational_orders ADD COLUMN ordered_minor bigint NOT NULL DEFAULT 0 CHECK (ordered_minor >= 0),
    ADD COLUMN order_currency varchar(3),
    ADD COLUMN priority boolean NOT NULL DEFAULT false,
    ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE order_items ADD COLUMN line_number integer NOT NULL DEFAULT 0,
    ADD COLUMN instructions text NOT NULL DEFAULT '' CHECK (char_length(instructions) <= 240);
ALTER TABLE standalone_items ADD COLUMN kitchen_station text CHECK (char_length(kitchen_station) BETWEEN 1 AND 60);
ALTER TABLE service_requests ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE dining_sessions ADD COLUMN close_reason text CHECK (char_length(close_reason) <= 240);

CREATE INDEX order_session_history ON operational_orders (restaurant_id, branch_id, session_id, guest_id, created_at DESC, order_id DESC);
CREATE INDEX order_branch_history ON operational_orders (restaurant_id, branch_id, created_at DESC, order_id DESC);
CREATE UNIQUE INDEX order_reference_per_branch ON operational_orders (restaurant_id, branch_id, left(replace(order_id::text, '-', ''),12));
CREATE INDEX kitchen_item_order ON kitchen_items (restaurant_id, branch_id, order_id);
CREATE INDEX service_session_history ON service_requests (restaurant_id, branch_id, session_id, guest_id, created_at DESC);
-- Phase 1 does not create operational service requests. If pre-existing
-- active duplicates exist, let this transaction fail for explicit reconciliation.
CREATE UNIQUE INDEX service_one_open_kind ON service_requests (restaurant_id, branch_id, session_id, guest_id, kind)
    WHERE status IN ('requested','acknowledged');
CREATE UNIQUE INDEX feedback_once_per_guest ON feedback (restaurant_id, branch_id, session_id, guest_id);

ALTER POLICY branch_scope ON operational_orders TO dineflow_runtime;
ALTER POLICY branch_scope ON order_items TO dineflow_runtime;
ALTER POLICY branch_scope ON order_status_history TO dineflow_runtime;
ALTER POLICY branch_scope ON kitchen_tickets TO dineflow_runtime;
ALTER POLICY branch_scope ON kitchen_items TO dineflow_runtime;
ALTER POLICY branch_scope ON service_requests TO dineflow_runtime;
ALTER POLICY branch_scope ON feedback TO dineflow_runtime;

GRANT SELECT, INSERT ON operational_orders, order_items, order_status_history, kitchen_tickets, kitchen_items, service_requests, feedback TO dineflow_runtime;
GRANT UPDATE (status, version, priority, updated_at) ON operational_orders TO dineflow_runtime;
GRANT UPDATE (status, version, updated_at) ON kitchen_items TO dineflow_runtime;
GRANT UPDATE (status, updated_at) ON service_requests TO dineflow_runtime;
COMMIT;
