"""Negotiation agent (screen name "Ask"). Owner: C2.

Drafts one letter for a person to approve:
  - task "demand":     the demand letter and its supporting documents
  - task "reply":      the points the other side disputes, and an answer
  - task "settlement": a settlement proposal

It never sends, accepts or concedes anything, never calculates an amount
and never uses a fact without a source. Every usable draft is `needs_review`.

Status:
- needs_review  a draft that passed every check;
- blocked       the fault split is not confirmed, the amount is missing, no fact
                has a source, the reply cannot be read, or the draft broke a rule.
A draft with the wrong JSON shape raises AgentDraftError, so the orchestrator
asks the model again.
"""

from __future__ import annotations

import re

from pydantic import BaseModel, ConfigDict, Field

from ..llm import get_model_client
from ..runtime.base import model_name, parse_draft
from ..schemas import (
    CURRENCY, AgentInput, AgentName, AgentOutput, AgentStatus, Evidence, NegotiationProposal, Versions,
)
from . import checks, prompts

# Which rule result holds the amount for each task. `settlement_minor` waits
# for C2's CR-1 and CR-2.
AMOUNT_KEY = {"demand": "recoverable_minor", "reply": "recoverable_minor", "settlement": "settlement_minor"}

_CITATION = re.compile(r"\((D-[\w-]+),\s*page\s+(\d+)\)")


class DisputedPoint(BaseModel):
    point: str = Field(min_length=1)
    document_id: str
    page: int = Field(ge=1)


class LetterDraft(BaseModel):
    """What the model must return. Evidence is built by code from fact_ids."""

    model_config = ConfigDict(extra="ignore")

    letter_body: str = Field(min_length=1)
    fact_ids: list[str]
    disputed_points: list[DisputedPoint] = []


def _output(data: AgentInput, prompt: str, status: AgentStatus, proposal: dict,
            evidence: list[Evidence], conflicts: list[str]) -> AgentOutput:
    return AgentOutput(
        case_id=data.case_id, agent=AgentName.negotiation, status=status, proposal=proposal,
        evidence=evidence, conflicts=conflicts, versions=Versions(prompt=prompt, model=model_name()),
    )


def _blocked(data: AgentInput, prompt: str, reasons: list[str]) -> AgentOutput:
    # The shared format has no field for a blocked reason (C2's CR-7), so the
    # reasons go in `conflicts`, prefixed so the screen can tell them apart.
    return _output(data, prompt, AgentStatus.blocked, {}, [], [f"blocked: {r}" for r in reasons])


async def run(data: AgentInput) -> AgentOutput:
    task = str(data.task)
    if task not in prompts.PROMPT_IDS:
        return _blocked(data, "negotiation-none", [f"task '{task}' is not demand, reply or settlement"])
    prompt_id = prompts.PROMPT_IDS[task]
    case_file = data.case_file

    # 1. Fixed checks before the model is called.
    reasons: list[str] = []
    fault_pct = checks.confirmed_fault_pct(case_file)
    if fault_pct is None:
        reasons.append("the fault split has not been confirmed by a person")

    amount = data.rule_results.get(AMOUNT_KEY[task])
    if not isinstance(amount, int) or isinstance(amount, bool) or amount <= 0:
        reasons.append(f"rule_results has no valid '{AMOUNT_KEY[task]}'")

    usable_facts, _unsourced = checks.sourced_facts(case_file)
    if not usable_facts:
        reasons.append("no fact in the case file has a source document and page")

    party = checks.third_party(case_file)
    if party is None:
        reasons.append("the case has no third party to write to")

    reply = None
    if task == "reply":
        reply = case_file.document(case_file.reply_document_id) if case_file.reply_document_id else None
        if reply is None or not any(p.text.strip() for p in reply.pages):
            reasons.append("the reply document cannot be read")

    if reasons:
        return _blocked(data, prompt_id, reasons)

    # 2. The model drafts the words only.
    user = prompts.build_user_prompt(task, data.case_id, party.insurer or party.name, usable_facts, reply)
    raw = await get_model_client().complete_json(prompt_id, prompts.SYSTEM, user)
    draft = parse_draft(LetterDraft, raw)  # wrong shape -> AgentDraftError -> the orchestrator retries

    # 3. Fixed checks on the draft. Any problem blocks it for a person to see.
    facts_by_id = {f.id: f for f in usable_facts}
    problems: list[str] = []

    unknown = [fid for fid in draft.fact_ids if fid not in facts_by_id]
    if unknown:
        problems.append(f"the draft uses facts without a source: {', '.join(unknown)}")
    if "{{amount}}" not in draft.letter_body:
        problems.append("the draft does not state the demanded amount")

    letter = (draft.letter_body.replace("{{amount}}", checks.format_inr(amount))
              .replace("{{fault_pct}}", f"{fault_pct}%"))
    if "{{" in letter or "}}" in letter:
        problems.append("the draft has an unknown placeholder")
    problems += [f"the draft states an amount not from the rules: {w}" for w in checks.wrong_amounts(letter, amount)]
    problems += [f"the draft states a fault share that was not approved: {w}"
                 for w in checks.wrong_percentages(letter, fault_pct)]
    problems += [f"the draft concedes or accepts something: '{p}'" for p in checks.concessions(letter)]

    used = [facts_by_id[fid] for fid in dict.fromkeys(draft.fact_ids) if fid in facts_by_id]
    cited_sources = {(f.document_id, f.page) for f in used}
    for doc_id, page in _CITATION.findall(letter):
        if (doc_id, int(page)) not in cited_sources:
            problems.append(f"the draft cites {doc_id} page {page}, which is not a listed fact")
    if not used:
        problems.append("the draft cites no supporting fact")

    reply_pages = {p.page for p in reply.pages} if reply else set()
    for point in draft.disputed_points:
        if reply is None:
            problems.append("only a reply may list disputed points")
            break
        if point.document_id != reply.id or point.page not in reply_pages:
            problems.append(f"a disputed point cites {point.document_id} page {point.page}, which is not the reply")

    if problems:
        return _blocked(data, prompt_id, problems)

    # 4. Build the proposal. Every amount is copied from rule_results.
    proposal = NegotiationProposal(
        kind=task, recipient=party.id, amount_minor=amount, currency=CURRENCY,
        letter_text=letter, attachment_ids=sorted({f.document_id for f in used}),
    )
    evidence = [Evidence(document_id=f.document_id, page=f.page, fact=f.value) for f in used]
    conflicts = [f"The other side disputes {p.point} ({p.document_id}, page {p.page})"
                 for p in draft.disputed_points]
    return _output(data, prompt_id, AgentStatus.needs_review, proposal.model_dump(), evidence, conflicts)

