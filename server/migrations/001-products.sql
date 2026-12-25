BEGIN;

CREATE TABLE IF NOT EXISTS relay_product (
  user_id text NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  description text CHECK (length(description) <= 320),
  color text CHECK (color IN ('indigo', 'teal', 'amber', 'rose', 'slate')),
  archived_at timestamptz,
  PRIMARY KEY (user_id, id)
);

CREATE TABLE IF NOT EXISTS relay_product_repository (
  user_id text NOT NULL,
  product_id uuid NOT NULL,
  repository_id bigint NOT NULL,
  PRIMARY KEY (user_id, product_id, repository_id),
  FOREIGN KEY (user_id, product_id) REFERENCES relay_product ON DELETE CASCADE,
  FOREIGN KEY (user_id, repository_id) REFERENCES relay_repository ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS relay_product_repository_repo ON relay_product_repository (user_id, repository_id);

ALTER TABLE relay_connection ADD COLUMN IF NOT EXISTS next_sync_at timestamptz;
ALTER TABLE relay_connection ADD COLUMN IF NOT EXISTS sync_claim uuid;
ALTER TABLE relay_connection ADD COLUMN IF NOT EXISTS syncing_repository_id bigint;
ALTER TABLE relay_repository ADD COLUMN IF NOT EXISTS sync_retry_at timestamptz;
ALTER TABLE relay_repository ADD COLUMN IF NOT EXISTS sync_error text;

COMMIT;
