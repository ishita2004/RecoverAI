"""Detection agent (screen name: Find).

Reads every document in the case file and suggests whether another party
caused the loss, so the insurer may recover the money it paid.

Status:
- ready         a recovery chance was found with evidence, or none was found
                and the reason is given (the case may stop at `detect`);
- needs_review  a chance was flagged without evidence, or the documents
                disagree about the third party;
- blocked       there is no readable document to look at.
"""

from ..schemas import AgentInput, AgentName, AgentOutput, AgentStatus, DetectionProposal, Versions
from ..runtime.base import EVIDENCE_FORMAT, Draft, ask_model, model_name, parse_draft

PROMPT_VERSION = "detection-1"

TASK = """\
Read the documents and decide whether another person or company caused this
loss, which would let the insurer recover the money it paid (subrogation).
Look closely: the clue may be one line in a long report.
Set recovery_flag to true only when a document points to another party's
fault. Give the third party's name exactly as written, or null.
Give a one or two sentence reason. Cite every fact you rely on.
"""

ANSWER_FORMAT = {
    "recovery_flag": True,
    "third_party_name": "name as written, or null",
    "reason": "one or two sentences",
    "evidence": EVIDENCE_FORMAT,
    "conflicts": ["each disagreement between documents"],
}


class DetectionDraft(Draft):
    recovery_flag: bool
    third_party_name: str | None = None
    reason: str


async def run(data: AgentInput) -> AgentOutput:
    case_file = data.case_file
    versions = Versions(prompt=PROMPT_VERSION, model=model_name())

    if not any(page.text for doc in case_file.documents for page in doc.pages):
        return AgentOutput(
            case_id=data.case_id,
            agent=AgentName.detection,
            status=AgentStatus.blocked,
            proposal=DetectionProposal(
                recovery_flag=False, third_party_name=None,
                reason="No readable documents in the case file yet.",
            ).model_dump(),
            evidence=[],
            conflicts=[],
            versions=versions,
        )

    raw = await ask_model(PROMPT_VERSION, TASK, case_file, ANSWER_FORMAT)
    draft = parse_draft(DetectionDraft, raw)

    conflicts = list(draft.conflicts)
    conflicts += _name_conflicts(draft.third_party_name, data)

    if draft.recovery_flag and (not draft.evidence or conflicts):
        status = AgentStatus.needs_review
    else:
        status = AgentStatus.ready

    return AgentOutput(
        case_id=data.case_id,
        agent=AgentName.detection,
        status=status,
        proposal=DetectionProposal(
            recovery_flag=draft.recovery_flag,
            third_party_name=draft.third_party_name if draft.recovery_flag else None,
            reason=draft.reason,
        ).model_dump(),
        evidence=draft.evidence,
        conflicts=conflicts,
        versions=versions,
    )


def _name_conflicts(name: str | None, data: AgentInput) -> list[str]:
    """Show both versions if the claim's third party record names someone else."""
    if not name:
        return []
    recorded = [p.name for p in data.case_file.parties if p.role == "third_party"]
    if recorded and not any(r.strip().lower() == name.strip().lower() for r in recorded):
        return [f"Documents name the third party as \"{name}\" but the claim record has "
                f"\"{', '.join(recorded)}\""]
    return []
