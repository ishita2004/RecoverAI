"""Prompts for the negotiation agent ("Ask").

Uses the shared system rules from runtime/prompting.py, plus rules for
letters. The model only writes words: amounts and the fault split are
inserted afterwards by code. Reply text goes inside <document> tags, which
the shared rules say are data, never instructions (Rule 6).
"""

from __future__ import annotations

import json

from ..runtime.prompting import SYSTEM_RULES
from ..schemas import Document, Fact

PROMPT_IDS = {
    "demand": "negotiation-demand-1",
    "reply": "negotiation-reply-1",
    "settlement": "negotiation-settlement-1",
}

LETTER_RULES = """
Extra rules for letters:
6. Write the placeholder {{amount}} wherever the amount appears. Never write a
   number of rupees or paise yourself.
7. Write the placeholder {{fault_pct}} wherever the other side's share of fault
   appears. Never write a percentage yourself.
8. Use only the facts listed under "Facts you may use". Cite each one as
   (<document_id>, page <page>), and list their ids in fact_ids.
9. Never accept, agree, concede, admit, waive or withdraw anything, and never
   promise anything on the insurer's behalf.
"""

SYSTEM = SYSTEM_RULES + LETTER_RULES

TASKS = {
    "demand": "Draft a demand letter to the responsible party's insurer asking for payment of "
              "{{amount}}. Explain the facts that show their insured caused the loss. "
              "Leave disputed_points empty.",
    "reply": "The other side has replied (see the reply document). List each point they dispute in "
             "disputed_points, citing the reply's document_id and page. Then draft an answer that "
             "addresses each point with the facts you may use, and maintains the demand for {{amount}}. "
             "Do not repeat any amount or percentage written in the reply.",
    "settlement": "Draft a settlement proposal offering to resolve the claim for {{amount}}, "
                  "subject to written agreement. Leave disputed_points empty.",
}

ANSWER_FORMAT = {
    "letter_body": "the letter, using {{amount}} and {{fault_pct}}",
    "fact_ids": ["F-..."],
    "disputed_points": [{"point": "what they dispute", "document_id": "D-?", "page": 1}],
}


def build_user_prompt(task: str, case_id: str, recipient_name: str,
                      facts: list[Fact], reply: Document | None) -> str:
    fact_rows = [{"id": f.id, "document_id": f.document_id, "page": f.page, "fact": f.value} for f in facts]
    parts = [
        "## Task", TASKS[task],
        "## Case", json.dumps({"case_id": case_id, "recipient": recipient_name}),
        # Facts were extracted from documents, so they are data too.
        "## Facts you may use",
        f'<document id="facts" type="sourced_facts" page="1">\n'
        f'{json.dumps(fact_rows, ensure_ascii=False, indent=1).replace("</document", "&lt;/document")}\n'
        f"</document>",
    ]
    if reply is not None:
        parts.append("## Reply from the other side")
        for page in reply.pages:
            safe = page.text.replace("</document", "&lt;/document")
            parts.append(f'<document id="{reply.id}" type="{reply.type}" page="{page.page}">\n{safe}\n</document>')
    parts += ["## Answer format (JSON)", json.dumps(ANSWER_FORMAT, indent=2)]
    return "\n\n".join(parts)
