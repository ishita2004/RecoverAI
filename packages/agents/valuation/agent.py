"""Valuation agent (screen name: Value).

Explains, in plain words, what the case is worth and suggests whether to
pursue it or write it off.

Every amount comes from `rule_results` (packages/rules). The explanation's
first sentence is filled in by code from those amounts. The model only
writes the risks part, and that part may not contain any numbers.

Expected rule_results keys:
- recoverable_minor, expected_net_minor, remaining_cost_minor (int, paise)
- probability_pct (int)
- recommendation   optional, "pursue" or "write_off", if the rules decide it

If the rules do not give a recommendation, a provisional threshold is used:
pursue when expected_net_minor is above WRITE_OFF_AT_OR_BELOW_MINOR
(setting, default 0). This threshold is an open business question.

Status:
- ready         recommendation is pursue;
- needs_review  recommendation is write_off (a specialist approves write-offs);
- blocked       rule results are missing.
"""

import os
import re

from ..schemas import AgentInput, AgentName, AgentOutput, AgentStatus, ValuationProposal, Versions
from ..runtime.base import (
    EVIDENCE_FORMAT, AgentDraftError, Draft, answer_schema, ask_model, model_name, parse_draft,
)
from ..runtime.money import format_inr

PROMPT_VERSION = "valuation-2"

REQUIRED_RULE_KEYS = ("recoverable_minor", "expected_net_minor", "probability_pct", "remaining_cost_minor")

TASK = """\
The fixed rules have already valued this case (shown below). Do not repeat,
change or work out any numbers.
In two or three sentences, without any digits, describe the risks to
recovering this money that the documents show, for example a disputed fault
split, missing proof, an uninsured third party, or a weak witness.
Cite the facts you rely on.
"""

ANSWER_FORMAT = {
    "risks": "two or three sentences, no digits",
    "evidence": EVIDENCE_FORMAT,
    "conflicts": ["each disagreement between documents"],
}


ANSWER_SCHEMA = answer_schema(risks={"type": "string"})


class ValuationDraft(Draft):
    risks: str


def write_off_threshold_minor() -> int:
    return int(os.environ.get("WRITE_OFF_AT_OR_BELOW_MINOR", "0"))


async def run(data: AgentInput) -> AgentOutput:
    rules = data.rule_results
    versions = Versions(prompt=PROMPT_VERSION, model=model_name())

    missing = [key for key in REQUIRED_RULE_KEYS if not isinstance(rules.get(key), int)]
    if missing:
        return AgentOutput(
            case_id=data.case_id,
            agent=AgentName.valuation,
            status=AgentStatus.blocked,
            proposal=ValuationProposal(
                explanation="The case cannot be valued yet: rule results are missing.",
                recommendation="pursue",
            ).model_dump(),
            evidence=[],
            conflicts=[f"Missing rule results: {', '.join(missing)}"],
            versions=versions,
        )

    raw = await ask_model(PROMPT_VERSION, TASK, data.case_file, ANSWER_FORMAT,
                          {key: rules[key] for key in REQUIRED_RULE_KEYS}, schema=ANSWER_SCHEMA)
    draft = parse_draft(ValuationDraft, raw)
    if re.search(r"\d", draft.risks):
        raise AgentDraftError("The risks text contains numbers; only the rules may give amounts.")

    recommendation = rules.get("recommendation")
    if recommendation not in ("pursue", "write_off"):
        recommendation = "pursue" if rules["expected_net_minor"] > write_off_threshold_minor() else "write_off"

    explanation = (
        f"{_fixed_sentence(rules)} {draft.risks.strip()}"
    )

    return AgentOutput(
        case_id=data.case_id,
        agent=AgentName.valuation,
        status=AgentStatus.ready if recommendation == "pursue" else AgentStatus.needs_review,
        proposal=ValuationProposal(explanation=explanation, recommendation=recommendation).model_dump(),
        evidence=draft.evidence,
        conflicts=draft.conflicts,
        versions=versions,
    )


def _fixed_sentence(rules: dict) -> str:
    return (
        f"The fixed rules give a recoverable amount of {format_inr(rules['recoverable_minor'])} "
        f"and an expected net recovery of {format_inr(rules['expected_net_minor'])}, "
        f"using a {rules['probability_pct']}% chance of recovery and "
        f"{format_inr(rules['remaining_cost_minor'])} of cost still to spend."
    )
