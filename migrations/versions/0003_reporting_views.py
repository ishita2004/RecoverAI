"""Read-only views for Power BI, without names, contacts, emails, letters or written reasons."""

from alembic import op

revision = "0003"
down_revision = "0002"


def upgrade() -> None:
    op.execute("""CREATE VIEW report_cases AS SELECT c.id AS case_id, c.stage, cl.loss_type, cl.loss_date, cl.jurisdiction, cl.paid_minor, c.third_party_fault_pct,
        c.recoverable_minor, c.expected_net_minor, c.recovered_minor, c.limitation_date FROM cases c JOIN claims cl ON cl.id = c.claim_id""")
    op.execute("""CREATE VIEW report_decisions AS SELECT p.case_id, p.agent, p.decision_type, a.decision, u.role AS decided_by, a.created_at AS decided_at
        FROM approvals a JOIN proposals p ON p.id = a.proposal_id JOIN users u ON u.id = a.approver_id""")
    op.execute("CREATE VIEW report_payments AS SELECT case_id, amount_minor, match_status, created_at AS received_at FROM payments")
    op.execute("GRANT SELECT ON report_cases, report_decisions, report_payments TO recoverai_app")


def downgrade() -> None:
    op.execute("DROP VIEW report_cases, report_decisions, report_payments")
