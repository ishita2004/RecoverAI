-- The user of the database page (show-database.cmd). It can only read. The database has no open port, so this password opens nothing from outside.
DO $$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'recoverai_viewer') THEN CREATE ROLE recoverai_viewer; END IF; END $$;
ALTER ROLE recoverai_viewer LOGIN PASSWORD 'view-only' CONNECTION LIMIT 10;
ALTER ROLE recoverai_viewer SET default_transaction_read_only = on;
ALTER ROLE recoverai_viewer SET search_path = recoverai;
GRANT USAGE ON SCHEMA recoverai TO recoverai_viewer;
GRANT SELECT ON ALL TABLES IN SCHEMA recoverai TO recoverai_viewer;
