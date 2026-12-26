"""Liability agent (screen name: Prove).

Suggests the third party's share of fault and lists which kinds of proof
are in the file. A specialist always approves the fault split
(`decision_type` = `fault_split`), so a usable output is `needs_review`.

The checklist is built by code from the document types and parties in the
case file, not by the model, so it cannot be invented. The model only reads
the documents and suggests the fault percentage with cited facts.

Status:
- needs_review  a fault split is suggested with evidence;
- blocked       no evidence supports any fault split.
"""

from pydantic import Field

from ..schemas import (
    AgentInput, AgentName, AgentOutput, AgentStatus, CaseFile, ChecklistItem,
    LiabilityProposal, Versions,
)
from ..runtime.base import EVIDENCE_FORMAT, Draft, answer_schema, ask_model, model_name, parse_draft

PROMPT_VERSION = "liability-2"

TASK = """\
Suggest what share of fault, from 0 to 100, lies with the third party for
this motor accident. Base it only on what the documents say: police report,
witness statements, photos, statements of the drivers.
This is a suggestion for a specialist to review, not a final decision.
Cite every fact you rely on. If witnesses or documents disagree (for example
on signal colour, speed or lane), list each disagreement in "conflicts" and
do not pick one version silently.
"""

ANSWER_FORMAT = {
    "third_party_fault_pct": 0,
    "evidence": EVIDENCE_FORMAT,
    "conflicts": ["each disagreement between documents"],
}

ANSWER_SCHEMA = answer_schema(third_party_fault_pct={"type": "integer"})

# Checklist items and the document types that satisfy them.
# Document type names are an open question for Role B (see handoff note).
CHECKLIST: list[tuple[str, set[str]]] = [
    ("Police report", {"police_report"}),
    ("Photos of the damage", {"photo", "photos"}),
    ("Repair bill", {"repair_bill", "invoice"}),
    ("Witness statement", {"witness_statement"}),
    ("Policyholder statement", {"policyholder_statement", "claim_notes"}),
]
THIRD_PARTY_INSURER_ITEM = "Third-party insurer details"


class LiabilityDraft(Draft):
    third_party_fault_pct: int = Field(ge=0, le=100)


def build_checklist(case_file: CaseFile) -> list[ChecklistItem]:
    types = {d.type for d in case_file.documents}
    items = [ChecklistItem(item=name, available=bool(types & accepted))
             for name, accepted in CHECKLIST]
    has_insurer = any(p.role == "third_party" and p.insurer for p in case_file.parties)
    items.append(ChecklistItem(item=THIRD_PARTY_INSURER_ITEM, available=has_insurer))
    return items


async def run(data: AgentInput) -> AgentOutput:
    raw = await ask_model(PROMPT_VERSION, TASK, data.case_file, ANSWER_FORMAT, schema=ANSWER_SCHEMA)
    draft = parse_draft(LiabilityDraft, raw)

    conflicts = list(draft.conflicts)
    if draft.evidence:
        status = AgentStatus.needs_review
    else:
        status = AgentStatus.blocked
        conflicts.append("No cited evidence supports a fault split.")

    return AgentOutput(
        case_id=data.case_id,
        agent=AgentName.liability,
        status=status,
        proposal=LiabilityProposal(
            third_party_fault_pct=draft.third_party_fault_pct,
            checklist=build_checklist(data.case_file),
        ).model_dump(),
        evidence=draft.evidence,
        conflicts=conflicts,
        versions=Versions(prompt=PROMPT_VERSION, model=model_name()),
    )
