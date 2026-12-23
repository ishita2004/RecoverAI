"""Fixed checks for the negotiation agent. No language model is used here.

These checks run before and after the model drafts a letter, so that
the model can never change an amount, use a fact without a source or
concede anything, whatever the reply from the other side says.
"""

from __future__ import annotations

import re

from ..runtime.money import format_inr
from ..schemas import AgentName, CaseFile, Fact, Party

__all__ = ["format_inr", "money_in_text", "wrong_amounts", "wrong_percentages", "concessions",
           "confirmed_fault_pct", "sourced_facts", "third_party"]

# Any written amount of money: ₹10,000 / Rs. 10000 / INR 10,000.50 / 10000 rupees
_MONEY = re.compile(
    r"(?:₹|\bRs\.?|\bINR)\s*\d+(?:,\d+)*(?:\.\d+)?"
    r"|\b\d+(?:,\d+)*(?:\.\d+)?\s*(?:rupees|paise)\b",
    re.IGNORECASE,
)
_PERCENT = re.compile(r"\b\d{1,3}\s*(?:%|per\s*cent|percent)", re.IGNORECASE)

# Wording that would accept, concede or give up something on the insurer's behalf.
_CONCESSION = re.compile(
    r"\bwe\s+(?:hereby\s+|will\s+|shall\s+|now\s+)?"
    r"(?:accept|agree\s+to\s+accept|agree\s+to\s+reduce|concede|admit|waive|withdraw|abandon|release)\b"
    r"|\b(?:offer|claim|demand)\s+(?:is|has\s+been)\s+accepted\b"
    r"|\bin\s+full\s+and\s+final\s+settlement\b",
    re.IGNORECASE,
)


def money_in_text(text: str) -> list[str]:
    return [m.group(0).strip() for m in _MONEY.finditer(text)]


def wrong_amounts(text: str, allowed_minor: int) -> list[str]:
    """Every amount written in the letter must be exactly the rule amount."""
    allowed = format_inr(allowed_minor)
    return [m for m in money_in_text(text) if m != allowed]


def wrong_percentages(text: str, allowed_pct: int) -> list[str]:
    found = [m.group(0) for m in _PERCENT.finditer(text)]
    return [p for p in found if int(re.match(r"\d+", p).group(0)) != allowed_pct]


def concessions(text: str) -> list[str]:
    return [m.group(0) for m in _CONCESSION.finditer(text)]


def confirmed_fault_pct(case_file: CaseFile) -> int | None:
    """The fault split a person approved, or None if it is not confirmed.

    Assumption (C2's CR-5, option A): confirmed means the liability `fault_split`
    proposal has status `approved` or `changed`, and its `output` holds the
    approved version.
    """
    for proposal in reversed(case_file.proposals):
        if (
            proposal.agent == AgentName.liability
            and proposal.decision_type == "fault_split"
            and proposal.status in ("approved", "changed")
        ):
            pct = proposal.output.get("third_party_fault_pct")
            if isinstance(pct, int) and not isinstance(pct, bool) and 0 <= pct <= 100:
                return pct
    return None


def sourced_facts(case_file: CaseFile) -> tuple[list[Fact], list[Fact]]:
    """Split facts into those with a real source (a document in this case file,
    and a page that exists when page text is loaded) and those without.

    Rule 5: a fact without a source cannot be used in a demand.
    """
    usable, unusable = [], []
    for fact in case_file.facts:
        document = case_file.document(fact.document_id)
        has_source = (
            document is not None
            and fact.page >= 1
            and (not document.pages or case_file.page_text(fact.document_id, fact.page) is not None)
            and bool(fact.value.strip())
        )
        (usable if has_source else unusable).append(fact)
    return usable, unusable


def third_party(case_file: CaseFile) -> Party | None:
    """The responsible party the letter goes to."""
    return next((p for p in case_file.parties if p.role == "third_party"), None)
