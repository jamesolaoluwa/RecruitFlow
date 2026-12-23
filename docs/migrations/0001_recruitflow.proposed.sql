-- PROPOSED ONLY. NOT EXECUTED. Never run at startup, build, or publish.
-- Requires exact external Neon target verification and explicit migration review.
-- Run on an approved isolated branch first; the first build must not migrate production.
-- Existing public tables and data are intentionally not referenced.
BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'recruitflow') THEN
    RAISE EXCEPTION 'recruitflow schema already exists; review conflicting objects before any write';
  END IF;
END $$;

CREATE SCHEMA recruitflow;
REVOKE ALL ON SCHEMA recruitflow FROM PUBLIC;

CREATE TABLE recruitflow.schema_migrations (
  version integer PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE recruitflow.workspaces (
  owner_id text PRIMARY KEY,
  profile jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE recruitflow.stories (
  owner_id text NOT NULL REFERENCES recruitflow.workspaces(owner_id),
  id uuid NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  tags text[] NOT NULL DEFAULT '{}',
  permission text NOT NULL DEFAULT 'private' CHECK (permission IN ('private', 'tone_only', 'mentionable')),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  PRIMARY KEY (owner_id, id)
);

CREATE TABLE recruitflow.runs (
  owner_id text NOT NULL REFERENCES recruitflow.workspaces(owner_id),
  id uuid NOT NULL,
  idempotency_key text NOT NULL,
  state jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, id),
  UNIQUE (owner_id, idempotency_key)
);

CREATE TABLE recruitflow.people (
  owner_id text NOT NULL REFERENCES recruitflow.workspaces(owner_id),
  id uuid NOT NULL,
  canonical_identity text NOT NULL,
  identity_status text NOT NULL CHECK (identity_status IN ('held', 'verified')),
  record jsonb NOT NULL,
  PRIMARY KEY (owner_id, id),
  UNIQUE (owner_id, canonical_identity)
);

CREATE TABLE recruitflow.daily_reservations (
  owner_id text NOT NULL,
  person_id uuid NOT NULL,
  reserved_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, person_id),
  FOREIGN KEY (owner_id, person_id) REFERENCES recruitflow.people(owner_id, id)
);

CREATE TABLE recruitflow.drafts (
  owner_id text NOT NULL,
  id uuid NOT NULL,
  run_id uuid NOT NULL,
  person_id uuid NOT NULL,
  story_id uuid,
  story_version integer,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  status text NOT NULL CHECK (status IN ('ready', 'invalidated')),
  record jsonb NOT NULL,
  PRIMARY KEY (owner_id, id),
  UNIQUE (owner_id, run_id, person_id),
  FOREIGN KEY (owner_id, run_id) REFERENCES recruitflow.runs(owner_id, id),
  FOREIGN KEY (owner_id, person_id) REFERENCES recruitflow.people(owner_id, id),
  FOREIGN KEY (owner_id, story_id) REFERENCES recruitflow.stories(owner_id, id)
);

CREATE TABLE recruitflow.documents (
  owner_id text NOT NULL REFERENCES recruitflow.workspaces(owner_id),
  id uuid NOT NULL,
  object_path text NOT NULL,
  original_name text NOT NULL,
  content_type text NOT NULL,
  permission text NOT NULL DEFAULT 'private' CHECK (permission IN ('private', 'tone_only', 'mentionable')),
  PRIMARY KEY (owner_id, id)
);

-- RLS is defense in depth in addition to explicit owner predicates.
-- Runtime must SET LOCAL recruitflow.owner_id from the validated Clerk user
-- inside each pooled transaction; never accept it from request JSON.
DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['workspaces','stories','runs','people','daily_reservations','drafts','documents']
  LOOP
    EXECUTE format('ALTER TABLE recruitflow.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE recruitflow.%I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format(
      'CREATE POLICY owner_only ON recruitflow.%I USING (owner_id = current_setting(''recruitflow.owner_id'', true)) WITH CHECK (owner_id = current_setting(''recruitflow.owner_id'', true))',
      table_name
    );
  END LOOP;
END $$;

INSERT INTO recruitflow.schema_migrations(version) VALUES (1);
COMMIT;
