BEGIN;
SET LOCAL search_path = public;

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

DO $grants$
DECLARE
  runtime_name text := current_setting('relay.product_runtime_role', true);
  runtime_oid oid;
BEGIN
  SELECT oid INTO runtime_oid FROM pg_roles WHERE rolname::text = runtime_name AND rolcanlogin AND NOT rolsuper;
  IF runtime_oid IS NULL THEN
    RAISE EXCEPTION 'Set relay.product_runtime_role to the existing runtime login before running the product migration.';
  END IF;

  IF pg_has_role(runtime_oid, current_user::text, 'MEMBER')
    OR NOT has_schema_privilege(runtime_oid, 'public', 'USAGE')
    OR has_schema_privilege(runtime_oid, 'public', 'CREATE') THEN
    RAISE EXCEPTION 'The runtime login must have schema USAGE without CREATE or membership in the migration role.';
  END IF;

  EXECUTE format('GRANT SELECT, INSERT, UPDATE ON public.relay_product TO %I', runtime_name);
  EXECUTE format('GRANT SELECT, INSERT, DELETE ON public.relay_product_repository TO %I', runtime_name);

  IF has_table_privilege(runtime_oid, 'public.relay_product', 'DELETE, TRUNCATE, REFERENCES, TRIGGER, SELECT WITH GRANT OPTION, INSERT WITH GRANT OPTION, UPDATE WITH GRANT OPTION')
    OR has_table_privilege(runtime_oid, 'public.relay_product_repository', 'UPDATE, TRUNCATE, REFERENCES, TRIGGER, SELECT WITH GRANT OPTION, INSERT WITH GRANT OPTION, DELETE WITH GRANT OPTION') THEN
    RAISE EXCEPTION 'The runtime login already has privileges beyond the product migration grants.';
  END IF;
END;
$grants$;

COMMIT;
