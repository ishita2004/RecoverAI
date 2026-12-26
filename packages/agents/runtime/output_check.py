"""The agent output check (Section 10).

An output is rejected (errors) when it:
- does not have the Section 10 structure, or its `proposal` fields are wrong;
- is for another case or another agent;
- cites a document or page that is not in the case file;
- has a money amount (a `*_minor` field or a rupee amount in text) that is not
  copied from `rule_results`;
- says `ready` without any evidence (valuation excepted: it rests on rules).

An output gets a warning (it is kept, but goes to a person) when:
- a cited fact is not an exact quote from the cited page (case, punctuation
  and line breaks are ignored);
- the cited page was read by OCR with low confidence.

The worker (Role D) runs the same check before storing a proposal. It can
import `check_output` from here.
"""

import os
import re
from dataclasses import dataclass, field
from typing import Any

from pydantic import ValidationError

from ..schemas import CURRENCY, PROPOSAL_MODELS, AgentInput, AgentName, AgentOutput, AgentStatus
from .money import format_inr, rupee_amounts_in

# Agents whose `ready` output does not need document evidence.
_EVIDENCE_OPTIONAL = {AgentName.valuation, AgentName.payment}


def ocr_min_confidence_pct() -> int:
    """Below this OCR confidence, facts from the page go to a person (setting OCR_MIN_CONFIDENCE_PCT)."""
    return int(os.environ.get("OCR_MIN_CONFIDENCE_PCT", "60"))


@dataclass
class CheckResult:
    output: AgentOutput | None
    errors: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)

    @property
    def ok(self) -> bool:
        return not self.errors


def check_output(raw: AgentOutput | dict[str, Any], data: AgentInput,
                 expected_agent: AgentName) -> CheckResult:
    if isinstance(raw, AgentOutput):
        raw = raw.model_dump(mode="json")

    try:
        output = AgentOutput.model_validate(raw)
    except ValidationError as exc:
        return CheckResult(None, [f"Wrong structure: {_short(exc)}"])

    result = CheckResult(output)
    errors, warnings = result.errors, result.warnings

    if output.case_id != data.case_id:
        errors.append(f"Output is for case {output.case_id}, expected {data.case_id}")
    if output.agent != expected_agent:
        errors.append(f"Output is from agent {output.agent}, expected {expected_agent}")

    # Added by C2: a blocked agent may return an empty proposal (with its reason in
    # `conflicts`) instead of inventing one. Change request to all four (C2's CR-7).
    blocked_without_proposal = output.status == AgentStatus.blocked and output.proposal == {}
    if not blocked_without_proposal:
        try:
            PROPOSAL_MODELS[output.agent].model_validate(output.proposal)
        except ValidationError as exc:
            errors.append(f"Wrong proposal fields for {output.agent}: {_short(exc)}")

    _check_evidence(output, data, errors, warnings)
    _check_amounts(output, data.rule_results, errors)

    if (output.status == AgentStatus.ready and not output.evidence
            and output.agent not in _EVIDENCE_OPTIONAL):
        errors.append("Status is ready but no evidence is cited")

    return result


def _check_evidence(output: AgentOutput, data: AgentInput,
                    errors: list[str], warnings: list[str]) -> None:
    case_file = data.case_file
    for item in output.evidence:
        document = case_file.document(item.document_id)
        if document is None:
            errors.append(f"Evidence cites missing document {item.document_id}")
            continue
        if not document.pages:
            continue  # page text not loaded yet; the document itself exists
        page = next((p for p in document.pages if p.page == item.page), None)
        if page is None:
            errors.append(f"Evidence cites missing page {item.page} of {item.document_id}")
            continue
        if not is_quote_on_page(item.fact, page.text):
            warnings.append(
                f"Could not find the exact words \"{item.fact}\" on {item.document_id} page "
                f"{item.page}. Please check the source."
            )
        confidence = page.ocr_confidence_pct
        if confidence is not None and confidence < ocr_min_confidence_pct():
            warnings.append(
                f"{item.document_id} page {item.page} was read by OCR with low confidence "
                f"({confidence}%). Please check the original."
            )


def _check_amounts(output: AgentOutput, rule_results: dict[str, Any], errors: list[str]) -> None:
    rule_amounts = {
        key: value for key, value in rule_results.items()
        if key.endswith("_minor") and isinstance(value, int) and not isinstance(value, bool)
    }
    allowed = set(rule_amounts.values())

    for key, value in output.proposal.items():
        if key.endswith("_minor"):
            if key in rule_amounts and value != rule_amounts[key]:
                errors.append(f"{key} is {value} but the rules give {rule_amounts[key]}")
            elif key not in rule_amounts and value not in allowed:
                errors.append(f"{key} {value} is not an amount from the rules")
        if key == "currency" and value != CURRENCY:
            errors.append(f"currency must be {CURRENCY}")

    for text in _strings_in(output.proposal):
        for amount in rupee_amounts_in(text):
            if amount not in allowed:
                errors.append(f"Text mentions {format_inr(amount)}, which is not an amount from the rules")


def _strings_in(value: Any) -> list[str]:
    if isinstance(value, str):
        return [value]
    if isinstance(value, dict):
        return [s for v in value.values() for s in _strings_in(v)]
    if isinstance(value, list):
        return [s for v in value for s in _strings_in(v)]
    return []


def _word_sequence(text: str) -> str:
    """Lowercase words only, single-spaced: ignores case, punctuation and line breaks."""
    return " ".join(re.findall(r"[a-z0-9]+", text.lower()))


def is_quote_on_page(fact: str, page_text: str) -> bool:
    """True when the fact's words appear on the page, in the same order.

    A quote cut with "..." counts when every part is on the page, in order.
    """
    page = " " + _word_sequence(page_text) + " "
    position = 0
    parts = [p for p in re.split(r"\.{3}|…", fact) if _word_sequence(p)]
    if not parts:
        return False
    for part in parts:
        found = page.find(" " + _word_sequence(part) + " ", position)
        if found < 0:
            return False
        position = found + 1
    return True


def _short(exc: ValidationError) -> str:
    return "; ".join(
        f"{'.'.join(str(p) for p in e['loc']) or 'root'}: {e['msg']}" for e in exc.errors()[:5]
    )
