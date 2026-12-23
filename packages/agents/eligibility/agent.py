"""Eligibility agent (screen name: Check).

Suggests whether the insurer has the right to recover: the policy allows it,
nothing waives it, and the legal time limit has not passed.

Dates come only from `rule_results` (packages/rules). This agent never works
out a date itself.

Expected rule_results keys:
- limitation_date      "YYYY-MM-DD" or null (null = urgent, legal today)
- limitation_passed    optional bool from the rules (see change request)

Status:
- ready         eligible, with evidence;
- needs_review  not_eligible or unclear (a person decides: legal for unclear);
- blocked       the rules have not run yet (no limitation_date key).
"""

from ..schemas import (
    AgentInput, AgentName, AgentOutput, AgentStatus, EligibilityProposal, Versions,
)
from ..runtime.base import EVIDENCE_FORMAT, Draft, answer_schema, ask_model, model_name, parse_draft

PROMPT_VERSION = "eligibility-2"

TASK = """\
Decide whether the insurer may recover this loss from the third party.
Check the policy wording and the other documents for:
- a clause that gives the insurer the right to recover (subrogation clause);
- anything that removes that right, such as a waiver or a release signed by
  the policyholder, or a knock-for-knock agreement.
Answer "eligible", "not_eligible" or "unclear". Quote the clause number or
title that supports your answer in "clause", or null if there is none.
Do not judge the time limit: it is handled by the fixed rules.
"""

ANSWER_FORMAT = {
    "result": "eligible | not_eligible | unclear",
    "clause": "clause number and title, or null",
    "evidence": EVIDENCE_FORMAT,
    "conflicts": ["each disagreement between documents"],
}

ANSWER_SCHEMA = answer_schema(
    result={"type": "string", "enum": ["eligible", "not_eligible", "unclear"]},
    clause={"type": ["string", "null"]},
)

LIMITATION_MISSING = (
    "The fixed rules give no time limit for this case. It is urgent: send it to legal today."
)
LIMITATION_PASSED = "The fixed rules say the legal time limit has passed."


class EligibilityDraft(Draft):
    result: str
    clause: str | None = None


async def run(data: AgentInput) -> AgentOutput:
    versions = Versions(prompt=PROMPT_VERSION, model=model_name())
    rules = data.rule_results

    def output(status, result, clause, evidence=(), conflicts=()):
        return AgentOutput(
            case_id=data.case_id,
            agent=AgentName.eligibility,
            status=status,
            proposal=EligibilityProposal(result=result, clause=clause).model_dump(),
            evidence=list(evidence),
            conflicts=list(conflicts),
            versions=versions,
        )

    if "limitation_date" not in rules:
        return output(AgentStatus.blocked, "unclear", None,
                      conflicts=["Rule results are missing: limitation_date was not provided."])
    if rules["limitation_date"] is None:
        return output(AgentStatus.needs_review, "unclear", None, conflicts=[LIMITATION_MISSING])
    if rules.get("limitation_passed") is True:
        return output(AgentStatus.needs_review, "not_eligible", "Legal time limit",
                      conflicts=[LIMITATION_PASSED])

    raw = await ask_model(PROMPT_VERSION, TASK, data.case_file, ANSWER_FORMAT,
                          {"limitation_date": rules["limitation_date"]}, schema=ANSWER_SCHEMA)
    draft = parse_draft(EligibilityDraft, raw)

    result = draft.result.strip().lower()
    if result not in ("eligible", "not_eligible", "unclear"):
        result = "unclear"

    if result == "eligible" and draft.evidence and not draft.conflicts:
        status = AgentStatus.ready
    else:
        status = AgentStatus.needs_review
        if result == "eligible":  # eligible but unsupported or disputed: a person decides
            result = "unclear"

    return output(status, result, draft.clause, draft.evidence, draft.conflicts)
