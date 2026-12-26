BEGIN;
SET LOCAL search_path = dineflow, public;

CREATE TABLE kitchen_operation_receipts (
  restaurant_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  order_id uuid NOT NULL,
  operation_id text NOT NULL CHECK (length(operation_id) BETWEEN 16 AND 128),
  actor_id uuid NOT NULL REFERENCES identities,
  request_digest text NOT NULL CHECK (length(request_digest)=64),
  response jsonb NOT NULL CHECK (jsonb_typeof(response)='object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (restaurant_id,branch_id,order_id,operation_id),
  FOREIGN KEY (restaurant_id,branch_id,order_id) REFERENCES operational_orders
);
ALTER TABLE kitchen_operation_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE kitchen_operation_receipts FORCE ROW LEVEL SECURITY;
CREATE POLICY kitchen_operation_scope ON kitchen_operation_receipts TO dineflow_runtime
  USING (restaurant_id=current_restaurant() AND branch_id=current_branch())
  WITH CHECK (restaurant_id=current_restaurant() AND branch_id=current_branch());
GRANT SELECT,INSERT ON kitchen_operation_receipts TO dineflow_runtime;
CREATE INDEX kitchen_operation_age ON kitchen_operation_receipts (created_at);
COMMIT;
