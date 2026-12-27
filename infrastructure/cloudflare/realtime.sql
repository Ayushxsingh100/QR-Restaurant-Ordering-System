-- Apply only to the dedicated Supabase project as an approved operator.
BEGIN;
ALTER TABLE realtime.messages ENABLE ROW LEVEL SECURITY;

-- Restrictive policies also constrain any pre-existing permissive policy for these grants.
CREATE POLICY dineflow_operations_claim_scope ON realtime.messages
  AS RESTRICTIVE FOR SELECT TO authenticated
  USING (
    (SELECT auth.jwt()) ->> 'dineflow_operations' IS NULL
    OR (
      extension = 'broadcast'
      AND (SELECT realtime.topic()) = (SELECT auth.jwt()) ->> 'dineflow_operations'
    )
  );

CREATE POLICY dineflow_operations_receive ON realtime.messages
  FOR SELECT TO authenticated
  USING (
    extension = 'broadcast'
    AND (SELECT realtime.topic()) = (SELECT auth.jwt()) ->> 'dineflow_operations'
  );

CREATE POLICY dineflow_operations_receive_only ON realtime.messages
  AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.jwt()) ->> 'dineflow_operations' IS NULL);

CREATE FUNCTION dineflow.broadcast_operations_invalidation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  target record;
  invalidation_id text := nullif(current_setting('dineflow.invalidation_id', true), '');
BEGIN
  IF to_regnamespace('realtime') IS NULL THEN
    RETURN NULL;
  END IF;
  IF invalidation_id IS NULL THEN
    invalidation_id := gen_random_uuid()::text;
    PERFORM set_config('dineflow.invalidation_id', invalidation_id, true);
  END IF;
  FOR target IN SELECT DISTINCT restaurant_id, branch_id FROM changed LOOP
    PERFORM realtime.send(
      jsonb_build_object('id', invalidation_id),
      'invalidate',
      'dineflow:operations:' || target.restaurant_id || ':' || target.branch_id,
      true
    );
  END LOOP;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION dineflow.broadcast_operations_invalidation() FROM PUBLIC;

CREATE TRIGGER realtime_operations_orders_insert
  AFTER INSERT ON dineflow.operational_orders
  REFERENCING NEW TABLE AS changed FOR EACH STATEMENT
  EXECUTE FUNCTION dineflow.broadcast_operations_invalidation();
CREATE TRIGGER realtime_operations_orders_update
  AFTER UPDATE ON dineflow.operational_orders
  REFERENCING NEW TABLE AS changed FOR EACH STATEMENT
  EXECUTE FUNCTION dineflow.broadcast_operations_invalidation();
CREATE TRIGGER realtime_operations_service_insert
  AFTER INSERT ON dineflow.service_requests
  REFERENCING NEW TABLE AS changed FOR EACH STATEMENT
  EXECUTE FUNCTION dineflow.broadcast_operations_invalidation();
CREATE TRIGGER realtime_operations_service_update
  AFTER UPDATE ON dineflow.service_requests
  REFERENCING NEW TABLE AS changed FOR EACH STATEMENT
  EXECUTE FUNCTION dineflow.broadcast_operations_invalidation();
CREATE TRIGGER realtime_operations_sessions_insert
  AFTER INSERT ON dineflow.dining_sessions
  REFERENCING NEW TABLE AS changed FOR EACH STATEMENT
  EXECUTE FUNCTION dineflow.broadcast_operations_invalidation();
CREATE TRIGGER realtime_operations_sessions_update
  AFTER UPDATE ON dineflow.dining_sessions
  REFERENCING NEW TABLE AS changed FOR EACH STATEMENT
  EXECUTE FUNCTION dineflow.broadcast_operations_invalidation();
COMMIT;
