BEGIN;
SET LOCAL search_path = dineflow, public;

CREATE TABLE branch_automation (
  restaurant_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  settings jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(settings) = 'object'),
  PRIMARY KEY (restaurant_id,branch_id),
  FOREIGN KEY (restaurant_id,branch_id) REFERENCES branches
);
CREATE TABLE provider_setup (
  restaurant_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  organization_ref text NOT NULL,
  branch_ref text NOT NULL,
  secret_alias text NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  last_checked_at timestamptz,
  PRIMARY KEY (restaurant_id,branch_id),
  FOREIGN KEY (restaurant_id,branch_id) REFERENCES branches
);
CREATE TABLE menu_displays (
  restaurant_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  display_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  enabled boolean NOT NULL DEFAULT false,
  PRIMARY KEY (restaurant_id,branch_id),
  FOREIGN KEY (restaurant_id,branch_id) REFERENCES branches
);
CREATE TABLE notification_preferences (
  restaurant_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  recipient uuid NOT NULL,
  muted text[] NOT NULL DEFAULT '{}',
  PRIMARY KEY (restaurant_id,branch_id,recipient),
  FOREIGN KEY (restaurant_id,branch_id) REFERENCES branches
);
CREATE TABLE notification_reads (
  restaurant_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  recipient uuid NOT NULL,
  notification_key text NOT NULL CHECK (length(notification_key) <= 100),
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (restaurant_id,branch_id,recipient,notification_key),
  FOREIGN KEY (restaurant_id,branch_id) REFERENCES branches
);
CREATE INDEX notification_reads_expiry ON notification_reads(restaurant_id,branch_id,expires_at);
CREATE TABLE push_subscriptions (
  restaurant_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  recipient uuid NOT NULL,
  sealed_subscription text NOT NULL,
  cursor_at timestamptz(3) NOT NULL DEFAULT now(),
  due_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now()+interval '30 days',
  PRIMARY KEY (restaurant_id,branch_id,recipient),
  FOREIGN KEY (restaurant_id,branch_id) REFERENCES branches
);
CREATE INDEX push_due ON push_subscriptions(due_at);
ALTER TABLE push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE push_subscriptions FORCE ROW LEVEL SECURITY;
CREATE POLICY push_subscription_scope ON push_subscriptions TO dineflow_runtime
  USING (restaurant_id=current_restaurant() AND branch_id=current_branch()
    AND recipient::text=current_setting('dineflow.notification_recipient',true));
CREATE POLICY push_subscription_worker ON push_subscriptions TO dineflow_runtime
  USING (current_setting('dineflow.push_worker',true)='yes');
GRANT SELECT,INSERT,UPDATE,DELETE ON push_subscriptions TO dineflow_runtime;
CREATE INDEX order_notification_history ON order_status_history(restaurant_id,branch_id,created_at DESC);
CREATE TABLE automation_demo (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  enabled boolean NOT NULL
);
ALTER TABLE automation_demo ENABLE ROW LEVEL SECURITY;
ALTER TABLE automation_demo FORCE ROW LEVEL SECURITY;
CREATE POLICY public_demo_setting ON automation_demo FOR SELECT TO dineflow_runtime USING (true);
CREATE POLICY founder_demo_setting ON automation_demo TO dineflow_runtime
  USING (current_setting('dineflow.founder',true)='yes')
  WITH CHECK (current_setting('dineflow.founder',true)='yes');
GRANT SELECT,INSERT,UPDATE ON automation_demo TO dineflow_runtime;
CREATE TABLE technical_alerts (
  kind text PRIMARY KEY CHECK (kind IN ('application_errors','database_health','database_capacity','integration_failure','sync_failure')),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  count integer NOT NULL CHECK (count>0),
  last_claim_at timestamptz,
  delivered_at timestamptz
);
ALTER TABLE technical_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE technical_alerts FORCE ROW LEVEL SECURITY;
CREATE POLICY technical_alert_worker ON technical_alerts TO dineflow_runtime
  USING (current_setting('dineflow.technical_worker',true)='yes')
  WITH CHECK (current_setting('dineflow.technical_worker',true)='yes');
CREATE POLICY technical_alert_founder ON technical_alerts FOR SELECT TO dineflow_runtime
  USING (current_setting('dineflow.founder',true)='yes');
GRANT SELECT,INSERT,UPDATE ON technical_alerts TO dineflow_runtime;
ALTER TABLE integration_outbox ADD COLUMN payload_digest text,
  ADD COLUMN provider_state text CHECK (provider_state IN ('pending','accepted','rejected','unavailable','reconciliation_required')),
  ADD COLUMN provider_ref text, ADD COLUMN provider_revision integer,
  ADD COLUMN claim_id uuid, ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
CREATE INDEX provider_reconciliation ON integration_outbox(restaurant_id,branch_id,updated_at DESC);
CREATE INDEX provider_pending_event_correlation ON integration_inbox
  (restaurant_id,branch_id,integration_id,event_type,(payload->>'idempotencyKey')) WHERE status='pending';
CREATE INDEX open_dining_for_mode ON dining_sessions(restaurant_id,status,expires_at);

DO $policies$
DECLARE target text;
BEGIN
  FOREACH target IN ARRAY ARRAY[
    'branch_automation','provider_setup','menu_displays','notification_preferences','notification_reads'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',target);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',target);
    EXECUTE format(
      'CREATE POLICY branch_scope ON %I TO dineflow_runtime USING (restaurant_id=current_restaurant() AND branch_id=current_branch()) WITH CHECK (restaurant_id=current_restaurant() AND branch_id=current_branch())',
      target
    );
  END LOOP;
END;
$policies$;
CREATE POLICY recipient_preferences ON notification_preferences AS RESTRICTIVE TO dineflow_runtime
  USING (recipient::text=current_setting('dineflow.notification_recipient',true));
CREATE POLICY recipient_reads ON notification_reads AS RESTRICTIVE TO dineflow_runtime
  USING (recipient::text=current_setting('dineflow.notification_recipient',true)
    OR (current_setting('dineflow.technical_worker',true)='yes' AND expires_at<=now()))
  WITH CHECK (recipient::text=current_setting('dineflow.notification_recipient',true));
CREATE POLICY expired_notification_scan ON notification_reads FOR SELECT TO dineflow_runtime
  USING (current_setting('dineflow.technical_worker',true)='yes' AND expires_at<=now());
CREATE POLICY expired_notification_cleanup ON notification_reads FOR DELETE TO dineflow_runtime
  USING (current_setting('dineflow.technical_worker',true)='yes' AND expires_at<=now());
CREATE INDEX notification_expiry_worker ON notification_reads(expires_at);
CREATE POLICY display_lookup ON menu_displays FOR SELECT TO dineflow_lookup
  USING (enabled AND display_id::text = current_setting('dineflow.lookup_digest',true));
GRANT SELECT ON menu_displays TO dineflow_lookup;
CREATE POLICY tenant_dining_mode_guard ON dining_sessions FOR SELECT TO dineflow_runtime
  USING (restaurant_id=current_restaurant() AND current_setting('dineflow.inventory',true)='yes');
CREATE POLICY tenant_menu_mode_guard ON menu_items FOR SELECT TO dineflow_runtime
  USING (restaurant_id=current_restaurant() AND current_setting('dineflow.inventory',true)='yes');
CREATE POLICY tenant_provider_mode_guard ON integration_outbox FOR SELECT TO dineflow_runtime
  USING (restaurant_id=current_restaurant() AND current_setting('dineflow.inventory',true)='yes');
CREATE POLICY tenant_provider_configuration_guard ON integration_configurations FOR SELECT TO dineflow_runtime
  USING (restaurant_id=current_restaurant() AND current_setting('dineflow.inventory',true)='yes');
CREATE POLICY tenant_invoice_mode_guard ON external_invoice_references FOR SELECT TO dineflow_runtime
  USING (restaurant_id=current_restaurant() AND current_setting('dineflow.inventory',true)='yes');
CREATE POLICY tenant_payment_mode_guard ON external_payment_references FOR SELECT TO dineflow_runtime
  USING (restaurant_id=current_restaurant() AND current_setting('dineflow.inventory',true)='yes');
CREATE POLICY tenant_charge_mode_guard ON external_charge_references FOR SELECT TO dineflow_runtime
  USING (restaurant_id=current_restaurant() AND current_setting('dineflow.inventory',true)='yes');

GRANT SELECT,INSERT,UPDATE ON branch_automation,provider_setup,menu_displays,notification_preferences TO dineflow_runtime;
GRANT SELECT,INSERT,DELETE ON notification_reads TO dineflow_runtime;
GRANT SELECT ON integration_configurations,external_identifiers,external_invoice_references,external_payment_references,external_charge_references TO dineflow_runtime;
GRANT SELECT,INSERT,UPDATE ON integration_inbox,integration_outbox,sync_checkpoints TO dineflow_runtime;
COMMIT;
