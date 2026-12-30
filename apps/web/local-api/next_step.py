"""What a case waits for now, in one plain message, and who must act. PROPOSED by role A, not in contract 1.0. Fixed rules, no AI."""

from datetime import datetime
from typing import Any

from agents.negotiation.checks import format_inr
from packages.rules import may_approve

TITLES = {"eligibility_unclear": "Decide if we may ask for this money", "fault_split": "Decide who was at fault", "write_off": "Decide if we should stop here",
          "demand_issue": "Read our letter and approve it", "reply_issue": "They replied. Read our answer and approve it", "settlement": "Read the settlement letter and sign the agreement",
          "legal_action": "Decide on legal action", "payment_mismatch": "Check the payment that arrived"}
AFTER = {"eligibility_unclear": "The agents continue after that.", "fault_split": "The amount we ask for depends on it.", "write_off": "The cost is higher than what we expect to get back.",
         "demand_issue": "It goes to the other side only after you approve it.", "reply_issue": "It goes to the other side only after you approve it.",
         "settlement": "After your signature a manager must agree. Only then it goes to the other side."}
AGENTS = {"detection": "Find", "eligibility": "Check", "liability": "Prove", "valuation": "Value", "negotiation": "Ask", "payment": "Collect"}


def next_step(user: Any, users: list[Any], case_file: dict[str, Any], outputs: dict[str, dict[str, Any]], events: list[dict[str, Any]], offer: dict[str, Any] | None, they_wrote: str | None = None,
              court: dict[str, Any] | None = None, agreement: dict[str, Any] | None = None) -> dict[str, Any] | None:
    """None while an agent works or when the case is over: then the page already says so. `offer` is one that compliance must decide about now. `events` are those of this case, oldest first."""
    case, proposals = case_file["case"], case_file["proposals"]
    if case["stage"] in ("closed", "stopped"):
        return None

    def step(kind: str, title: str, text: list[str], who: list[Any] | None = None) -> dict[str, Any]:
        return {"kind": kind, "title": title, "text": " ".join(t for t in text if t), "who": [{"name": u.name, "role": u.role} for u in who or []], "you": any(u.id == user.id for u in who or [])}

    if court and court["state"] == "sent":
        return step("other_side", "This case is in court", ["The other side has the court notice. The agents write no more letters. If they pay, the payment is checked as usual."])
    if court and court["state"] == "asked":
        who = [u for u in users if u.role in court["waits_for"]]
        if any(u.id == user.id for u in who) or not any(p["status"] == "pending" for p in proposals):
            return step("decide", "Decide if this case goes to court", ["The court notice goes out by itself after the last approval."], who) | {"proposal_id": court["proposal_id"], "they_wrote": None}
    if agreement and agreement["state"] == "manager":
        return step("decide", "Approve the settlement", [f"{agreement['ours']['name']} (compliance) signed it for {format_inr(agreement['amount_minor'])}.", "It goes to the other side only after a manager approves it."],
                    [u for u in users if u.role == "manager"]) | {"proposal_id": agreement["proposal_id"], "they_wrote": None}
    if not proposals:
        return step("papers", "Add the papers of this claim", ["The agents start by themselves a few seconds after the last paper."]) if not case_file["documents"] else None
    p = next((x for x in proposals if x["status"] == "pending"), None)
    new = proposals[-1]
    if offer and (p is None or p["decision_type"] == "reply_issue"):
        return step("decide", "Decide about their offer", [f"They offer {format_inr(offer['amount_minor'])}. Compliance takes it or keeps asking for all of it."], [u for u in users if u.role == "compliance"]) | {"proposal_id": new["id"], "they_wrote": they_wrote}
    if p:
        who = [u for u in users if may_approve(u.role, u.authority_limit_minor, p["decision_type"], p["output"].get("amount_minor", 0))]
        waiting = [x for x in case_file["payments"] if x["match_status"] == "not_checked" and x["id"] != p["output"].get("payment_id")]
        money = sum(x["amount_minor"] for x in waiting)
        text = []
        if p["decision_type"] == "payment_mismatch":
            paid = next((x["amount_minor"] for x in case_file["payments"] if x["id"] == p["output"]["payment_id"]), 0)
            left = p["output"]["balance_minor"]
            text = [f"{format_inr(paid)} arrived." + (f" {format_inr(left)} is still open after it." if p["output"]["match"] == "partial" and left > 0 else " It does not fit what we asked for." if p["output"]["match"] == "unmatched" else ""),
                    f"Another {format_inr(money)} has arrived too. It is checked right after this one." if money else ""]
        else:
            asked = datetime.fromisoformat(p["created_at"])
            newer = any(e["action"] == "document_added" and e["actor"] == "other_side" and datetime.fromisoformat(e["created_at"]) > asked for e in events)
            text = [AFTER.get(p["decision_type"], "")]
            if money and p["agent"] == "negotiation":
                everything = money >= (case["recoverable_minor"] or 0)
                text = [f"{format_inr(money)} has already arrived. The app checks it after you decide on this letter.", "That is everything we asked for, so you can reject the letter." if everything else ""]
            elif newer:
                text.append("The other side has sent something newer. The Ask agent answers it after this one.")
        return step("decide", TITLES.get(p["decision_type"], "A person must decide"), text, who) | {"proposal_id": p["id"], "they_wrote": they_wrote if p["agent"] == "negotiation" else None}
    if outputs[new["id"]]["status"] == "blocked":
        return step("stuck", f"The {AGENTS[new['agent']]} agent needs help", ["Read why it stopped, then press Try again."]) | {"proposal_id": new["id"]}
    if new["status"] == "rejected" and new["decision_type"] in ("fault_split", "demand_issue", "reply_issue"):
        return step("stuck", "A person said no, so the case waits", ["Press Try again, or add a paper that helps."]) | {"proposal_id": new["id"]}
    if case["stage"] == "negotiate" and not any(x["match_status"] == "not_checked" for x in case_file["payments"]):
        if agreement and agreement["state"] == "their_signature":
            return step("other_side", "Waiting for the signature of the other side", ["They have our letter and the settlement agreement. They sign it first, and then they pay."])
        if agreement and agreement["state"] == "complete":
            return step("other_side", "Both sides have signed. Waiting for the payment", ["The payment is checked as usual, and then the case closes."])
        return step("other_side", "Waiting for the other side", ["They have our letter. Their reply will show up here, and the Ask agent writes an answer to it."])
    return None
