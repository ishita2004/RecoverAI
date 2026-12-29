"""The approval guard (Rule 4, Section 11).

Before any outbound action, check that:
  1. the approval exists, was not rejected and has not expired,
  2. the action type fits what was approved,
  3. the approver has authority for it,
  4. the payload hash matches what was approved,
  5. for `legal_action`, both a legal and a manager approval exist.
Every check must pass; the first one that fails is the reason for refusal.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Any

from connectors.payload_hash import payload_hash  # replace with B's function at integration
from connectors.records import Approval, Records
from packages.rules import may_approve

ACTION_TYPES = frozenset({"send_demand", "send_reminder", "send_reply", "update_claim", "post_payment"})

# Which approved decisions allow which action. A reminder uses the approval of
# the original demand (Section 11).
# OPEN (see D change requests): which decision approves `update_claim`, and
# who approves `post_payment` for a clear full match. Until agreed, those are refused.
ALLOWED_DECISIONS: dict[str, frozenset[str]] = {
    "send_demand": frozenset({"demand_issue"}),
    "send_reminder": frozenset({"demand_issue"}),
    "send_reply": frozenset({"reply_issue", "settlement", "legal_action"}),  # legal_action: the court notice, with both approvals
    "post_payment": frozenset({"payment_mismatch"}),
    "update_claim": frozenset(),
}


@dataclass
class Verdict:
    allowed: bool
    reason: str | None = None


def _refuse(reason: str) -> Verdict:
    return Verdict(False, reason)


def _approval_is_valid(approval: Approval, now: datetime) -> str | None:
    if approval.decision == "reject":
        return "approval_rejected"
    if approval.decision not in ("approve", "change"):
        return "approval_unknown_decision"
    if approval.expires_at <= now:
        return "approval_expired"
    return None


def check_action(
    records: Records,
    approval_id: str,
    action_type: str,
    unique_key: str,
    payload: dict[str, Any],
    now: datetime,
) -> Verdict:
    if action_type not in ACTION_TYPES:
        return _refuse("unknown_action_type")
    if not unique_key.startswith(f"{action_type}:{approval_id}"):
        return _refuse("unique_key_does_not_match")

    approval = records.approval(approval_id)
    if approval is None:
        return _refuse("approval_not_found")
    problem = _approval_is_valid(approval, now)
    if problem:
        return _refuse(problem)

    proposal = records.proposal(approval.proposal_id)
    if proposal is None:
        return _refuse("proposal_not_found")
    if proposal.decision_type not in ALLOWED_DECISIONS[action_type]:
        return _refuse("action_not_allowed_for_decision")

    if payload_hash(payload) != approval.payload_hash:
        return _refuse("payload_hash_mismatch")

    amount = payload.get("amount_minor", 0)
    if not isinstance(amount, int) or isinstance(amount, bool):
        return _refuse("amount_not_integer")

    approver = records.user(approval.approver_id)
    if approver is None or not may_approve(
        approver.role, approver.authority_limit_minor, proposal.decision_type, amount
    ):
        return _refuse("approver_not_authorised")

    if proposal.decision_type == "legal_action":
        roles = set()
        for other in records.approvals_for_proposal(proposal.id):
            user = records.user(other.approver_id)
            if (
                user is not None
                and _approval_is_valid(other, now) is None
                and other.payload_hash == approval.payload_hash
                and may_approve(user.role, user.authority_limit_minor, "legal_action", amount)
            ):
                roles.add(user.role)
        if not {"legal", "manager"} <= roles:
            return _refuse("second_approval_missing")

    return Verdict(True)
