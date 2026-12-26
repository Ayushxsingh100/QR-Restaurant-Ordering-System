BEGIN;
SET LOCAL search_path = dineflow, public;

ALTER TABLE restaurants ADD COLUMN archived_at timestamptz,
  ADD CONSTRAINT archived_restaurant_is_suspended CHECK (archived_at IS NULL OR status='suspended');
ALTER TABLE theme_definitions ADD COLUMN display_name text CHECK (length(display_name) BETWEEN 1 AND 100);
ALTER TABLE theme_versions ADD COLUMN visual_config jsonb CHECK (visual_config IS NULL OR jsonb_typeof(visual_config)='object');
ALTER TABLE kitchen_items ADD COLUMN preparation_started_at timestamptz, ADD COLUMN first_ready_at timestamptz;
ALTER TABLE service_requests ADD COLUMN acknowledged_at timestamptz;
ALTER TABLE feedback ADD COLUMN reviewed_at timestamptz, ADD COLUMN review_note text NOT NULL DEFAULT '' CHECK (length(review_note)<=240);
ALTER TABLE menu_categories ADD COLUMN weekly_hours jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(weekly_hours)='array');
ALTER TABLE branches ADD COLUMN kitchen_stations jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(kitchen_stations)='array');

CREATE TABLE business_settings (
  restaurant_id uuid PRIMARY KEY REFERENCES restaurants,
  policy jsonb CHECK (policy IS NULL OR jsonb_typeof(policy)='object'),
  branding jsonb CHECK (branding IS NULL OR jsonb_typeof(branding)='object'),
  appearance jsonb CHECK (appearance IS NULL OR jsonb_typeof(appearance)='object')
);
CREATE TABLE platform_settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  configuration jsonb NOT NULL CHECK (jsonb_typeof(configuration)='object')
);
CREATE TABLE support_grants (
  restaurant_id uuid NOT NULL, branch_id uuid NOT NULL, grant_id uuid NOT NULL DEFAULT gen_random_uuid(),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 4 AND 240),
  granted_by uuid NOT NULL REFERENCES identities,
  created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  CHECK (expires_at>created_at AND expires_at<=created_at+interval '2 hours'),
  PRIMARY KEY (restaurant_id,branch_id,grant_id),
  FOREIGN KEY (restaurant_id,branch_id) REFERENCES branches
);
CREATE INDEX feedback_business_feed ON feedback (restaurant_id,branch_id,created_at DESC,feedback_id);
CREATE INDEX dining_business_history ON dining_sessions (restaurant_id,branch_id,table_id,created_at);
CREATE INDEX service_business_history ON service_requests (restaurant_id,branch_id,created_at);
CREATE INDEX support_grants_recent ON support_grants (restaurant_id,created_at DESC);

ALTER TABLE business_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE business_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY business_tenant ON business_settings TO dineflow_runtime
  USING (restaurant_id=current_restaurant()) WITH CHECK (restaurant_id=current_restaurant());
ALTER TABLE platform_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY platform_writes ON platform_settings TO dineflow_runtime
  USING (current_setting('dineflow.founder',true)='yes') WITH CHECK (current_setting('dineflow.founder',true)='yes');
CREATE POLICY platform_public_projection ON platform_settings FOR SELECT TO dineflow_runtime
  USING (current_restaurant() IS NOT NULL);
ALTER TABLE support_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_grants FORCE ROW LEVEL SECURITY;
CREATE POLICY support_scope ON support_grants TO dineflow_runtime
  USING (restaurant_id=current_restaurant() AND branch_id=current_branch())
  WITH CHECK (restaurant_id=current_restaurant() AND branch_id=current_branch());
CREATE POLICY support_directory ON support_grants FOR SELECT TO dineflow_runtime
  USING (restaurant_id=current_restaurant() AND current_setting('dineflow.founder',true)='yes');

CREATE POLICY founder_restaurant_directory ON restaurants FOR SELECT TO dineflow_runtime
  USING (current_setting('dineflow.founder',true)='yes' AND current_setting('dineflow.platform_directory',true)='yes');
CREATE POLICY founder_branch_directory ON branches FOR SELECT TO dineflow_runtime
  USING (current_setting('dineflow.founder',true)='yes' AND current_setting('dineflow.platform_directory',true)='yes');
CREATE POLICY tenant_inventory_orders ON operational_orders FOR SELECT TO dineflow_runtime
  USING (restaurant_id=current_restaurant() AND current_setting('dineflow.inventory',true)='yes');
CREATE POLICY tenant_inventory_tables ON ordering_tables FOR SELECT TO dineflow_runtime
  USING (restaurant_id=current_restaurant() AND current_setting('dineflow.inventory',true)='yes');
CREATE POLICY tenant_inventory_media ON media_assets FOR SELECT TO dineflow_runtime
  USING (restaurant_id=current_restaurant() AND current_setting('dineflow.inventory',true)='yes');
CREATE POLICY tenant_inventory_memberships ON staff_memberships FOR SELECT TO dineflow_runtime
  USING (restaurant_id=current_restaurant() AND current_setting('dineflow.inventory',true)='yes');

ALTER TABLE identity_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity_audit FORCE ROW LEVEL SECURITY;
CREATE POLICY identity_audit_append ON identity_audit FOR INSERT TO dineflow_runtime WITH CHECK (true);
CREATE POLICY founder_identity_audit_read ON identity_audit FOR SELECT TO dineflow_runtime
  USING (current_setting('dineflow.founder',true)='yes');
CREATE POLICY founder_operational_audit_read ON audit_log FOR SELECT TO dineflow_runtime
  USING (current_setting('dineflow.founder',true)='yes' AND current_setting('dineflow.platform_directory',true)='yes');

GRANT SELECT,INSERT,UPDATE ON business_settings,platform_settings,feature_flags TO dineflow_runtime;
GRANT SELECT,INSERT ON support_grants TO dineflow_runtime;
GRANT DELETE ON restaurant_theme_assignments,branch_theme_assignments TO dineflow_runtime;
GRANT UPDATE (revoked_at) ON support_grants TO dineflow_runtime;
GRANT SELECT ON identity_audit,audit_log TO dineflow_runtime;
GRANT UPDATE (reviewed_at,review_note) ON feedback TO dineflow_runtime;
GRANT UPDATE (preparation_started_at,first_ready_at) ON kitchen_items TO dineflow_runtime;
GRANT UPDATE (acknowledged_at) ON service_requests TO dineflow_runtime;
COMMIT;
