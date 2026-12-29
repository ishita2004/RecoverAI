"""Escalate a case to court. PROPOSED by role A. The two approvals (legal and a manager) are the rule of contracts/approvers.json.

The letter is a fixed text, without AI. The connectors check both approvals again before it goes out."""

from datetime import UTC, datetime
from typing import Any

from agents.negotiation.checks import format_inr

NEEDS = ("manager", "legal")
VERSIONS = {"prompt": "court-notice-1", "model": "fixed text, no AI"}


def letter(case_file: dict[str, Any]) -> dict[str, Any]:
    case, claim = case_file["case"], case_file["claim"]
    party = next(p for p in case_file["parties"] if p["role"] == "third_party")
    text = (f"Dear Sir or Madam,\n\nThis letter is about our case {case['id']}, for the loss on {claim['loss_date']}. After our earlier letters, "
            f"{format_inr(case['recoverable_minor'])} is still open.\n\nThis matter has been escalated to court. We will send you further notice about the next steps.\n\n"
            "You can still end this matter by paying the open amount.\n\nYours faithfully,\nRecovery team")
    return {"case_id": case["id"], "agent": "negotiation", "status": "ready", "evidence": [], "conflicts": [], "versions": dict(VERSIONS),
            "proposal": {"kind": "reply", "recipient": party["id"], "amount_minor": case["recoverable_minor"], "currency": "INR", "letter_text": text, "attachment_ids": []}}


def why_not(case_file: dict[str, Any], court: dict[str, Any] | None, busy: bool) -> str | None:
    """Why this case cannot be escalated now, or None."""
    case = case_file["case"]
    if court and court["state"] in ("asked", "sending", "sent"):
        return "This was already done."
    if case["stage"] in ("closed", "stopped"):
        return "This case is over."
    if case["stage"] == "payment":
        return "A payment is being checked first."
    if case["stage"] != "negotiate" or not any(d["sent_at"] for d in case_file["demands"]):
        return "The other side must get our first letter before this. Approve that letter, then you can escalate."
    if not case["recoverable_minor"]:
        return "Nothing is open any more."
    if not any(p["role"] == "third_party" for p in case_file["parties"]):
        return "The case does not say who the other side is."
    return "An agent is working on this case. Wait a moment." if busy else None


def approved_by(approvals: list[Any], users: dict[str, Any], now: datetime | None = None) -> dict[str, Any]:
    """role -> its approval that still counts."""
    now = now or datetime.now(UTC)
    return {users[a.approver_id].role: a for a in approvals if a.decision == "approve" and a.expires_at > now and a.approver_id in users}
