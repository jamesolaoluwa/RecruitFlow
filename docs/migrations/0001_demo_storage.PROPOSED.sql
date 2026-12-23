-- REVIEW ONLY. Never run on the existing production project/branch.
-- Use a separately verified EMPTY Neon demo database, not a data-bearing branch
-- cloned from production. No application startup path executes this file.
-- Owner supplies psql variables demo_review_id and demo_runtime_role after review.
-- The runtime role must already exist: LOGIN, NOSUPERUSER, NOCREATEDB,
-- NOCREATEROLE, NOREPLICATION, NOBYPASSRLS, NOINHERIT; it must not own these objects.
BEGIN;
CREATE SCHEMA recruitflow_demo;
CREATE TABLE recruitflow_demo.deployment_guard (
  singleton boolean PRIMARY KEY CHECK (singleton),
  schema_version integer NOT NULL CHECK (schema_version = 1),
  purpose text NOT NULL CHECK (purpose = 'fictional-only'),
  review_id uuid NOT NULL
);
INSERT INTO recruitflow_demo.deployment_guard VALUES (true, 1, 'fictional-only', :'demo_review_id'::uuid);
CREATE TABLE recruitflow_demo.capacity (singleton boolean PRIMARY KEY CHECK (singleton));
INSERT INTO recruitflow_demo.capacity VALUES (true);
CREATE TABLE recruitflow_demo.sessions (
  token_hash text PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  payload jsonb NOT NULL CHECK (
    octet_length(payload::text) <= 262144
    AND payload @> '{"workspace":{"mode":"demo","sampleData":true,"inputPolicy":"sample_only"}}'::jsonb
  ),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  last_seen timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX sessions_expiry_idx ON recruitflow_demo.sessions(last_seen);
REVOKE ALL ON SCHEMA recruitflow_demo FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA recruitflow_demo FROM PUBLIC;
GRANT USAGE ON SCHEMA recruitflow_demo TO :"demo_runtime_role";
GRANT SELECT ON recruitflow_demo.deployment_guard TO :"demo_runtime_role";
GRANT SELECT, UPDATE ON recruitflow_demo.capacity TO :"demo_runtime_role";
GRANT SELECT, INSERT, UPDATE, DELETE ON recruitflow_demo.sessions TO :"demo_runtime_role";
COMMIT;
