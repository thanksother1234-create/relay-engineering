CREATE TABLE IF NOT EXISTS relay_oauth_attempt (
  state_hash text PRIMARY KEY,
  user_id text NOT NULL,
  session_id text NOT NULL,
  verifier text NOT NULL,
  expires_at timestamptz NOT NULL,
  claimed_at timestamptz,
  pending_token text,
  pending_expires_at timestamptz,
  pending_github_id bigint
);
CREATE INDEX IF NOT EXISTS relay_oauth_expiry ON relay_oauth_attempt (expires_at);

CREATE TABLE IF NOT EXISTS relay_connection (
  user_id text PRIMARY KEY,
  grant_id uuid NOT NULL,
  github_user_id bigint NOT NULL,
  token_envelope text NOT NULL,
  expires_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS relay_repository (
  user_id text NOT NULL REFERENCES relay_connection ON DELETE CASCADE,
  repository_id bigint NOT NULL,
  installation_id bigint NOT NULL,
  full_name text NOT NULL,
  revision bigint NOT NULL DEFAULT 0,
  generation uuid NOT NULL DEFAULT gen_random_uuid(),
  snapshot jsonb,
  synchronized_at timestamptz,
  PRIMARY KEY (user_id, repository_id)
);
CREATE INDEX IF NOT EXISTS relay_repo_installation ON relay_repository (installation_id, repository_id);

CREATE TABLE IF NOT EXISTS relay_classification (
  user_id text NOT NULL,
  repository_id bigint NOT NULL,
  work_key text NOT NULL,
  note text NOT NULL CHECK (length(note) BETWEEN 1 AND 160),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  FOREIGN KEY (user_id, repository_id) REFERENCES relay_repository ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS relay_classification_scope ON relay_classification (user_id, repository_id, work_key, id);

CREATE TABLE IF NOT EXISTS relay_webhook_event (
  delivery_id text PRIMARY KEY,
  installation_id bigint NOT NULL,
  repository_id bigint,
  received_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS relay_webhook_pending ON relay_webhook_event (installation_id, received_at);
