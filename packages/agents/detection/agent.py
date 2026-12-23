"""Detection agent (screen name: Find).

Reads every document in the case file and suggests whether another party
caused the loss, so the insurer may recover the money it paid.

Missed cases are the main way recoveries are lost, so there is a safety net
in code: if the model finds no recovery chance but a page uses words that
often point to another party ("hit by", "failed to give way", ...), the
output goes to a person with those pages listed.

Status:
- ready         a recovery chance was found with evidence, or none was found,
                no warning words were seen, and the reason is given (the case
                may stop at `detect`);
- needs_review  a chance was flagged without evidence, the documents disagree
                about the third party, or the safety net found warning words;
- blocked       there is no readable document to look at.
"""

import re
from dataclasses import dataclass

from ..schemas import (
    AgentInput, AgentName, AgentOutput, AgentStatus, CaseFile, DetectionProposal, Versions,
)
from ..runtime.base import EVIDENCE_FORMAT, Draft, answer_schema, ask_model, model_name, parse_draft

PROMPT_VERSION = "detection-2"

TASK = """\
Read the documents and decide whether another person or company caused this
loss, which would let the insurer recover the money it paid (subrogation).
Look closely: the clue may be one line in a long report or a later call note.
Set recovery_flag to true only when a document points to another party's
fault. Give the third party's name exactly as written, or null.
Give a one or two sentence reason. Cite every fact you rely on.

Examples of clues: "the other car came out of the side road without stopping",
"a delivery van reversed into her parked car", "the bus driver was charged",
"hit from behind while waiting at the signal".
Examples of no recovery: "skidded on a wet road and hit a wall, no other
vehicle involved", "damage caused by a falling branch during a storm".
"""

ANSWER_FORMAT = {
    "recovery_flag": True,
    "third_party_name": "name as written, or null",
    "reason": "one or two sentences",
    "evidence": EVIDENCE_FORMAT,
    "conflicts": ["each disagreement between documents"],
}

ANSWER_SCHEMA = answer_schema(
    recovery_flag={"type": "boolean"},
    third_party_name={"type": ["string", "null"]},
    reason={"type": "string"},
)

# Words that often point to another party in motor claims. Keep this list
# short and specific: every match sends a "no recovery" answer to a person.
WARNING_PHRASES = [
    r"third[- ]party", r"other (car|vehicle|driver|party)", r"hit by", r"struck by",
    r"rear[- ]ended", r"hit (me |us |her |him |them )?from behind", r"collided with",
    r"crashed into (my|our|her|his|the insured)", r"failed to (give way|stop|yield)",
    r"reversed into", r"jumped the (signal|light)", r"ran (a|the) red", r"wrong side",
    r"(was|were) (charged|fined|booked)", r"(drunk|under the influence)", r"negligen(t|ce)",
    r"(van|bus|truck|lorry|taxi|tractor) (driver|company)",
]
_WARNING = re.compile(r"\b(" + "|".join(WARNING_PHRASES) + r")\b", re.IGNORECASE)
_NEGATION = re.compile(r"\b(no|not|without|never|nor)\b(\W+\w+){0,2}\W*$", re.IGNORECASE)


@dataclass(frozen=True)
class WarningWord:
    document_id: str
    page: int
    phrase: str


class DetectionDraft(Draft):
    recovery_flag: bool
    third_party_name: str | None = None
    reason: str


def find_warning_words(case_file: CaseFile) -> list[WarningWord]:
    """Pages that use words pointing to another party, skipping negated ones ("no other vehicle")."""
    found = []
    for document in case_file.documents:
        for page in document.pages:
            for match in _WARNING.finditer(page.text):
                before = page.text[max(0, match.start() - 30):match.start()]
                if _NEGATION.search(before):
                    continue
                found.append(WarningWord(document.id, page.page, match.group(0)))
                break  # one per page is enough
    return found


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

    raw = await ask_model(PROMPT_VERSION, TASK, case_file, ANSWER_FORMAT, schema=ANSWER_SCHEMA)
    draft = parse_draft(DetectionDraft, raw)

    conflicts = list(draft.conflicts)
    if draft.recovery_flag:
        conflicts += _name_conflicts(draft.third_party_name, data)
    else:
        conflicts += _safety_net(case_file)

    if draft.recovery_flag and (not draft.evidence or conflicts):
        status = AgentStatus.needs_review
    elif not draft.recovery_flag and conflicts:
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


def _safety_net(case_file: CaseFile) -> list[str]:
    words = find_warning_words(case_file)
    if not words:
        return []
    places = ", ".join(f"{w.document_id} page {w.page} (\"{w.phrase}\")" for w in words)
    return [f"No recovery chance was found, but these pages use words that often point to "
            f"another party: {places}. Please check before stopping the case."]


def _name_conflicts(name: str | None, data: AgentInput) -> list[str]:
    """Show both versions if the claim's third party record names someone else."""
    if not name:
        return []
    recorded = [p.name for p in data.case_file.parties if p.role == "third_party"]
    if recorded and not any(r.strip().lower() == name.strip().lower() for r in recorded):
        return [f"Documents name the third party as \"{name}\" but the claim record has "
                f"\"{', '.join(recorded)}\""]
    return []
