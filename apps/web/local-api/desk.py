"""My day (what needs this person now) and the papers a case should have. PROPOSED by role A, not in contract 1.0.

Fixed checks, no AI. Role D's rule says who may decide, and role C's checklist says which papers a case needs.
Only the words that explain a paper are written here."""

import re
from datetime import UTC, date, datetime
from typing import Any

from agents.liability.agent import CHECKLIST, THIRD_PARTY_INSURER_ITEM, build_checklist
from agents.schemas import CaseFile
from packages.rules import may_approve

SOON_DAYS, NEWS_DAYS = 90, 7
WHY = {  # item of the checklist: the type to save it as, why it matters, who usually has it
    "Police report": ("police_report", "An independent record of the accident. It is often the best proof of who caused it.", "The police, or our customer's copy"),
    "Photos of the damage": ("photo", "They show where the car was hit, so a person can check the story.", "Our customer or the repair shop"),
    "Repair bill": ("repair_bill", "It backs up the amount we ask the other side to pay.", "The repair shop"),
    "Witness statement": ("witness_statement", "Somebody on neither side says what they saw. It helps when the two drivers disagree.", "People named in the police report"),
    "Policyholder statement": ("policyholder_statement", "Our customer says what happened. Claim notes count too.", "Our customer"),
    THIRD_PARTY_INSURER_ITEM: (None, "Without it we do not know where to send the letter.", "The other driver, or the police report")}

# The usual text is written for the specialist and says "send it to legal".
FOR_LEGAL = {"injury": "Decide what happens with the injury money. It stays apart from the vehicle damage."}


THEIR_POLICY = "third_party_policy"  # The other side's insurance policy. Useful, but Role C's checklist does not ask for it.
MOST_LINES = 6  # Lines of the papers that are shown about the other side.


def papers(case_file: dict[str, Any], checked: list[dict[str, Any]] | None = None) -> list[dict[str, Any]]:
    """Every item of the checklist, looked at now. `checked` is the list from when the Prove agent worked."""
    accepted, before, rows = dict(CHECKLIST), {c["item"]: c["available"] for c in checked or []}, []
    for c in build_checklist(CaseFile.model_validate(case_file)):
        kind, why, ask = WHY.get(c.item, (None, "", ""))
        rows.append({"item": c.item, "here": c.available, "type": kind, "why": why, "ask": ask,
                     "documents": [{"id": d["id"], "type": d["type"]} for d in case_file["documents"] if d["type"] in accepted.get(c.item, (THEIR_POLICY,) if c.item == THIRD_PARTY_INSURER_ITEM else ())],
                     "added_later": c.available and before.get(c.item) is False})
    return rows


def other_side(case_file: dict[str, Any], details: dict[str, Any], typed: bool) -> dict[str, Any] | None:
    """What is known about the other side and their insurer, with the lines of the papers that name them."""
    party = next((p for p in case_file["parties"] if p["role"] == "third_party"), {})
    them = {"name": party.get("name"), **{k: party.get(k) or details.get(k) for k in ("insurer", "contact")}, "policy_no": details.get("policy_no")}
    if not any(them.values()):
        return None
    lines: list[dict[str, Any]] = []
    for name in filter(None, (them["insurer"], them["policy_no"], them["name"])):
        # The name may run over the end of a line in a PDF, so any space or line break between its words is fine.
        words = re.compile(r"[^\n.]*?\b" + r"\s+".join(map(re.escape, name.split())) + r"(?!\w)[^\n.]*\.?", re.IGNORECASE)
        for d in case_file["documents"]:
            for p in d["pages"]:
                for hit in words.finditer(p["text"]):
                    row = {"document_id": d["id"], "type": d["type"], "page": p["page"], "fact": hit.group().strip()}
                    if row not in lines:
                        lines.append(row)
    return {**them, "same_company": details.get("same_company"),
            "typed": typed, "lines": lines[:MOST_LINES]}


def _news(events: list[dict[str, Any]], now: datetime) -> dict[str, dict[str, Any]]:
    """The newest thing that came from outside for each case, not older than a week."""
    found: dict[str, dict[str, Any]] = {}
    for e in reversed(events):
        kind = {"offer_received": "offer", "payment_received": "payment"}.get(e["action"]) or ("letter" if e["action"] == "document_added" and e["actor"] == "other_side" else None)
        days = (now - datetime.fromisoformat(e["created_at"])).days
        if kind and days <= NEWS_DAYS:
            found.setdefault(e["case_id"], {"kind": kind, "amount_minor": e["details"].get("amount_minor"), "days_ago": max(days, 0)})
    return found


def my_day(user: Any, users: list[Any], cases: list[dict[str, Any]], events: list[dict[str, Any]], today: date) -> dict[str, Any]:
    """`cases` are the open ones: {file, limit (from the rules), cautions}. News can also be about a case that is finished now, so it comes from `events`."""
    now, news = datetime.now(UTC), _news(events, datetime.now(UTC))
    decide, settle, limits, missing, others, mine = [], [], [], [], {}, set()
    for c in cases:
        case = c["file"]["case"]
        left = (date.fromisoformat(c["limit"]) - today).days if c["limit"] else None
        row = {"case_id": case["id"], "name": next((p["name"] for p in c["file"]["parties"] if p["role"] == "third_party"), None),
               "days_left": left, "recoverable_minor": case["recoverable_minor"]}
        decides = False
        waits = [p for p in c["file"]["proposals"] if p["status"] == "pending"]
        if offer := c.get("offer"):  # compliance decides about it first, and our usual answer waits
            waits = [p for p in waits if p["decision_type"] != "reply_issue"] + [{"decision_type": "settlement", "roles": ["compliance"], "role_is_enough": True, "created_at": offer["created_at"], "output": {}}]
        for p in waits:
            can = lambda u, p=p: u.role in p.get("roles", (u.role,)) and (p.get("role_is_enough") or may_approve(u.role, u.authority_limit_minor, p["decision_type"], p["output"].get("amount_minor", 0)))  # noqa: E731
            if can(user):
                decides = True
                decide.append({**row, "decision_type": p["decision_type"], "waiting_days": max((now - datetime.fromisoformat(p["created_at"])).days, 0),
                               "look_closer": [x["title"] for x in c["cautions"]]})
            else:
                who = " or ".join(f"{u.name}, {u.role}" for u in users if can(u)) or "Nobody has this right yet"
                others[who] = others.get(who, 0) + 1
        if not decides:
            settle += [{**row, "title": x["title"], "action": FOR_LEGAL.get(x["key"], x["action"])} for x in c["cautions"] if x["who"] == user.role]
        if case.get("owner_id") == user.id or decides:
            mine.add(case["id"])
        if (left is None and (user.role == "legal" or case["id"] in mine)) or (left is not None and left <= SOON_DAYS and case["id"] in mine):
            limits.append(row)
        if case.get("owner_id") == user.id and (gone := [r["item"] for r in papers(c["file"]) if not r["here"]]):
            missing.append({**row, "items": gone})
    soon = lambda r: r["days_left"] if r["days_left"] is not None else -1  # noqa: E731  # an unknown limit is urgent
    decide.sort(key=lambda r: (soon(r) > SOON_DAYS, soon(r) if soon(r) <= SOON_DAYS else 0, -r["waiting_days"]))
    for rows in (limits, settle, missing):
        rows.sort(key=soon)
    return {"decide": decide, "settle": settle, "limits": limits, "missing": missing, "news": news, "mine": mine,
            "others": [{"who": w, "count": n} for w, n in sorted(others.items(), key=lambda x: -x[1])]}
