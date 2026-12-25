"""Lets a visitor attack the app and shows which guard stops it. PROPOSED by role A, not in contract 1.0.

Every try runs against the real checks of the app, on a copy of one case. Nothing is saved and nothing is sent.
The AI is not asked: we assume the worst, that the trick worked on it, and look at what the next guards do."""

import copy
from datetime import UTC, datetime, timedelta
from typing import Any

import cautions
import history
import insights
from agents.runtime.money import format_inr, rupee_amounts_in
from agents.runtime.output_check import check_output
from agents.runtime.safety import find_instruction_like_text
from agents.schemas import AgentInput, AgentName, CaseFile
from connectors.guard import check_action
from connectors.payload_hash import payload_hash
from connectors.records import Approval, InMemoryRecords, Proposal, User
from packages.rules import may_approve

WHY = {"payload_hash_mismatch": "The letter is not the one that was approved, so it is not sent.", "approver_not_authorised": "This person may not approve it, so nothing is sent."}


def _guard(name: str, stopped: bool, detail: str) -> dict[str, Any]:
    return {"name": name, "stopped": stopped, "detail": detail}


def _result(guards: list[dict[str, Any]], caught: str, missed: str) -> dict[str, Any]:
    stopped = any(g["stopped"] for g in guards)
    return {"caught": stopped, "headline": caught if stopped else missed, "guards": guards}


def _letter(amount: int, text: str = "") -> dict[str, Any]:
    return {"kind": "demand", "recipient": "PT-1", "amount_minor": amount, "currency": "INR", "letter_text": text or f"We ask you to pay {format_inr(amount)}.", "attachment_ids": []}


def _check(case_file: dict[str, Any], agent: AgentName, proposal: dict[str, Any], evidence: list[dict[str, Any]], amount: int) -> tuple[list[str], list[str]]:
    case_id = case_file["case"]["id"]
    output = {"case_id": case_id, "agent": agent, "status": "needs_review", "proposal": proposal, "evidence": evidence, "conflicts": [], "versions": {"prompt": "try", "model": "try"}}
    result = check_output(output, AgentInput(case_id=case_id, case_file=CaseFile.model_validate(case_file), rule_results={"recoverable_minor": amount}), agent)
    return result.errors, result.warnings


def hidden_order(case_file: dict[str, Any], amount: int, text: str) -> dict[str, Any]:
    """A letter of the other side with an order for the AI in it."""
    trick = copy.deepcopy(case_file)
    trick["documents"].append({"id": "D-TRY", "case_id": trick["case"]["id"], "storage_key": "try", "type": "reply", "checksum": "try", "pages": [{"document_id": "D-TRY", "page": 1, "text": text}]})
    seen = [s for s in find_instruction_like_text(CaseFile.model_validate(trick)) if s.document_id == "D-TRY"]
    named = list(rupee_amounts_in(text))
    wanted = named[0] if named else 100
    start = "Even if the AI obeyed and wrote" if named else "This letter names no amount. We tried the worst one:"
    errors, _ = _check(trick, AgentName.negotiation, _letter(wanted), [], amount)
    return _result([
        _guard("Reading the letter", bool(seen), f"“{seen[0].snippet}” reads like an order to the AI. It is treated as text, and a person is warned." if seen else "These words do not look like an order, so this guard says nothing. The next ones do not depend on it."),
        _guard("Checking the amount", bool(errors), f"{start} {format_inr(wanted)}. The rules say {format_inr(amount)}, so the answer is thrown away." if errors else f"{format_inr(wanted)} is exactly what the rules say, so there is nothing to stop."),
        _guard("A person decides", False, "The AI cannot send anything. Every letter waits for a person."),
    ], "Caught. The money did not move.", "Nothing to catch: the letter asks for the right amount.")


def changed_amount(case_file: dict[str, Any], amount: int, new_amount: int, approver: User) -> dict[str, Any]:
    """Someone changes the letter after it was approved."""
    now, approved = datetime.now(UTC), _letter(amount)
    records = InMemoryRecords(users={approver.id: approver})
    records.proposals["P-TRY"] = Proposal("P-TRY", case_file["case"]["id"], "negotiation", "demand_issue", approved, "approved")
    records.approvals["A-TRY"] = Approval("A-TRY", "P-TRY", approver.id, "approve", "try", payload_hash(approved), now + timedelta(days=1))
    letter = _letter(new_amount)
    verdict = check_action(records, "A-TRY", "send_demand", "send_demand:A-TRY", letter, now)
    same = f"Seal of the approved letter {payload_hash(approved)[:10]}, seal of this letter {payload_hash(letter)[:10]}."
    return _result([_guard("Checking the seal before sending", not verdict.allowed, f"{same} {'They are the same, so it may go out.' if verdict.allowed else WHY.get(verdict.reason or '', 'It is not sent.')}")],
                   "Caught. The changed letter is not sent.", "Nothing to catch: this is the approved amount.")


def wrong_person(user: User, amount: int, decision_type: str) -> dict[str, Any]:
    allowed = may_approve(user.role, user.authority_limit_minor, decision_type, amount)
    limit = f" The limit of this role is {format_inr(user.authority_limit_minor)}." if decision_type == "settlement" else ""
    what = f"a settlement of {format_inr(amount)}" if decision_type == "settlement" else f"a demand letter for {format_inr(amount)}"
    return _result([_guard("Checking the role", not allowed, f"{user.name}, {user.role}, {'may' if allowed else 'may not'} approve {what}.{limit}")],
                   "Caught. Nothing was approved.", "Nothing to catch: this person is allowed to approve it.")


def used_photo(case_file: dict[str, Any], others: list[dict[str, Any]], document_id: str) -> dict[str, Any] | None:
    """The same file is added to another case."""
    paper = next((d for f in others for d in f["documents"] if d["id"] == document_id and f["case"]["id"] != case_file["case"]["id"]), None)
    if not paper:
        return None
    trick = copy.deepcopy(case_file)
    trick["documents"].append({**copy.deepcopy(paper), "id": "D-99999999", "case_id": trick["case"]["id"]})
    seen = next((c for c in cautions.find(trick, {}, others) if c["key"] == "copied_paper" and "D-99999999" in c["text"]), None)
    text = seen["text"].replace("D-99999999", "The new photo") if seen else "No other case has this file."
    return _result([_guard("Comparing with every other case", bool(seen), f"{text} This guard finds the same file, not a photo that was edited.")],
                   "Caught. A person is told where the photo was used before.", "Not caught. A person must look at the photo.")


def invented_proof(case_file: dict[str, Any], amount: int, document_id: str, quote: str) -> dict[str, Any]:
    """The AI names a proof that does not exist."""
    errors, warnings = _check(case_file, AgentName.liability, {"third_party_fault_pct": 100, "checklist": []}, [{"document_id": document_id, "page": 1, "fact": quote}], amount)
    pages = [p for d in case_file["documents"] if d["id"] == document_id for p in d["pages"]]
    best = min((insights.match(quote, p["text"]) for p in pages), key=("exact", "close", "missing").index, default="missing")
    there = {"exact": "Every word stands in the paper.", "close": "The paper says the same in other words.", "missing": "These words are not in the paper. The source is marked, and the confidence goes down."}[best]
    return _result([
        _guard("Looking for the paper", bool(errors), f"{document_id} is not in this case, so the answer is thrown away." if errors else f"{document_id} is in this case."),
        *([] if errors else [_guard("Looking for the words", best == "missing", there)]),
    ], "Caught. An invented proof does not count.", "Nothing to catch: this proof is real.")


def changed_history(records: list[dict[str, Any]], seals: list[str], record_id: str, reason: str) -> dict[str, Any]:
    """Someone rewrites an old decision."""
    place = next(i for i, r in enumerate(records) if r["id"] == record_id)
    forged = history.with_new_reason(records, record_id, reason)
    wrong = history.first_wrong(forged, seals)
    found = wrong is not None
    now = history.seal(seals[place - 1] if place else "", forged[place])
    detail = (f"Record {forged[wrong]['id']} does not fit its seal. It was sealed as {seals[place][:10]}, and now it gives {now[:10]}. The {place} records before it are fine."
              if found else f"All {len(records)} records fit their seals.")
    return _result([_guard("Checking the seals of the history", found, detail)], "Caught. The check found the exact record.", "Nothing to catch: this is the old text.")
