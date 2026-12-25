"""Tables for Power BI: read-only, and without names, letters or other personal data. PROPOSED by role A.
Role B's reporting views replace this. Amounts are in rupees here, because Power BI shows them as they are."""

import csv
import io
from datetime import UTC, date, datetime
from typing import Any

from worker import rule_inputs

STEPS = {"detect": "Find", "check": "Check", "prove": "Prove", "value": "Value", "demand": "Ask", "negotiate": "Ask", "payment": "Collect", "closed": "Closed", "stopped": "Stopped"}
AGENTS = {"detection": "Find", "eligibility": "Check", "liability": "Prove", "valuation": "Value", "negotiation": "Ask", "payment": "Collect"}


def _rupees(minor: int | None) -> str:
    return "" if minor is None else f"{'-' if minor < 0 else ''}{abs(minor) // 100}.{abs(minor) % 100:02d}"


def _hours(start: str, end: str) -> str:
    return f"{(datetime.fromisoformat(end) - datetime.fromisoformat(start)).total_seconds() / 3600:.1f}"


def _cases(store: Any, x: Any, open_stages: tuple[str, ...]) -> list[dict[str, Any]]:
    rows = []
    for case_id, f in store._cases.items():
        case, limit = f["case"], rule_inputs.compute(f)["limitation_date"]
        rows.append({"case_id": case_id, "step": STEPS[case["stage"]], "is_open": int(case["stage"] in open_stages), "opened_on": x.created.get(case_id, datetime.now(UTC).isoformat())[:10],
                     "finished_on": x.closed.get(case_id, "")[:10], "loss_date": f["claim"]["loss_date"], "time_limit": limit or "", "days_left": (date.fromisoformat(limit) - date.today()).days if limit else "",
                     "fault_pct": "" if case["third_party_fault_pct"] is None else case["third_party_fault_pct"], "paid": _rupees(f["claim"]["paid_minor"]), "recoverable": _rupees(case["recoverable_minor"]),
                     "expected_net": _rupees(case["expected_net_minor"]), "recovered": _rupees(case["recovered_minor"]), "settled": int(case_id in x.deals)})
    return rows


def _decisions(store: Any, users: dict[str, Any]) -> list[dict[str, Any]]:
    rows = []
    for p in store._proposals.values():
        if not p["decision_type"]:
            continue
        made = next((e for e in store.events if e["action"] == "decision_recorded" and e["details"]["proposal_id"] == p["id"]), None)
        rows.append({"proposal_id": p["id"], "case_id": p["case_id"], "decision_type": p["decision_type"], "asked_on": p["created_at"][:10], "status": p["status"],
                     "decided_on": made["created_at"][:10] if made else "", "decided_by_role": users[made["actor"]].role if made else "", "hours_waited": _hours(p["created_at"], made["created_at"]) if made else ""})
    return rows


def table(name: str, store: Any, x: Any, users: dict[str, Any], open_stages: tuple[str, ...]) -> str:
    files = store._cases.items()
    if name == "cases":
        rows = _cases(store, x, open_stages)
    elif name == "decisions":
        rows = _decisions(store, users)
    elif name == "payments":
        rows = [{"payment_id": p["id"], "case_id": c, "received_on": p["created_at"][:10], "amount": _rupees(p["amount_minor"]), "match_status": p["match_status"], "is_counted": int(p["id"] in x.counted)}
                for c, f in files for p in f["payments"]]
    elif name == "agent_runs":
        rows = [{"case_id": c, "agent": AGENTS[r["agent"]], "status": r["status"], "finished_on": r["finished_at"][:10], "documents_read": len(r["documents"])} for c, runs in x.runs.items() for r in runs]
    else:  # every month from the first case until today, so an empty month is still in the chart
        first, today = min([*x.created.values(), datetime.now(UTC).isoformat()])[:7], date.today()
        start, end = int(first[:4]) * 12 + int(first[5:]) - 1, today.year * 12 + today.month - 1
        rows = [{"month_start": f"{m // 12}-{m % 12 + 1:02d}-01"} for m in range(start, end + 1)]
    out = io.StringIO()
    if rows:
        writer = csv.DictWriter(out, list(rows[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)
    return out.getvalue()
