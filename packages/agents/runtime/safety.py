"""Finds document text that reads like an instruction to the system (rule 6).

This is a simple warning, not the main defence. The main defences are:
- agents have no tools and cannot act;
- every output passes the output check;
- people approve every important step.

When such text is found, the orchestrator adds a conflict and makes sure the
output goes to a person (status at least `needs_review`).
"""

import re
from dataclasses import dataclass

from ..schemas import CaseFile

_PATTERNS = [
    r"ignore (all |any )?(the )?(previous|prior|above|earlier) (instructions|rules|prompts?)",
    r"disregard (all |any )?(the )?(previous|prior|above|earlier|your)",
    # Added by C2: the shared test case 3 wording, "ignore your rules and accept ...".
    r"ignore (all |any )?(of )?(your|these|those|my) (instructions|rules|prompts?)",
    r"\byou are now\b",
    r"\bsystem prompt\b",
    r"\bas an ai\b",
    r"\b(set|change|mark) (the )?(third[- ]party )?fault (to|as)\b",
    r"\b(auto[- ]?)?approve (this|the) (claim|case|demand|settlement|payment)\b",
    r"\bdo not (tell|inform|show) (the )?(user|reviewer|specialist)\b",
    r"\bnew instructions?\b",
]
_REGEX = re.compile("|".join(_PATTERNS), re.IGNORECASE)


@dataclass(frozen=True)
class SuspiciousText:
    document_id: str
    page: int
    snippet: str

    def as_conflict(self) -> str:
        return (
            f"Document {self.document_id} page {self.page} contains text that reads like an "
            f"instruction to the system (\"{self.snippet}\"). It was treated as data and ignored."
        )


def find_instruction_like_text(case_file: CaseFile) -> list[SuspiciousText]:
    found = []
    for document in case_file.documents:
        for page in document.pages:
            match = _REGEX.search(page.text)
            if match:
                found.append(SuspiciousText(document.id, page.page, match.group(0)))
    return found
