BEGIN;
SET LOCAL search_path = dineflow, pg_catalog;

DO $roles$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'dineflow_runtime') THEN
    CREATE ROLE dineflow_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'dineflow_lookup') THEN
    CREATE ROLE dineflow_lookup NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
END;
$roles$;

GRANT USAGE ON SCHEMA dineflow TO dineflow_runtime, dineflow_lookup;

ALTER TABLE restaurants ADD COLUMN slug text;
UPDATE restaurants SET slug = 'restaurant-' || replace(restaurant_id::text, '-', '') WHERE slug IS NULL;
ALTER TABLE restaurants ALTER COLUMN slug SET NOT NULL,
    ADD CONSTRAINT restaurant_slug_format CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug) BETWEEN 2 AND 63),
    ADD CONSTRAINT restaurant_slug_unique UNIQUE (slug),
    ADD COLUMN status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
    ADD COLUMN customization text NOT NULL DEFAULT 'founder-only' CHECK (customization IN ('founder-only', 'branding')),
    ADD COLUMN currency varchar(3) NOT NULL DEFAULT 'INR' CHECK (currency ~ '^[A-Z]{3}$');

ALTER TABLE branches
    ADD COLUMN active boolean NOT NULL DEFAULT true,
    ADD COLUMN menu_revision integer NOT NULL DEFAULT 0 CHECK (menu_revision >= 0);
CREATE UNIQUE INDEX branch_unique_name ON branches (restaurant_id, lower(btrim(name)));

ALTER TABLE standalone_tables
    ADD COLUMN seats integer NOT NULL DEFAULT 2 CHECK (seats BETWEEN 1 AND 100),
    ADD COLUMN available boolean NOT NULL DEFAULT true,
    ADD COLUMN sort_order integer NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
    ADD COLUMN floor_x numeric CHECK (floor_x BETWEEN 0 AND 100),
    ADD COLUMN floor_y numeric CHECK (floor_y BETWEEN 0 AND 100),
    ADD CONSTRAINT table_floor_pair CHECK ((floor_x IS NULL) = (floor_y IS NULL));
CREATE UNIQUE INDEX standalone_table_normalized_label ON standalone_tables (restaurant_id, branch_id, lower(btrim(label)));

ALTER TABLE qr_tokens ADD COLUMN encrypted_token text;
ALTER TABLE dining_sessions ADD COLUMN pin_mac text CHECK (pin_mac ~ '^[0-9a-f]{64}$'),
    ADD COLUMN pin_expires_at timestamptz,
    ADD CONSTRAINT dining_pin_pair CHECK ((pin_mac IS NULL) = (pin_expires_at IS NULL));

ALTER TABLE menu_categories ADD COLUMN visible boolean NOT NULL DEFAULT true,
    ADD COLUMN archived_at timestamptz;
CREATE UNIQUE INDEX menu_category_unique_label ON menu_categories (restaurant_id, branch_id, lower(btrim(label))) WHERE archived_at IS NULL;

CREATE TABLE media_assets (
    restaurant_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    media_id uuid NOT NULL,
    filename text NOT NULL CHECK (length(filename) BETWEEN 1 AND 100),
    byte_length integer NOT NULL CHECK (byte_length BETWEEN 1 AND 1048576),
    width integer NOT NULL CHECK (width BETWEEN 1 AND 1600),
    height integer NOT NULL CHECK (height BETWEEN 1 AND 1600),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (restaurant_id, branch_id, media_id),
    UNIQUE (restaurant_id, media_id),
    FOREIGN KEY (restaurant_id, branch_id) REFERENCES branches
);

ALTER TABLE standalone_items
    ADD COLUMN description text NOT NULL DEFAULT '' CHECK (length(description) <= 1600),
    ADD COLUMN diet text NOT NULL DEFAULT 'unspecified' CHECK (diet IN ('vegetarian', 'vegan', 'non-vegetarian', 'unspecified')),
    ADD COLUMN allergens text[] NOT NULL DEFAULT '{}' CHECK (cardinality(allergens) <= 20),
    ADD COLUMN image_id uuid,
    ADD COLUMN available boolean NOT NULL DEFAULT true,
    ADD COLUMN unavailable_until timestamptz,
    ADD COLUMN weekly_availability jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(weekly_availability) = 'array' AND jsonb_array_length(weekly_availability) <= 21),
    ADD CONSTRAINT item_media_scope FOREIGN KEY (restaurant_id, branch_id, image_id)
        REFERENCES media_assets (restaurant_id, branch_id, media_id);
ALTER TABLE menu_items ADD COLUMN sort_order integer NOT NULL DEFAULT 0 CHECK (sort_order BETWEEN 0 AND 10000),
    ADD COLUMN archived_at timestamptz;
CREATE UNIQUE INDEX menu_active_item_source ON menu_items (restaurant_id, branch_id, standalone_item_id) WHERE archived_at IS NULL AND standalone_item_id IS NOT NULL;

CREATE TABLE standalone_modifier_groups (
    restaurant_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    standalone_item_id uuid NOT NULL,
    group_id uuid NOT NULL DEFAULT gen_random_uuid(),
    label text NOT NULL,
    minimum integer NOT NULL CHECK (minimum BETWEEN 0 AND 12),
    maximum integer NOT NULL CHECK (maximum BETWEEN 1 AND 12 AND maximum >= minimum),
    PRIMARY KEY (restaurant_id, branch_id, standalone_item_id, group_id),
    FOREIGN KEY (restaurant_id, branch_id, standalone_item_id) REFERENCES standalone_items
);
ALTER TABLE standalone_modifiers ADD COLUMN group_id uuid,
    ADD CONSTRAINT modifier_group_scope FOREIGN KEY (restaurant_id, branch_id, standalone_item_id, group_id)
        REFERENCES standalone_modifier_groups ON DELETE CASCADE;

CREATE TABLE identities (
    identity_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email text NOT NULL UNIQUE CHECK (email = lower(email) AND length(email) <= 254),
    kind text NOT NULL CHECK (kind IN ('founder', 'staff')),
    password_hash text,
    active boolean NOT NULL DEFAULT true,
    mfa_secret text,
    mfa_setup_digest text,
    mfa_last_step bigint NOT NULL DEFAULT -1,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE staff_sessions (
    token_digest text PRIMARY KEY CHECK (token_digest ~ '^[0-9a-f]{64}$'),
    identity_id uuid NOT NULL REFERENCES identities,
    mfa_verified boolean NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL CHECK (expires_at > created_at),
    revoked_at timestamptz
);
CREATE INDEX staff_sessions_identity ON staff_sessions (identity_id) WHERE revoked_at IS NULL;
CREATE TABLE mfa_challenges (
    token_digest text PRIMARY KEY,
    identity_id uuid NOT NULL REFERENCES identities,
    purpose text NOT NULL CHECK (purpose IN ('enroll', 'verify')),
    pending_secret text,
    expires_at timestamptz NOT NULL,
    consumed_at timestamptz
);
CREATE INDEX mfa_challenges_expiry ON mfa_challenges (expires_at);
CREATE TABLE account_recovery (
    token_digest text PRIMARY KEY,
    identity_id uuid NOT NULL REFERENCES identities,
    expires_at timestamptz NOT NULL,
    consumed_at timestamptz
);
CREATE UNIQUE INDEX recovery_one_per_identity ON account_recovery (identity_id) WHERE consumed_at IS NULL;
CREATE TABLE staff_invitations (
    token_digest text PRIMARY KEY,
    identity_id uuid NOT NULL REFERENCES identities,
    restaurant_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    role text NOT NULL CHECK (role IN ('owner', 'manager', 'kitchen', 'waiter')),
    expires_at timestamptz NOT NULL,
    consumed_at timestamptz,
    FOREIGN KEY (restaurant_id, branch_id) REFERENCES branches,
    FOREIGN KEY (restaurant_id, staff_id) REFERENCES staff_profiles
);
CREATE INDEX invite_identity_scope ON staff_invitations (identity_id, restaurant_id, branch_id) WHERE consumed_at IS NULL;
CREATE TABLE security_attempts (
    bucket text PRIMARY KEY,
    window_start timestamptz NOT NULL,
    attempts integer NOT NULL CHECK (attempts >= 0)
);
CREATE INDEX security_attempts_window ON security_attempts (window_start);
CREATE TABLE identity_audit (
    audit_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_id uuid REFERENCES identities,
    action text NOT NULL,
    target text,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE onboarding_receipts (
    actor_id uuid NOT NULL REFERENCES identities,
    request_key text NOT NULL,
    request_digest text NOT NULL,
    sealed_receipt text,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (actor_id, request_key)
);

ALTER TABLE theme_versions ADD COLUMN configuration jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(configuration) = 'object');
INSERT INTO theme_definitions (theme_id, visibility) VALUES ('standard', 'shared') ON CONFLICT DO NOTHING;
INSERT INTO theme_versions (theme_id, version, sdk_version, compiled_artifact, status, manifest, configuration)
VALUES ('standard', 1, 1, 'standard@1', 'published',
  '{"id":"standard","version":"1","sdkVersion":1,"visibility":"shared"}',
  '{"tokens":{"surface":"#FFFFFF","foreground":"#161616","accent":"#214D3A"},"density":"comfortable"}')
ON CONFLICT DO NOTHING;

ALTER TABLE media_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE media_assets FORCE ROW LEVEL SECURITY;
CREATE POLICY media_tenant_read ON media_assets FOR SELECT TO dineflow_runtime
    USING (restaurant_id = current_restaurant());
CREATE POLICY media_branch_write ON media_assets FOR INSERT TO dineflow_runtime
    WITH CHECK (restaurant_id = current_restaurant() AND branch_id = current_branch());

ALTER TABLE standalone_modifier_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE standalone_modifier_groups FORCE ROW LEVEL SECURITY;
CREATE POLICY modifier_group_scope ON standalone_modifier_groups TO dineflow_runtime
    USING (restaurant_id = current_restaurant() AND branch_id = current_branch())
    WITH CHECK (restaurant_id = current_restaurant() AND branch_id = current_branch());

ALTER TABLE staff_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_invitations FORCE ROW LEVEL SECURITY;
CREATE POLICY invitation_scope ON staff_invitations TO dineflow_runtime
    USING ((restaurant_id = current_restaurant() AND branch_id = current_branch())
        OR token_digest = current_setting('dineflow.invitation_digest', true))
    WITH CHECK ((restaurant_id = current_restaurant() AND branch_id = current_branch())
        OR token_digest = current_setting('dineflow.invitation_digest', true));

CREATE POLICY branch_directory ON branches FOR SELECT TO dineflow_runtime
    USING (restaurant_id = current_restaurant() AND current_setting('dineflow.directory', true) = 'yes');
-- Keep the inherited branch policies exclusive to the operational role.
ALTER POLICY branch_scope ON qr_tokens TO dineflow_runtime;
ALTER POLICY branch_scope ON dining_guests TO dineflow_runtime;
CREATE POLICY qr_digest_lookup ON qr_tokens FOR SELECT TO dineflow_lookup
    USING (token_digest = current_setting('dineflow.lookup_digest', true) AND revoked_at IS NULL
        AND (expires_at IS NULL OR expires_at > now()));
CREATE POLICY guest_digest_lookup ON dining_guests FOR SELECT TO dineflow_lookup
    USING (credential_digest = current_setting('dineflow.lookup_digest', true) AND revoked_at IS NULL AND expires_at > now());
CREATE POLICY founder_theme_definitions ON theme_definitions TO dineflow_runtime
    USING (current_setting('dineflow.founder', true) = 'yes')
    WITH CHECK (current_setting('dineflow.founder', true) = 'yes');
CREATE POLICY founder_theme_versions ON theme_versions TO dineflow_runtime
    USING (current_setting('dineflow.founder', true) = 'yes')
    WITH CHECK (current_setting('dineflow.founder', true) = 'yes');
CREATE POLICY theme_definition_projection ON theme_definitions FOR SELECT TO dineflow_runtime
    USING (current_restaurant() IS NOT NULL AND (visibility = 'shared' OR exclusive_restaurant_id = current_restaurant()));
CREATE POLICY theme_version_projection ON theme_versions FOR SELECT TO dineflow_runtime
    USING (status = 'published' AND EXISTS (SELECT 1 FROM theme_definitions definition
        WHERE definition.theme_id = theme_versions.theme_id AND
        (definition.visibility = 'shared' OR definition.exclusive_restaurant_id = current_restaurant())));

GRANT SELECT (restaurant_id, branch_id, table_id, token_digest) ON qr_tokens TO dineflow_lookup;
GRANT SELECT (restaurant_id, branch_id, session_id, credential_digest) ON dining_guests TO dineflow_lookup;
GRANT SELECT, INSERT, UPDATE ON restaurants, branches, restaurant_settings, staff_profiles, staff_memberships,
    operational_entitlements, menu_categories, standalone_items, menu_items, standalone_tables, ordering_tables,
    dining_sessions, dining_guests, qr_tokens, identities, staff_sessions, mfa_challenges, account_recovery,
    staff_invitations, security_attempts, onboarding_receipts, theme_definitions, theme_versions,
    restaurant_theme_assignments, branch_theme_assignments TO dineflow_runtime;
GRANT SELECT, INSERT, DELETE ON standalone_variants, standalone_modifiers, standalone_modifier_groups TO dineflow_runtime;
GRANT SELECT, INSERT ON media_assets TO dineflow_runtime;
GRANT INSERT ON audit_log, identity_audit TO dineflow_runtime;

COMMIT;
