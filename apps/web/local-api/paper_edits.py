"""A wrong paper on a case: what was changed, and which agents had already read it. PROPOSED by role A, not in contract 1.0.

A paper can be changed until our letter goes out. Nothing is deleted: the old file stays readable, and the history says who
changed it and why. An answer that came from the old paper does not become right by itself, so a person is told about it."""

from typing import Any

NAMES = {"detection": "Find", "eligibility": "Check", "liability": "Prove", "valuation": "Value", "negotiation": "Ask", "payment": "Collect"}
LOCKED = "Our letter relied on these papers, so they stay as they are. Add the right paper as a new file."
BUSY = "The agents are working on this case right now. Try again in a few seconds."


def lock(case_file: dict[str, Any]) -> str | None:
    """Why the papers of this case cannot be changed any more."""
    approved = any(p["decision_type"] == "demand_issue" and p["status"] in ("approved", "changed") for p in case_file["proposals"])
    return LOCKED if case_file["demands"] or approved or case_file["case"]["stage"] in ("negotiate", "payment", "closed") else None


def read_by(document_id: str, runs: list[dict[str, Any]]) -> list[str]:
    """The agents that finished with this paper in front of them, in their order of work."""
    found = {r["agent"] for r in runs if r["status"] != "blocked" and any(d["id"] == document_id for d in r["documents"])}
    return [a for a in NAMES if a in found]


def outdated(edits: list[dict[str, Any]], runs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The changes that an agent has not seen yet: its last answer is older than the change."""
    last = {r["agent"]: r["finished_at"] for r in runs if r["status"] != "blocked"}
    rows = [{**e, "agents": [a for a in e["read_by"] if a in last and last[a] < e["at"]]} for e in edits]
    return [r for r in rows if r["agents"]]


def _and(words: list[str]) -> str:
    return words[0] if len(words) == 1 else f"{', '.join(words[:-1])} and {words[-1]}"


def _said(e: dict[str, Any]) -> str:
    kind = e["type"].replace("_", " ")
    what = {"type": f"was saved as {kind} and is now {str(e['new_type']).replace('_', ' ')}", "replace": f"({kind}) was replaced by {e['new_id']}", "remove": f"({kind}) was removed"}[e["action"]]
    return f"{e['document_id']} {what}. The {_and([NAMES[a] for a in e['agents']])} agent{'s' if len(e['agents']) > 1 else ''} had already read it."


def caution(rows: list[dict[str, Any]]) -> dict[str, Any]:
    return {"key": "paper_changed", "title": "A paper was changed after the agents read it", "text": " ".join(_said(e) for e in rows[-3:]),
            "action": "Open Papers and press Read the papers again. If the change makes no difference, write that as your reason when you decide.", "who": "specialist", "sources": []}
