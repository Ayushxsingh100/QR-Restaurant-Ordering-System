BEGIN;
CREATE SCHEMA dineflow;
REVOKE ALL ON SCHEMA dineflow FROM PUBLIC;
SET LOCAL search_path = dineflow, pg_catalog;

CREATE FUNCTION current_restaurant() RETURNS uuid
    LANGUAGE sql STABLE
    RETURN NULLIF(pg_catalog.current_setting('dineflow.restaurant_id', true), '')::uuid;

CREATE FUNCTION current_branch() RETURNS uuid
    LANGUAGE sql STABLE
    RETURN NULLIF(pg_catalog.current_setting('dineflow.branch_id', true), '')::uuid;

CREATE TABLE restaurants (
    restaurant_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    mode text NOT NULL CHECK (mode IN ('standalone', 'smartdukaan')),
    name text NOT NULL CHECK (btrim(name) <> ''),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (restaurant_id, mode)
);

CREATE TABLE branches (
    restaurant_id uuid NOT NULL REFERENCES restaurants,
    branch_id uuid NOT NULL DEFAULT gen_random_uuid(),
    name text NOT NULL CHECK (btrim(name) <> ''),
    timezone text NOT NULL,
    PRIMARY KEY (restaurant_id, branch_id)
);

CREATE TABLE staff_profiles (
    restaurant_id uuid NOT NULL REFERENCES restaurants,
    staff_id uuid NOT NULL DEFAULT gen_random_uuid(),
    identity_subject text NOT NULL,
    display_name text NOT NULL,
    PRIMARY KEY (restaurant_id, staff_id),
    UNIQUE (restaurant_id, identity_subject)
);

CREATE TABLE staff_memberships (
    restaurant_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    role text NOT NULL CHECK (role IN ('owner', 'manager', 'kitchen', 'waiter')),
    disabled_at timestamptz,
    PRIMARY KEY (restaurant_id, branch_id, staff_id, role),
    FOREIGN KEY (restaurant_id, staff_id) REFERENCES staff_profiles,
    FOREIGN KEY (restaurant_id, branch_id) REFERENCES branches
);

CREATE TABLE restaurant_settings (
    restaurant_id uuid NOT NULL REFERENCES restaurants,
    settings jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(settings) = 'object'),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (restaurant_id)
);

CREATE TABLE standalone_tables (
    restaurant_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    standalone_table_id uuid NOT NULL DEFAULT gen_random_uuid(),
    label text NOT NULL,
    retired_at timestamptz,
    PRIMARY KEY (restaurant_id, branch_id, standalone_table_id),
    UNIQUE (restaurant_id, branch_id, label),
    FOREIGN KEY (restaurant_id, branch_id) REFERENCES branches
);

CREATE TABLE connected_tables (
    restaurant_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    connected_table_id uuid NOT NULL DEFAULT gen_random_uuid(),
    provider_ref text NOT NULL,
    label text NOT NULL,
    refreshed_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (restaurant_id, branch_id, connected_table_id),
    UNIQUE (restaurant_id, branch_id, provider_ref),
    FOREIGN KEY (restaurant_id, branch_id) REFERENCES branches
);

CREATE TABLE ordering_tables (
    restaurant_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    table_id uuid NOT NULL DEFAULT gen_random_uuid(),
    mode text NOT NULL CHECK (mode IN ('standalone', 'smartdukaan')),
    standalone_table_id uuid,
    connected_table_id uuid,
    disabled_at timestamptz,
    PRIMARY KEY (restaurant_id, branch_id, table_id),
    FOREIGN KEY (restaurant_id, mode) REFERENCES restaurants (restaurant_id, mode),
    FOREIGN KEY (restaurant_id, branch_id, standalone_table_id) REFERENCES standalone_tables (restaurant_id, branch_id, standalone_table_id),
    FOREIGN KEY (restaurant_id, branch_id, connected_table_id) REFERENCES connected_tables (restaurant_id, branch_id, connected_table_id),
    UNIQUE (restaurant_id, branch_id, standalone_table_id),
    UNIQUE (restaurant_id, branch_id, connected_table_id),
    CHECK ((mode = 'standalone' AND standalone_table_id IS NOT NULL AND connected_table_id IS NULL)
        OR (mode = 'smartdukaan' AND standalone_table_id IS NULL AND connected_table_id IS NOT NULL)),
    FOREIGN KEY (restaurant_id, branch_id) REFERENCES branches
);

CREATE TABLE qr_tokens (
    restaurant_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    qr_id uuid NOT NULL DEFAULT gen_random_uuid(),
    table_id uuid NOT NULL,
    token_digest text NOT NULL UNIQUE CHECK (token_digest ~ '^[a-f0-9]{64}$'),
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz,
    revoked_at timestamptz,
    PRIMARY KEY (restaurant_id, branch_id, qr_id),
    FOREIGN KEY (restaurant_id, branch_id, table_id) REFERENCES ordering_tables (restaurant_id, branch_id, table_id),
    CHECK (expires_at IS NULL OR expires_at > created_at),
    FOREIGN KEY (restaurant_id, branch_id) REFERENCES branches
);

CREATE TABLE dining_sessions (
    restaurant_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    session_id uuid NOT NULL DEFAULT gen_random_uuid(),
    table_id uuid NOT NULL,
    status text NOT NULL CHECK (status IN ('opening', 'active', 'closing', 'closed', 'cancelled')),
    version integer NOT NULL CHECK (version > 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL CHECK (expires_at > created_at),
    PRIMARY KEY (restaurant_id, branch_id, session_id),
    FOREIGN KEY (restaurant_id, branch_id, table_id) REFERENCES ordering_tables (restaurant_id, branch_id, table_id),
    FOREIGN KEY (restaurant_id, branch_id) REFERENCES branches
);

CREATE TABLE dining_guests (
    restaurant_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    guest_id uuid NOT NULL DEFAULT gen_random_uuid(),
    session_id uuid NOT NULL,
    credential_digest text NOT NULL UNIQUE CHECK (credential_digest ~ '^[a-f0-9]{64}$'),
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL CHECK (expires_at > created_at),
    revoked_at timestamptz,
    PRIMARY KEY (restaurant_id, branch_id, session_id, guest_id),
    FOREIGN KEY (restaurant_id, branch_id, session_id) REFERENCES dining_sessions (restaurant_id, branch_id, session_id),
    FOREIGN KEY (restaurant_id, branch_id) REFERENCES branches
);

CREATE TABLE menu_categories (
    restaurant_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    category_id uuid NOT NULL DEFAULT gen_random_uuid(),
    label text NOT NULL,
    sort_order integer NOT NULL DEFAULT 0,
    PRIMARY KEY (restaurant_id, branch_id, category_id),
    FOREIGN KEY (restaurant_id, branch_id) REFERENCES branches
);

CREATE TABLE standalone_items (
    restaurant_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    standalone_item_id uuid NOT NULL DEFAULT gen_random_uuid(),
    name text NOT NULL,
    price_minor bigint NOT NULL CHECK (price_minor >= 0),
    currency varchar(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
    active boolean NOT NULL DEFAULT true,
    PRIMARY KEY (restaurant_id, branch_id, standalone_item_id),
    FOREIGN KEY (restaurant_id, branch_id) REFERENCES branches
);

CREATE TABLE connected_catalogue (
    restaurant_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    connected_item_id uuid NOT NULL DEFAULT gen_random_uuid(),
    provider_ref text NOT NULL,
    name text NOT NULL,
    price_minor bigint NOT NULL CHECK (price_minor >= 0),
    currency varchar(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
    refreshed_at timestamptz NOT NULL DEFAULT now(),
    active boolean NOT NULL DEFAULT true,
    PRIMARY KEY (restaurant_id, branch_id, connected_item_id),
    UNIQUE (restaurant_id, branch_id, provider_ref),
    FOREIGN KEY (restaurant_id, branch_id) REFERENCES branches
);

CREATE TABLE menu_items (
    restaurant_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    menu_item_id uuid NOT NULL DEFAULT gen_random_uuid(),
    category_id uuid NOT NULL,
    display_name text NOT NULL,
    visible boolean NOT NULL DEFAULT false,
    mode text NOT NULL CHECK (mode IN ('standalone', 'smartdukaan')),
    standalone_item_id uuid,
    connected_item_id uuid,
    PRIMARY KEY (restaurant_id, branch_id, menu_item_id),
    FOREIGN KEY (restaurant_id, mode) REFERENCES restaurants (restaurant_id, mode),
    FOREIGN KEY (restaurant_id, branch_id, category_id) REFERENCES menu_categories (restaurant_id, branch_id, category_id),
    FOREIGN KEY (restaurant_id, branch_id, standalone_item_id) REFERENCES standalone_items (restaurant_id, branch_id, standalone_item_id),
    FOREIGN KEY (restaurant_id, branch_id, connected_item_id) REFERENCES connected_catalogue (restaurant_id, branch_id, connected_item_id),
    CHECK ((mode = 'standalone' AND standalone_item_id IS NOT NULL AND connected_item_id IS NULL)
        OR (mode = 'smartdukaan' AND standalone_item_id IS NULL AND connected_item_id IS NOT NULL)),
    FOREIGN KEY (restaurant_id, branch_id) REFERENCES branches
);

CREATE TABLE standalone_variants (
    restaurant_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    variant_id uuid NOT NULL DEFAULT gen_random_uuid(),
    standalone_item_id uuid NOT NULL,
    label text NOT NULL,
    price_delta_minor bigint NOT NULL,
    PRIMARY KEY (restaurant_id, branch_id, standalone_item_id, variant_id),
    FOREIGN KEY (restaurant_id, branch_id, standalone_item_id) REFERENCES standalone_items (restaurant_id, branch_id, standalone_item_id),
    FOREIGN KEY (restaurant_id, branch_id) REFERENCES branches
);

CREATE TABLE standalone_modifiers (
    restaurant_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    modifier_id uuid NOT NULL DEFAULT gen_random_uuid(),
    standalone_item_id uuid NOT NULL,
    label text NOT NULL,
    price_delta_minor bigint NOT NULL,
    PRIMARY KEY (restaurant_id, branch_id, standalone_item_id, modifier_id),
    FOREIGN KEY (restaurant_id, branch_id, standalone_item_id) REFERENCES standalone_items (restaurant_id, branch_id, standalone_item_id),
    FOREIGN KEY (restaurant_id, branch_id) REFERENCES branches
);

CREATE TABLE connected_variants (
    restaurant_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    variant_id uuid NOT NULL DEFAULT gen_random_uuid(),
    connected_item_id uuid NOT NULL,
    label text NOT NULL,
    price_delta_minor bigint NOT NULL,
    provider_ref text NOT NULL,
    refreshed_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (restaurant_id, branch_id, connected_item_id, provider_ref),
    PRIMARY KEY (restaurant_id, branch_id, connected_item_id, variant_id),
    FOREIGN KEY (restaurant_id, branch_id, connected_item_id) REFERENCES connected_catalogue (restaurant_id, branch_id, connected_item_id),
    FOREIGN KEY (restaurant_id, branch_id) REFERENCES branches
);

CREATE TABLE connected_modifiers (
    restaurant_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    modifier_id uuid NOT NULL DEFAULT gen_random_uuid(),
    connected_item_id uuid NOT NULL,
    label text NOT NULL,
    price_delta_minor bigint NOT NULL,
    provider_ref text NOT NULL,
    refreshed_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (restaurant_id, branch_id, connected_item_id, provider_ref),
    PRIMARY KEY (restaurant_id, branch_id, connected_item_id, modifier_id),
    FOREIGN KEY (restaurant_id, branch_id, connected_item_id) REFERENCES connected_catalogue (restaurant_id, branch_id, connected_item_id),
    FOREIGN KEY (restaurant_id, branch_id) REFERENCES branches
);

CREATE TABLE operational_orders (
    restaurant_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    order_id uuid NOT NULL DEFAULT gen_random_uuid(),
    session_id uuid NOT NULL,
    guest_id uuid NOT NULL,
    status text NOT NULL CHECK (status IN ('submitted', 'accepted', 'rejected', 'in_progress', 'ready', 'completed', 'cancelled')),
    version integer NOT NULL CHECK (version > 0),
    idempotency_key text NOT NULL,
    request_digest text NOT NULL CHECK (request_digest ~ '^[a-f0-9]{64}$'),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (restaurant_id, branch_id, order_id),
    FOREIGN KEY (restaurant_id, branch_id, session_id, guest_id) REFERENCES dining_guests,
    UNIQUE (restaurant_id, branch_id, session_id, guest_id, idempotency_key),
    FOREIGN KEY (restaurant_id, branch_id) REFERENCES branches
);

CREATE TABLE order_items (
    restaurant_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    order_id uuid NOT NULL,
    order_item_id uuid NOT NULL DEFAULT gen_random_uuid(),
    menu_item_id uuid NOT NULL,
    display_name_snapshot text NOT NULL,
    quantity integer NOT NULL CHECK (quantity > 0),
    unit_price_minor_snapshot bigint NOT NULL CHECK (unit_price_minor_snapshot >= 0),
    currency varchar(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
    options_snapshot jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(options_snapshot) = 'object'),
    PRIMARY KEY (restaurant_id, branch_id, order_id, order_item_id),
    FOREIGN KEY (restaurant_id, branch_id, order_id) REFERENCES operational_orders (restaurant_id, branch_id, order_id),
    FOREIGN KEY (restaurant_id, branch_id, menu_item_id) REFERENCES menu_items (restaurant_id, branch_id, menu_item_id),
    FOREIGN KEY (restaurant_id, branch_id) REFERENCES branches
);

CREATE TABLE order_status_history (
    restaurant_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    order_id uuid NOT NULL,
    order_version integer NOT NULL CHECK (order_version > 0),
    status text NOT NULL CHECK (status IN ('submitted', 'accepted', 'rejected', 'in_progress', 'ready', 'completed', 'cancelled')),
    actor_ref text NOT NULL,
    reason text,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (restaurant_id, branch_id, order_id, order_version),
    FOREIGN KEY (restaurant_id, branch_id, order_id) REFERENCES operational_orders (restaurant_id, branch_id, order_id),
    FOREIGN KEY (restaurant_id, branch_id) REFERENCES branches
);

CREATE TABLE kitchen_tickets (
    restaurant_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    ticket_id uuid NOT NULL DEFAULT gen_random_uuid(),
    order_id uuid NOT NULL,
    station text NOT NULL,
    metadata jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(metadata) = 'object'),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (restaurant_id, branch_id, ticket_id),
    UNIQUE (restaurant_id, branch_id, ticket_id, order_id),
    FOREIGN KEY (restaurant_id, branch_id, order_id) REFERENCES operational_orders (restaurant_id, branch_id, order_id),
    FOREIGN KEY (restaurant_id, branch_id) REFERENCES branches
);

CREATE TABLE kitchen_items (
    restaurant_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    ticket_id uuid NOT NULL,
    order_id uuid NOT NULL,
    order_item_id uuid NOT NULL,
    status text NOT NULL CHECK (status IN ('queued', 'preparing', 'ready', 'served', 'voided')),
    version integer NOT NULL CHECK (version > 0),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (restaurant_id, branch_id, ticket_id, order_item_id),
    FOREIGN KEY (restaurant_id, branch_id, ticket_id, order_id)
        REFERENCES kitchen_tickets (restaurant_id, branch_id, ticket_id, order_id),
    FOREIGN KEY (restaurant_id, branch_id, order_id, order_item_id) REFERENCES order_items,
    FOREIGN KEY (restaurant_id, branch_id) REFERENCES branches
);

CREATE TABLE service_requests (
    restaurant_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    request_id uuid NOT NULL DEFAULT gen_random_uuid(),
    session_id uuid NOT NULL,
    guest_id uuid NOT NULL,
    kind text NOT NULL,
    status text NOT NULL CHECK (status IN ('requested', 'acknowledged', 'fulfilled', 'cancelled')),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (restaurant_id, branch_id, request_id),
    FOREIGN KEY (restaurant_id, branch_id, session_id, guest_id) REFERENCES dining_guests,
    FOREIGN KEY (restaurant_id, branch_id) REFERENCES branches
);

CREATE TABLE feedback (
    restaurant_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    feedback_id uuid NOT NULL DEFAULT gen_random_uuid(),
    session_id uuid NOT NULL,
    guest_id uuid NOT NULL,
    rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
    comment text CHECK (char_length(comment) <= 1000),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (restaurant_id, branch_id, feedback_id),
    FOREIGN KEY (restaurant_id, branch_id, session_id, guest_id) REFERENCES dining_guests,
    FOREIGN KEY (restaurant_id, branch_id) REFERENCES branches
);

CREATE TABLE integration_configurations (
    restaurant_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    integration_id uuid NOT NULL DEFAULT gen_random_uuid(),
    provider text NOT NULL CHECK (provider = 'smartdukaan'),
    mode text NOT NULL DEFAULT 'smartdukaan' CHECK (mode = 'smartdukaan'),
    connection_ref text NOT NULL,
    credential_ref text NOT NULL,
    api_revision text,
    active boolean NOT NULL DEFAULT false,
    PRIMARY KEY (restaurant_id, branch_id, integration_id),
    UNIQUE (restaurant_id, branch_id, provider),
    FOREIGN KEY (restaurant_id, mode) REFERENCES restaurants (restaurant_id, mode),
    FOREIGN KEY (restaurant_id, branch_id) REFERENCES branches
);

CREATE TABLE external_identifiers (
    restaurant_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    integration_id uuid NOT NULL,
    entity_kind text NOT NULL,
    local_id uuid NOT NULL,
    external_ref text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (restaurant_id, branch_id, integration_id, entity_kind, local_id),
    UNIQUE (restaurant_id, branch_id, integration_id, entity_kind, external_ref),
    FOREIGN KEY (restaurant_id, branch_id, integration_id) REFERENCES integration_configurations (restaurant_id, branch_id, integration_id),
    FOREIGN KEY (restaurant_id, branch_id) REFERENCES branches
);

CREATE TABLE integration_inbox (
    restaurant_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    integration_id uuid NOT NULL,
    event_id text NOT NULL,
    event_type text NOT NULL,
    payload_digest text NOT NULL,
    payload jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(payload) = 'object'),
    status text NOT NULL CHECK (status IN ('pending', 'processing', 'delivered', 'retry_wait', 'dead_letter')),
    attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    lease_until timestamptz,
    next_attempt_at timestamptz,
    received_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (restaurant_id, branch_id, integration_id, event_id),
    FOREIGN KEY (restaurant_id, branch_id, integration_id) REFERENCES integration_configurations (restaurant_id, branch_id, integration_id),
    FOREIGN KEY (restaurant_id, branch_id) REFERENCES branches
);

CREATE TABLE integration_outbox (
    restaurant_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    integration_id uuid NOT NULL,
    message_id uuid NOT NULL DEFAULT gen_random_uuid(),
    operation text NOT NULL,
    idempotency_key text NOT NULL,
    payload jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(payload) = 'object'),
    status text NOT NULL CHECK (status IN ('pending', 'processing', 'delivered', 'retry_wait', 'dead_letter')),
    attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    lease_until timestamptz,
    next_attempt_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (restaurant_id, branch_id, integration_id, message_id),
    UNIQUE (restaurant_id, branch_id, integration_id, operation, idempotency_key),
    FOREIGN KEY (restaurant_id, branch_id, integration_id) REFERENCES integration_configurations (restaurant_id, branch_id, integration_id),
    FOREIGN KEY (restaurant_id, branch_id) REFERENCES branches
);

CREATE TABLE sync_checkpoints (
    restaurant_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    integration_id uuid NOT NULL,
    stream text NOT NULL,
    cursor text NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (restaurant_id, branch_id, integration_id, stream),
    FOREIGN KEY (restaurant_id, branch_id, integration_id) REFERENCES integration_configurations (restaurant_id, branch_id, integration_id),
    FOREIGN KEY (restaurant_id, branch_id) REFERENCES branches
);

CREATE TABLE external_charge_references (
    restaurant_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    reference_id uuid NOT NULL DEFAULT gen_random_uuid(),
    integration_id uuid NOT NULL,
    order_id uuid NOT NULL,
    provider_ref text,
    status text NOT NULL CHECK (status IN ('pending', 'confirmed', 'unavailable', 'voided')),
    version integer NOT NULL CHECK (version > 0),
    observed_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (restaurant_id, branch_id, reference_id),
    UNIQUE (restaurant_id, branch_id, integration_id, provider_ref),
    FOREIGN KEY (restaurant_id, branch_id, integration_id) REFERENCES integration_configurations (restaurant_id, branch_id, integration_id),
    FOREIGN KEY (restaurant_id, branch_id, order_id) REFERENCES operational_orders (restaurant_id, branch_id, order_id),
    FOREIGN KEY (restaurant_id, branch_id) REFERENCES branches
);

CREATE TABLE external_invoice_references (
    restaurant_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    reference_id uuid NOT NULL DEFAULT gen_random_uuid(),
    integration_id uuid NOT NULL,
    order_id uuid NOT NULL,
    provider_ref text,
    status text NOT NULL CHECK (status IN ('pending', 'issued', 'unavailable', 'voided')),
    version integer NOT NULL CHECK (version > 0),
    observed_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (restaurant_id, branch_id, reference_id),
    UNIQUE (restaurant_id, branch_id, integration_id, provider_ref),
    FOREIGN KEY (restaurant_id, branch_id, integration_id) REFERENCES integration_configurations (restaurant_id, branch_id, integration_id),
    FOREIGN KEY (restaurant_id, branch_id, order_id) REFERENCES operational_orders (restaurant_id, branch_id, order_id),
    FOREIGN KEY (restaurant_id, branch_id) REFERENCES branches
);

CREATE TABLE external_payment_references (
    restaurant_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    reference_id uuid NOT NULL DEFAULT gen_random_uuid(),
    integration_id uuid NOT NULL,
    order_id uuid NOT NULL,
    provider_ref text,
    status text NOT NULL CHECK (status IN ('pending', 'confirmed', 'failed', 'unavailable', 'reversed')),
    version integer NOT NULL CHECK (version > 0),
    observed_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (restaurant_id, branch_id, reference_id),
    UNIQUE (restaurant_id, branch_id, integration_id, provider_ref),
    FOREIGN KEY (restaurant_id, branch_id, integration_id) REFERENCES integration_configurations (restaurant_id, branch_id, integration_id),
    FOREIGN KEY (restaurant_id, branch_id, order_id) REFERENCES operational_orders (restaurant_id, branch_id, order_id),
    FOREIGN KEY (restaurant_id, branch_id) REFERENCES branches
);

CREATE TABLE audit_log (
    restaurant_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    audit_id uuid NOT NULL DEFAULT gen_random_uuid(),
    actor_ref text NOT NULL,
    action text NOT NULL,
    target_ref text NOT NULL,
    metadata jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(metadata) = 'object'),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (restaurant_id, branch_id, audit_id),
    FOREIGN KEY (restaurant_id, branch_id) REFERENCES branches
);

CREATE TABLE operational_entitlements (
    restaurant_id uuid NOT NULL REFERENCES restaurants,
    feature text NOT NULL,
    enabled boolean NOT NULL DEFAULT false,
    valid_until timestamptz,
    source text NOT NULL,
    PRIMARY KEY (restaurant_id, feature)
);

CREATE TABLE feature_flags (
    restaurant_id uuid NOT NULL REFERENCES restaurants,
    flag text NOT NULL,
    enabled boolean NOT NULL DEFAULT false,
    PRIMARY KEY (restaurant_id, flag)
);

CREATE TABLE infrastructure_health (
    component text NOT NULL,
    status text NOT NULL CHECK (status IN ('unknown', 'healthy', 'degraded', 'unavailable')),
    observed_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (component)
);

CREATE TABLE theme_definitions (
    theme_id text PRIMARY KEY CHECK (theme_id ~ '^[a-z][a-z0-9-]{1,63}$'),
    visibility text NOT NULL CHECK (visibility IN ('shared', 'exclusive')),
    exclusive_restaurant_id uuid REFERENCES restaurants,
    CHECK ((visibility = 'exclusive') = (exclusive_restaurant_id IS NOT NULL))
);

CREATE TABLE theme_versions (
    theme_id text NOT NULL REFERENCES theme_definitions,
    version integer NOT NULL CHECK (version BETWEEN 1 AND 999999999),
    sdk_version integer NOT NULL CHECK (sdk_version > 0),
    compiled_artifact text NOT NULL,
    status text NOT NULL CHECK (status IN ('draft', 'published', 'withdrawn')),
    manifest jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(manifest) = 'object'),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (theme_id, version)
);

CREATE TABLE restaurant_theme_assignments (
    restaurant_id uuid NOT NULL REFERENCES restaurants,
    theme_id text NOT NULL,
    version integer NOT NULL CHECK (version > 0),
    configuration jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(configuration) = 'object'),
    assignment_revision integer NOT NULL CHECK (assignment_revision > 0),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (restaurant_id),
    FOREIGN KEY (theme_id, version) REFERENCES theme_versions
);

CREATE TABLE branch_theme_assignments (
    restaurant_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    theme_id text NOT NULL,
    version integer NOT NULL CHECK (version > 0),
    configuration jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(configuration) = 'object'),
    assignment_revision integer NOT NULL CHECK (assignment_revision > 0),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (restaurant_id, branch_id),
    FOREIGN KEY (theme_id, version) REFERENCES theme_versions,
    FOREIGN KEY (restaurant_id, branch_id) REFERENCES branches
);

CREATE UNIQUE INDEX qr_one_active_per_table ON qr_tokens (restaurant_id, branch_id, table_id)
    WHERE revoked_at IS NULL;
CREATE UNIQUE INDEX dining_one_open_per_table ON dining_sessions (restaurant_id, branch_id, table_id)
    WHERE status IN ('opening', 'active', 'closing');
CREATE INDEX menu_items_category ON menu_items (restaurant_id, branch_id, category_id, visible);
CREATE INDEX orders_active ON operational_orders (restaurant_id, branch_id, status, created_at);
CREATE INDEX kitchen_queue ON kitchen_items (restaurant_id, branch_id, status, updated_at);
CREATE INDEX service_queue ON service_requests (restaurant_id, branch_id, status, created_at);
CREATE INDEX outbox_due ON integration_outbox (restaurant_id, branch_id, status, next_attempt_at);
CREATE INDEX inbox_due ON integration_inbox (restaurant_id, branch_id, status, next_attempt_at);
CREATE INDEX audit_time ON audit_log (restaurant_id, branch_id, created_at DESC);
CREATE INDEX visits_by_branch ON dining_sessions (restaurant_id, branch_id, created_at);

-- Runtime grants are intentionally omitted. Deployment must grant only the tables and
-- verbs required by verified use cases, to a non-owner role without BYPASSRLS.
DO $policies$
DECLARE
    target text;
BEGIN
    FOREACH target IN ARRAY ARRAY['restaurants', 'staff_profiles', 'restaurant_settings', 'operational_entitlements', 'feature_flags', 'restaurant_theme_assignments']
    LOOP
        EXECUTE format('ALTER TABLE dineflow.%I ENABLE ROW LEVEL SECURITY', target);
        EXECUTE format('ALTER TABLE dineflow.%I FORCE ROW LEVEL SECURITY', target);
        EXECUTE format(
            'CREATE POLICY tenant_scope ON dineflow.%I USING (restaurant_id = dineflow.current_restaurant()) WITH CHECK (restaurant_id = dineflow.current_restaurant())',
            target
        );
    END LOOP;
    FOREACH target IN ARRAY ARRAY[
        'branches', 'staff_memberships', 'standalone_tables', 'connected_tables',
        'ordering_tables', 'qr_tokens', 'dining_sessions', 'dining_guests',
        'menu_categories', 'standalone_items', 'connected_catalogue', 'menu_items',
        'standalone_variants', 'standalone_modifiers', 'connected_variants', 'connected_modifiers',
        'operational_orders', 'order_items', 'order_status_history', 'kitchen_tickets',
        'kitchen_items', 'service_requests', 'feedback', 'integration_configurations',
        'external_identifiers', 'integration_inbox', 'integration_outbox', 'sync_checkpoints',
        'external_charge_references', 'external_invoice_references', 'external_payment_references', 'audit_log',
        'branch_theme_assignments'
    ]
    LOOP
        EXECUTE format('ALTER TABLE dineflow.%I ENABLE ROW LEVEL SECURITY', target);
        EXECUTE format('ALTER TABLE dineflow.%I FORCE ROW LEVEL SECURITY', target);
        EXECUTE format(
            'CREATE POLICY branch_scope ON dineflow.%I USING (restaurant_id = dineflow.current_restaurant() AND branch_id = dineflow.current_branch()) WITH CHECK (restaurant_id = dineflow.current_restaurant() AND branch_id = dineflow.current_branch())',
            target
        );
    END LOOP;
    -- Platform tables have no tenant policy. A separate platform role needs explicit policy and grants.
    FOREACH target IN ARRAY ARRAY['infrastructure_health', 'theme_definitions', 'theme_versions']
    LOOP
        EXECUTE format('ALTER TABLE dineflow.%I ENABLE ROW LEVEL SECURITY', target);
        EXECUTE format('ALTER TABLE dineflow.%I FORCE ROW LEVEL SECURITY', target);
    END LOOP;
END;
$policies$;

COMMIT;
