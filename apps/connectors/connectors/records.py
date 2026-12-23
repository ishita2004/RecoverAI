"""Records the connectors service reads: approvals, the proposals they approve,
users and the actions already sent.

TEMPORARY: B owns these tables and `packages/case_model`. Until that is ready,
this in-memory store follows the Section 8 fields exactly. At integration,
replace `InMemoryRecords` with a class that calls B's case_model functions;
the guard only uses the four methods of `Records`.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Protocol


@dataclass
class Approval:
    id: str
    proposal_id: str
    approver_id: str
    decision: str          # approve | change | reject
    reason: str
    payload_hash: str
    expires_at: datetime


@dataclass
class Proposal:
    id: str
    case_id: str
    agent: str
    decision_type: str
    output: dict[str, Any]  # the approved proposal object
    status: str


@dataclass
class User:
    id: str
    email: str
    name: str
    role: str
    authority_limit_minor: int


@dataclass
class ActionRecord:
    id: str
    approval_id: str
    action_type: str
    unique_key: str
    status: str             # queued | sent | refused | failed
    reason: str | None


class Records(Protocol):
    def approval(self, approval_id: str) -> Approval | None: ...
    def approvals_for_proposal(self, proposal_id: str) -> list[Approval]: ...
    def proposal(self, proposal_id: str) -> Proposal | None: ...
    def user(self, user_id: str) -> User | None: ...


@dataclass
class InMemoryRecords:
    approvals: dict[str, Approval] = field(default_factory=dict)
    proposals: dict[str, Proposal] = field(default_factory=dict)
    users: dict[str, User] = field(default_factory=dict)

    def approval(self, approval_id: str) -> Approval | None:
        return self.approvals.get(approval_id)

    def approvals_for_proposal(self, proposal_id: str) -> list[Approval]:
        return [a for a in self.approvals.values() if a.proposal_id == proposal_id]

    def proposal(self, proposal_id: str) -> Proposal | None:
        return self.proposals.get(proposal_id)

    def user(self, user_id: str) -> User | None:
        return self.users.get(user_id)


class ActionLog:
    """Stand-in for the `actions` table, whose `unique_key` is unique."""

    def __init__(self) -> None:
        self._by_key: dict[str, ActionRecord] = {}

    def get(self, unique_key: str) -> ActionRecord | None:
        return self._by_key.get(unique_key)

    def save(self, record: ActionRecord) -> None:
        """A refused or failed attempt may be retried with the same key;
        only a sent action locks its key for good."""
        previous = self._by_key.get(record.unique_key)
        if previous is not None and previous.status == "sent":
            raise ValueError(f"unique_key already sent: {record.unique_key}")
        self._by_key[record.unique_key] = record

    def next_id(self) -> str:
        return f"AC-{len(self._by_key) + 1}"
