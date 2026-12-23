"""TEMPORARY in-memory case file, standing in for B's `packages/case_model`.

Field names follow Section 8. Other roles never write SQL; when B's
functions are ready, replace `STORE` with a thin class that calls them.
Seeded with the shared invented sample claim CL-1042 / C-1042 (Section 12).
"""

from __future__ import annotations

import copy
import threading
from datetime import UTC, datetime
from typing import Any


def _now() -> str:
    return datetime.now(UTC).isoformat()


SAMPLE_CASE_ID = "C-1042"


def _sample() -> dict[str, Any]:
    """C1's shared fixture for C-1042 (documents with page text), so every role's
    mock uses the same invented case until B's sample_data/ exists."""
    from agents.fixtures import sample_case_file

    case_file = sample_case_file().model_dump(mode="json")
    # OPEN (D question 3): no agreed table field holds these two valuation inputs yet.
    case_file["case"].update(probability_pct=60, remaining_cost_minor=800000)
    for key in ("demands", "offers", "payments"):
        case_file[key] = []
    return case_file


class CaseStore:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._cases: dict[str, dict[str, Any]] = {SAMPLE_CASE_ID: _sample()}
        self._proposals: dict[str, dict[str, Any]] = {}   # proposal_id -> row (+ case_id)
        self.events: list[dict[str, Any]] = []            # insert only (Rule 7)
        self._counter = 100

    def _next(self, prefix: str) -> str:
        self._counter += 1
        return f"{prefix}-{self._counter}"

    # --- reads -------------------------------------------------------------

    def case_file(self, case_id: str) -> dict[str, Any]:
        with self._lock:
            return copy.deepcopy(self._cases[case_id])

    def proposal(self, proposal_id: str) -> dict[str, Any]:
        with self._lock:
            return copy.deepcopy(self._proposals[proposal_id])

    # --- writes ------------------------------------------------------------

    def add_event(self, case_id: str, actor: str, action: str, details: dict[str, Any]) -> None:
        with self._lock:
            self.events.append({"id": self._next("E"), "case_id": case_id, "actor": actor,
                                "action": action, "details": copy.deepcopy(details), "created_at": _now()})

    def update_case(self, case_id: str, **fields: Any) -> None:
        with self._lock:
            self._cases[case_id]["case"].update(fields)

    def save_proposal(self, case_id: str, agent: str, decision_type: str | None, output: dict[str, Any]) -> str:
        with self._lock:
            pid = self._next("P")
            row = {"id": pid, "case_id": case_id, "agent": agent, "decision_type": decision_type,
                   "output": copy.deepcopy(output["proposal"]), "versions": copy.deepcopy(output["versions"]),
                   "evidence": copy.deepcopy(output["evidence"]),
                   "status": "pending" if decision_type else "not_required", "created_at": _now()}
            self._proposals[pid] = row
            self._cases[case_id]["proposals"].append(copy.deepcopy(row))
            return pid

    def record_decision(self, proposal_id: str, decision: str, changed_output: dict | None = None) -> None:
        """What B's api does when a person decides. Used here by tests and demos."""
        status = {"approve": "approved", "change": "changed", "reject": "rejected"}[decision]
        with self._lock:
            row = self._proposals[proposal_id]
            row["status"] = status
            if decision == "change":
                row["output"] = copy.deepcopy(changed_output)
            if decision in ("approve", "change"):
                # Approved evidence becomes facts with their source (Section 8 `facts`).
                facts = self._cases[row["case_id"]]["facts"]
                known = {(f["document_id"], f["page"], f["value"]) for f in facts}
                for item in row["evidence"]:
                    if (item["document_id"], item["page"], item["fact"]) not in known:
                        facts.append({"id": self._next("F"), "case_id": row["case_id"],
                                      "document_id": item["document_id"], "page": item["page"],
                                      "value": item["fact"], "confidence_pct": 90})
            for p in self._cases[row["case_id"]]["proposals"]:
                if p["id"] == proposal_id:
                    p.update(status=status, output=copy.deepcopy(row["output"]))

    def add_document(self, case_id: str, document: dict[str, Any]) -> None:
        with self._lock:
            self._cases[case_id]["documents"].append(copy.deepcopy(document))

    def add_payment(self, case_id: str, payment: dict[str, Any]) -> None:
        with self._lock:
            self._cases[case_id]["payments"].append(copy.deepcopy(payment))

    def add_demand(self, case_id: str, demand: dict[str, Any]) -> str:
        with self._lock:
            row = {"id": self._next("DM"), **copy.deepcopy(demand)}
            self._cases[case_id]["demands"].append(row)
            return row["id"]


STORE = CaseStore()
