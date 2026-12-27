BEGIN;
SET LOCAL search_path = dineflow, public;

CREATE TABLE founder_passkeys (
    credential_id text PRIMARY KEY CHECK (length(credential_id) BETWEEN 16 AND 1024 AND credential_id ~ '^[A-Za-z0-9_-]+$'),
    identity_id uuid NOT NULL REFERENCES identities(identity_id) ON DELETE CASCADE,
    public_key bytea NOT NULL CHECK (octet_length(public_key) BETWEEN 1 AND 2048),
    counter bigint NOT NULL CHECK (counter BETWEEN 0 AND 4294967295),
    registration_digest text NOT NULL UNIQUE CHECK (registration_digest ~ '^[0-9a-f]{64}$'),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX founder_passkeys_identity ON founder_passkeys (identity_id);
ALTER TABLE founder_passkeys ENABLE ROW LEVEL SECURITY;
ALTER TABLE founder_passkeys FORCE ROW LEVEL SECURITY;

CREATE POLICY founder_passkeys_read ON founder_passkeys FOR SELECT TO dineflow_runtime
    USING (identity_id::text = current_setting('dineflow.passkey_identity', true)
      OR credential_id = current_setting('dineflow.passkey_credential', true));
CREATE POLICY founder_passkeys_create ON founder_passkeys FOR INSERT TO dineflow_runtime
    WITH CHECK (identity_id::text = current_setting('dineflow.passkey_identity', true));
CREATE POLICY founder_passkeys_use ON founder_passkeys FOR UPDATE TO dineflow_runtime
    USING (credential_id = current_setting('dineflow.passkey_credential', true))
    WITH CHECK (credential_id = current_setting('dineflow.passkey_credential', true));
CREATE POLICY founder_passkeys_remove ON founder_passkeys FOR DELETE TO dineflow_runtime
    USING (identity_id::text = current_setting('dineflow.passkey_identity', true));

GRANT SELECT, INSERT, DELETE, UPDATE (counter) ON founder_passkeys TO dineflow_runtime;
COMMIT;
