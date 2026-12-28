"""Where an agent gets its answers from: the connected AI model, or the prepared answers of the sample cases.
Used by the local API (server.py) and by the container of each agent (services/agent.py), so both work the same."""

import contextvars
import copy
import re
from collections.abc import Callable
from typing import Any

import letters
import sample_cases
from agents.fixtures import sample_model_answers
from agents.llm import ModelError
from worker.case_store import SAMPLE_CASE_ID

SampleOf = Callable[[str], sample_cases.Sample | None]

_current_case: contextvars.ContextVar[str] = contextvars.ContextVar("current_case", default="")
_refused: contextvars.ContextVar[tuple[str, ...]] = contextvars.ContextVar("refused", default=())  # why a person asks the agent again
_answering: contextvars.ContextVar[str] = contextvars.ContextVar("answering", default="")  # set while the connected model answers a letter of the other side


def settlement_letter(fact: str, document: str, page: str) -> dict[str, Any]:
    return {"fact_ids": [fact], "disputed_points": [], "letter_body": (
        "Dear Sir or Madam,\n\nThank you for your offer. We propose to resolve this claim for {{amount}}, subject to a written agreement.\n\n"
        f"Our view of the accident has not changed ({document}, page {page}). This proposal is only meant to end the matter without further cost.\n\nYours faithfully,\nRecovery team")}


class PreparedAnswers:
    """Role C's prepared answers for C-1042, and ours for the sample cases. Any other case needs a real model."""

    name = "prepared-answers (no AI model)"

    def __init__(self, sample_of: SampleOf) -> None:
        self.sample_of = sample_of
        self.answers = sample_model_answers()

    async def complete_json(self, prompt_id: str, system: str, user: str) -> dict[str, Any]:
        found = re.search(r'"id": "(F-\d+)",\s*"document_id": "([^"]+)",\s*"page": (\d+)', user)
        if (sample := self.sample_of(_current_case.get())) and not (found and "settlement" in prompt_id):
            return sample_cases.answer(sample, prompt_id, user)
        if not sample and _current_case.get() != SAMPLE_CASE_ID:
            raise ModelError("No AI model is connected. Set MODEL_BASE_URL, MODEL_NAME and MODEL_API_KEY in .env")
        agent = prompt_id.split("-")[0]
        if agent != "negotiation":
            return copy.deepcopy(self.answers[agent])
        if not found:
            raise ModelError("No fact to use in the letter")
        fact, document, page = found.groups()
        if "settlement" in prompt_id:
            return settlement_letter(fact, document, page)
        opening = ("Thank you for your reply. We have read it and our position has not changed."
                   if "reply" in prompt_id else "We have paid our customer for the damage caused in this accident.")
        return {"fact_ids": [fact], "disputed_points": [], "letter_body": (
            f"Dear Sir or Madam,\n\n{opening}\n\nThe police found that your insured failed to give way at the junction "
            f"({document}, page {page}). Your insured was responsible for {{{{fault_pct}}}} of the loss. "
            "We ask you to pay {{amount}}.\n\nYours faithfully,\nRecovery team")}


class ModelForCase:
    """The connected model, if there is one, for every case except the sample cases."""

    def __init__(self, sample_of: SampleOf, prepared_only: Callable[[str], bool], connected: Any) -> None:
        self.prepared, self.prepared_only, self.connected = PreparedAnswers(sample_of), prepared_only, connected

    def _choose(self) -> Any:
        if self.connected and _answering.get():  # a prepared answer cannot know what the other side wrote
            return self.connected
        return self.connected if self.connected and not self.prepared_only(_current_case.get()) else self.prepared

    @property
    def name(self) -> str:
        return self._choose().name

    async def complete_json(self, prompt_id: str, system: str, user: str, schema: dict[str, Any] | None = None) -> dict[str, Any]:
        client = self._choose()
        if client is self.connected and "reply" in prompt_id and _answering.get():
            user = letters.without_numbers(user) + _answering.get()
        if client is self.connected and (why := _refused.get()):
            user += "\n\n## Your last answer was not used\n" + "\n".join(f"- {w}" for w in why) + "\nGive a new, complete answer without this problem. Every other rule stays the same."
        return await (client.complete_json(prompt_id, system, user, schema) if client is self.connected else client.complete_json(prompt_id, system, user))
