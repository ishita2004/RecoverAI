"""The notification service: tells our own people when a case needs them. PROPOSED by role A, not in contract 1.0. Fixed rules, no AI.

  decide  a decision waits for this person            until somebody decides
  stuck   an agent stopped and the owner must look    until it goes on
  limit   the time limit of the owner's case is near  90, 30 and 7 days before
  closed  the owner's case is finished                for two weeks

Nothing is stored except what a person has read. The list is made again from the cases each time, so a notice can never be out of date,
and it leaves the list by itself when the work is done. It is only for staff: letters to the other side need an approval and go through
the connectors. This file knows nothing about the website or the API, so it can run as its own service later, with email or Teams."""

from datetime import UTC, date, datetime, time, timedelta
from typing import Any

from agents.negotiation.checks import format_inr

REMIND = (7, 30, 90)  # days before the time limit
KEEP_CLOSED = timedelta(days=14)


def _when(text: str) -> datetime:
    t = datetime.fromisoformat(text)
    return t if t.tzinfo else t.replace(tzinfo=UTC)


def _notice(row: dict[str, Any], key: str, kind: str, title: str, text: str, at: datetime) -> dict[str, Any]:
    return {"id": f"{kind}-{key}", "kind": kind, "case_id": row["file"]["case"]["id"], "name": row["name"], "title": title, "text": text, "at": at.astimezone(UTC).isoformat().replace("+00:00", "Z")}


def build(user: Any, rows: list[dict[str, Any]], read: list[str], now: datetime) -> list[dict[str, Any]]:
    """`rows`: one for each case, with its file, the other side's name, the next step for this user, the time limit and when it was closed. Newest first."""
    found = []
    for row in rows:
        case, step = row["file"]["case"], row["step"]
        owner = case.get("owner_id") == user.id
        proposal = next((p for p in row["file"]["proposals"] if step and p["id"] == step.get("proposal_id")), None)
        if proposal and step["kind"] == "decide" and step["you"]:
            wrote = step.get("they_wrote")  # their own words say more than a general sentence
            text = f"“{wrote[:120].rstrip()}{'…' if len(wrote) > 120 else ''}”" if wrote else step["text"]
            found.append(_notice(row, proposal["id"], "decide", step["title"], text, _when(proposal["created_at"])))
        elif proposal and step["kind"] == "stuck" and owner and proposal["status"] != "rejected":  # after a "no" the person already knows
            found.append(_notice(row, proposal["id"], "stuck", step["title"], step["text"], _when(proposal["created_at"])))
        if not owner:
            continue
        if case["stage"] == "closed" and row["closed_at"] and now - _when(row["closed_at"]) <= KEEP_CLOSED:
            found.append(_notice(row, case["id"], "closed", "This case is finished", f"{format_inr(case['recovered_minor'])} came back.", _when(row["closed_at"])))
        elif case["stage"] not in ("closed", "stopped") and row["limit"]:
            limit = date.fromisoformat(str(row["limit"])[:10])
            left = (limit - now.astimezone().date()).days
            if step_days := next((d for d in REMIND if 0 <= left <= d), None):
                text = "Today is the last day to ask for the money." if left == 0 else f"{left} {'day' if left == 1 else 'days'} left to ask for the money."
                found.append(_notice(row, f"{case['id']}-{step_days}", "limit", "The time limit is near", text, datetime.combine(limit - timedelta(days=step_days), time(), UTC)))
    return sorted(({**n, "read": n["id"] in read} for n in found), key=lambda n: n["at"], reverse=True)
