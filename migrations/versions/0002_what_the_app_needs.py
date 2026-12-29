"""What the app keeps and the contract does not have yet: page text, evidence, replaced suggestions, the files and the state of the app."""

from alembic import op

revision = "0002"
down_revision = "0001"

ORDERED = ("claims", "cases", "parties", "documents", "facts", "proposals", "approvals", "demands", "offers", "payments", "actions", "events")


def upgrade() -> None:
    for table in ORDERED:  # `more`: fields without a column, so nothing is lost
        op.execute(f"ALTER TABLE {table} ADD COLUMN position integer NOT NULL DEFAULT 0, ADD COLUMN more jsonb NOT NULL DEFAULT '{{}}'")
    op.execute("ALTER TABLE cases ADD COLUMN probability_pct smallint CHECK (probability_pct BETWEEN 0 AND 100), ADD COLUMN remaining_cost_minor bigint")
    op.execute("ALTER TABLE documents ADD COLUMN pages jsonb NOT NULL DEFAULT '[]'")
    op.execute("ALTER TABLE proposals ADD COLUMN evidence jsonb NOT NULL DEFAULT '[]', ADD COLUMN replaced boolean NOT NULL DEFAULT false")
    op.execute("ALTER TABLE offers ADD COLUMN document_id text")
    op.execute("""CREATE TABLE document_files (document_id text PRIMARY KEY, content_type text NOT NULL, data bytea NOT NULL, sha256 text NOT NULL,
        blob_name text, created_at timestamptz NOT NULL DEFAULT now())""")
    op.execute("COMMENT ON COLUMN document_files.blob_name IS 'Set when a copy is in Azure Blob Storage. The app does not need that copy.'")
    op.execute("CREATE TABLE app_state (key text PRIMARY KEY, value json NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())")
    op.execute("GRANT SELECT, INSERT, UPDATE ON document_files, app_state TO recoverai_app")


def downgrade() -> None:
    op.execute("DROP TABLE app_state, document_files")
    op.execute("ALTER TABLE offers DROP COLUMN document_id")
    op.execute("ALTER TABLE proposals DROP COLUMN evidence, DROP COLUMN replaced")
    op.execute("ALTER TABLE documents DROP COLUMN pages")
    op.execute("ALTER TABLE cases DROP COLUMN probability_pct, DROP COLUMN remaining_cost_minor")
    for table in ORDERED:
        op.execute(f"ALTER TABLE {table} DROP COLUMN position, DROP COLUMN more")
