"""Settings for the fixed rules. Owner: D.

These values are NOT decided by the business yet (Section 13, "Still
undecided"). They are kept here as settings, so they can change without
touching the rule code. Nothing here is a real legal limit.
"""

# Days from the loss date until the legal time limit, per jurisdiction.
# DEMO is a made-up limit for testing only (Section 12). A jurisdiction that
# is not listed gives no date, which makes the case urgent for legal.
LIMITATION_DAYS: dict[str, int] = {
    "DEMO": 1095,
}

# Who may approve each decision type (Section 7). `settlement` is handled by
# authority limit instead, and `legal_action` needs one legal AND one manager
# approval: each of the two approvers passes this check on their own, and the
# connectors service checks that both exist.
APPROVER_ROLES: dict[str, frozenset[str]] = {
    "eligibility_unclear": frozenset({"legal"}),
    "fault_split": frozenset({"specialist"}),
    "write_off": frozenset({"specialist"}),
    "demand_issue": frozenset({"specialist"}),
    "reply_issue": frozenset({"specialist"}),
    "legal_action": frozenset({"legal", "manager"}),
    "payment_mismatch": frozenset({"finance"}),
}

# Approval expiry: 7 days for testing (Section 13). Not decided.
APPROVAL_EXPIRY_DAYS = 7
