"""The 13 tables and the rules of contracts/database.md."""

from alembic import op

revision = "0001"
down_revision = None

MONEY, PCT, NOW = "bigint", "smallint CHECK ({0} BETWEEN 0 AND 100)", "created_at timestamptz NOT NULL DEFAULT now()"
INR = "currency text NOT NULL CHECK (currency = 'INR')"


def one_of(column: str, *values: str) -> str:
    return f"CHECK ({column} IN ({', '.join(repr(v) for v in values)}))"


AGENT = one_of("agent", "detection", "eligibility", "liability", "valuation", "negotiation", "payment")
TABLES = {
    "users": f"""id text PRIMARY KEY, email text NOT NULL UNIQUE, name text NOT NULL,
        role text NOT NULL {one_of("role", "specialist", "manager", "legal", "finance", "compliance", "admin")},
        authority_limit_minor {MONEY} NOT NULL, {NOW}""",
    "claims": f"""id text PRIMARY KEY, loss_type text NOT NULL, loss_date date NOT NULL, jurisdiction text NOT NULL,
        paid_minor {MONEY} NOT NULL, deductible_minor {MONEY} NOT NULL, salvage_minor {MONEY} NOT NULL, {INR}, {NOW}""",
    "cases": f"""id text PRIMARY KEY, claim_id text NOT NULL REFERENCES claims, owner_id text REFERENCES users,
        stage text NOT NULL {one_of("stage", "detect", "check", "prove", "value", "demand", "negotiate", "payment", "closed", "stopped")},
        limitation_date date, third_party_fault_pct {PCT.format("third_party_fault_pct")}, recoverable_minor {MONEY}, expected_net_minor {MONEY},
        recovered_minor {MONEY} NOT NULL DEFAULT 0, {INR}, stop_reason text, {NOW}""",
    "parties": f"id text PRIMARY KEY, case_id text NOT NULL REFERENCES cases, role text NOT NULL, name text NOT NULL, insurer text, contact text, {NOW}",
    "documents": f"id text PRIMARY KEY, case_id text NOT NULL REFERENCES cases, storage_key text NOT NULL, type text NOT NULL, checksum text NOT NULL, {NOW}",
    "facts": f"""id text PRIMARY KEY, case_id text NOT NULL REFERENCES cases, document_id text NOT NULL REFERENCES documents, page integer NOT NULL CHECK (page > 0),
        value text NOT NULL, confidence_pct {PCT.format("confidence_pct")}, {NOW}""",
    "proposals": f"""id text PRIMARY KEY, case_id text NOT NULL REFERENCES cases, agent text NOT NULL {AGENT},
        decision_type text {one_of("decision_type", "eligibility_unclear", "fault_split", "write_off", "demand_issue", "reply_issue", "settlement", "legal_action", "payment_mismatch")},
        output jsonb NOT NULL, versions jsonb NOT NULL, status text NOT NULL {one_of("status", "pending", "approved", "changed", "rejected", "not_required")}, {NOW}""",
    "approvals": f"""id text PRIMARY KEY, proposal_id text NOT NULL REFERENCES proposals, approver_id text NOT NULL REFERENCES users,
        decision text NOT NULL {one_of("decision", "approve", "change", "reject")}, reason text NOT NULL, payload_hash text NOT NULL, expires_at timestamptz NOT NULL, {NOW}""",
    "demands": f"id text PRIMARY KEY, case_id text NOT NULL REFERENCES cases, amount_minor {MONEY} NOT NULL, {INR}, status text NOT NULL, sent_at timestamptz, {NOW}",
    "offers": f"id text PRIMARY KEY, demand_id text NOT NULL REFERENCES demands, amount_minor {MONEY} NOT NULL, {INR}, terms text, status text NOT NULL, {NOW}",
    "payments": f"id text PRIMARY KEY, case_id text NOT NULL REFERENCES cases, bank_reference text NOT NULL, amount_minor {MONEY} NOT NULL, {INR}, match_status text NOT NULL, {NOW}",
    "actions": f"""id text PRIMARY KEY, approval_id text NOT NULL REFERENCES approvals,
        action_type text NOT NULL {one_of("action_type", "send_demand", "send_reminder", "send_reply", "update_claim", "post_payment")},
        unique_key text NOT NULL UNIQUE, status text NOT NULL {one_of("status", "queued", "sent", "refused", "failed")}, reason text, {NOW}""",
    "events": f"id text PRIMARY KEY, case_id text NOT NULL REFERENCES cases, actor text NOT NULL, action text NOT NULL, details jsonb NOT NULL, {NOW}",
}


def upgrade() -> None:
    for name, columns in TABLES.items():
        op.execute(f"CREATE TABLE {name} ({columns})")
    for table in ("parties", "documents", "facts", "proposals", "demands", "payments", "events"):
        op.execute(f"CREATE INDEX {table}_case ON {table} (case_id)")
    # History: only new records. The trigger also stops the owner of the database, and the user of the app does not even get the right.
    op.execute("""CREATE FUNCTION history_is_insert_only() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'The history cannot be changed or deleted.'; END $$""")
    op.execute("CREATE TRIGGER events_insert_only BEFORE UPDATE OR DELETE OR TRUNCATE ON events FOR EACH STATEMENT EXECUTE FUNCTION history_is_insert_only()")
    op.execute("""DO $$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'recoverai_app') THEN CREATE ROLE recoverai_app NOLOGIN; END IF; END $$""")
    op.execute("GRANT recoverai_app TO CURRENT_USER")
    op.execute("GRANT USAGE ON SCHEMA recoverai TO recoverai_app")
    op.execute(f"GRANT SELECT, INSERT, UPDATE ON {', '.join(t for t in TABLES if t != 'events')} TO recoverai_app")
    op.execute("GRANT DELETE ON parties, documents, facts, demands, offers, payments TO recoverai_app")
    op.execute("GRANT SELECT, INSERT ON events TO recoverai_app")


def downgrade() -> None:
    for name in reversed(TABLES):
        op.execute(f"DROP TABLE {name}")
    op.execute("DROP FUNCTION history_is_insert_only()")
