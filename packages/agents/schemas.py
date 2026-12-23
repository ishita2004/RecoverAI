"""Agent format from Section 10 of the shared prompt (Role C owns this format).

`AgentInput` and `AgentOutput` are what every agent takes and returns.
The case file models mirror the tables in Section 8. They are a mock of what
`packages/case_model` (Role B) will hand us, and ignore extra fields so B can
add columns without breaking the agents.
"""

from datetime import date
from enum import StrEnum
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from documents.models import PageText

# ---------------------------------------------------------------- fixed values


class AgentName(StrEnum):
    detection = "detection"
    eligibility = "eligibility"
    liability = "liability"
    valuation = "valuation"
    negotiation = "negotiation"
    payment = "payment"


class AgentStatus(StrEnum):
    ready = "ready"
    needs_review = "needs_review"
    blocked = "blocked"


class Stage(StrEnum):
    detect = "detect"
    check = "check"
    prove = "prove"
    value = "value"
    demand = "demand"
    negotiate = "negotiate"
    payment = "payment"
    closed = "closed"
    stopped = "stopped"


class Task(StrEnum):
    default = "default"
    demand = "demand"
    reply = "reply"
    settlement = "settlement"


# Screen names for the agents, in the same order as AgentName.
SCREEN_NAMES = {
    AgentName.detection: "Find",
    AgentName.eligibility: "Check",
    AgentName.liability: "Prove",
    AgentName.valuation: "Value",
    AgentName.negotiation: "Ask",
    AgentName.payment: "Collect",
}

CURRENCY = "INR"

# ---------------------------------------------------------------- agent output


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Evidence(_Strict):
    document_id: str = Field(min_length=1)
    page: int = Field(ge=1)
    fact: str = Field(min_length=1)


class Versions(_Strict):
    prompt: str
    model: str


class AgentOutput(_Strict):
    case_id: str
    agent: AgentName
    status: AgentStatus
    proposal: dict[str, Any]
    evidence: list[Evidence]
    conflicts: list[str]
    versions: Versions


# Fields inside `proposal`, one model per agent.


class DetectionProposal(_Strict):
    recovery_flag: bool
    third_party_name: str | None
    reason: str = Field(min_length=1)


class EligibilityProposal(_Strict):
    result: Literal["eligible", "not_eligible", "unclear"]
    clause: str | None


class ChecklistItem(_Strict):
    item: str
    available: bool


class LiabilityProposal(_Strict):
    third_party_fault_pct: int = Field(ge=0, le=100)
    checklist: list[ChecklistItem]


class ValuationProposal(_Strict):
    explanation: str = Field(min_length=1)
    recommendation: Literal["pursue", "write_off"]


class NegotiationProposal(_Strict):
    kind: Literal["demand", "reply", "settlement"]
    recipient: str
    amount_minor: int = Field(ge=0)
    currency: Literal["INR"]
    letter_text: str
    attachment_ids: list[str]


class PaymentProposal(_Strict):
    payment_id: str
    demand_id: str | None
    match: Literal["full", "partial", "unmatched"]
    balance_minor: int = Field(ge=0)


PROPOSAL_MODELS: dict[AgentName, type[BaseModel]] = {
    AgentName.detection: DetectionProposal,
    AgentName.eligibility: EligibilityProposal,
    AgentName.liability: LiabilityProposal,
    AgentName.valuation: ValuationProposal,
    AgentName.negotiation: NegotiationProposal,
    AgentName.payment: PaymentProposal,
}

# ---------------------------------------------------------------- case file (mock of B)


class _Loose(BaseModel):
    model_config = ConfigDict(extra="ignore")


class Claim(_Loose):
    id: str
    loss_type: str
    loss_date: date
    jurisdiction: str
    paid_minor: int
    deductible_minor: int
    salvage_minor: int
    currency: str = CURRENCY


class Case(_Loose):
    id: str
    claim_id: str
    stage: Stage
    owner_id: str | None = None
    limitation_date: date | None = None
    third_party_fault_pct: int | None = None
    recoverable_minor: int | None = None
    expected_net_minor: int | None = None
    recovered_minor: int = 0
    currency: str = CURRENCY
    stop_reason: str | None = None


class Party(_Loose):
    id: str
    case_id: str
    role: str
    name: str
    insurer: str | None = None
    contact: str | None = None


class Document(_Loose):
    id: str
    case_id: str
    storage_key: str
    type: str
    checksum: str
    pages: list[PageText] = []


class Fact(_Loose):
    id: str
    case_id: str
    document_id: str
    page: int
    value: str
    confidence_pct: int


class Proposal(_Loose):
    id: str
    case_id: str
    agent: AgentName
    decision_type: str | None = None
    output: dict[str, Any]
    versions: dict[str, Any] = {}
    status: str


# Added for the negotiation and payment agents (C2). Change request to C1 and B:
# Section 8 tables `demands`, `offers` and `payments`, plus which reply or
# payment the worker is asking about (C2's CR-6 and CR-7).


class Demand(_Loose):
    id: str
    case_id: str
    amount_minor: int
    currency: str = CURRENCY
    status: str
    sent_at: str | None = None


class Offer(_Loose):
    id: str
    demand_id: str
    amount_minor: int
    currency: str = CURRENCY
    terms: str | None = None
    status: str


class Payment(_Loose):
    id: str
    case_id: str
    bank_reference: str | None = None
    amount_minor: int | None = None
    currency: str | None = None
    match_status: str | None = None
    document_id: str | None = None  # the bank receipt, if stored as a document


class CaseFile(_Loose):
    """Everything an agent may read about one case."""

    case: Case
    claim: Claim
    parties: list[Party] = []
    documents: list[Document] = []
    facts: list[Fact] = []
    proposals: list[Proposal] = []
    demands: list[Demand] = []
    offers: list[Offer] = []
    payments: list[Payment] = []
    # Set by the worker from the `reply_received` / `payment_received` signals.
    reply_document_id: str | None = None
    incoming_payment_id: str | None = None
    # Demands, across all cases, that a receipt could match (C2's CR-6).
    # None means "not searched": the payment agent then uses this case's sent demands.
    candidate_demands: list[Demand] | None = None

    def document(self, document_id: str) -> Document | None:
        return next((d for d in self.documents if d.id == document_id), None)

    def page_text(self, document_id: str, page: int) -> str | None:
        document = self.document(document_id)
        if document is None:
            return None
        return next((p.text for p in document.pages if p.page == page), None)

    def latest_proposal(self, agent: AgentName, status: str | None = None) -> Proposal | None:
        matches = [
            p for p in self.proposals
            if p.agent == agent and (status is None or p.status == status)
        ]
        return matches[-1] if matches else None


class AgentInput(_Strict):
    case_id: str
    task: Task = Task.default
    case_file: CaseFile
    # Filled by the worker from packages/rules. Shape is still open, see handoff note.
    rule_results: dict[str, Any] = {}
