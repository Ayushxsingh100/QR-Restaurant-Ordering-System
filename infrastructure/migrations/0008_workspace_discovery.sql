
BEGIN;
SET LOCAL search_path = dineflow, pg_catalog;

CREATE FUNCTION workspace_actor() RETURNS text
    LANGUAGE sql STABLE
    RETURN NULLIF(current_setting('dineflow.workspace_actor', true), '');

CREATE INDEX staff_profiles_workspace_actor ON staff_profiles (identity_subject);

CREATE POLICY own_workspace_profile ON staff_profiles FOR SELECT TO dineflow_runtime
    USING (identity_subject = workspace_actor());

CREATE POLICY own_workspace_membership ON staff_memberships FOR SELECT TO dineflow_runtime
    USING (workspace_actor() IS NOT NULL AND disabled_at IS NULL AND EXISTS (
        SELECT 1 FROM staff_profiles p
        WHERE p.restaurant_id = staff_memberships.restaurant_id
          AND p.staff_id = staff_memberships.staff_id
          AND p.identity_subject = workspace_actor()
    ));

CREATE POLICY own_workspace_branch ON branches FOR SELECT TO dineflow_runtime
    USING (workspace_actor() IS NOT NULL AND EXISTS (
        SELECT 1 FROM staff_memberships m
        WHERE m.restaurant_id = branches.restaurant_id AND m.branch_id = branches.branch_id
          AND m.disabled_at IS NULL AND (branches.active OR m.role = 'owner')
    ));

CREATE POLICY own_workspace_restaurant ON restaurants FOR SELECT TO dineflow_runtime
    USING (workspace_actor() IS NOT NULL AND status = 'active' AND EXISTS (
        SELECT 1 FROM staff_memberships m
        WHERE m.restaurant_id = restaurants.restaurant_id AND m.disabled_at IS NULL
    ));

REVOKE ALL ON FUNCTION workspace_actor() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION workspace_actor() TO dineflow_runtime;
COMMIT;
