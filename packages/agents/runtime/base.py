"""Small helpers shared by all agents."""

import inspect
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from typing import Any, TypeVar

from pydantic import BaseModel, ConfigDict, ValidationError

from ..llm import get_model_client
from ..schemas import CaseFile, Evidence
from .prompting import SYSTEM_RULES, build_user_prompt

T = TypeVar("T", bound=BaseModel)


class AgentDraftError(ValueError):
    """The model's draft cannot be used. The orchestrator may try again."""


class Draft(BaseModel):
    """Base for the JSON the model returns. Unknown keys are dropped."""

    model_config = ConfigDict(extra="ignore")

    evidence: list[Evidence] = []
    conflicts: list[str] = []


EVIDENCE_FORMAT = [{"document_id": "D-?", "page": 1,
                    "fact": "a short quote, copied word for word from that page"}]

# ---------------------------------------------------------------- strict answer schemas

_EVIDENCE_SCHEMA = {
    "type": "array",
    "items": {
        "type": "object",
        "additionalProperties": False,
        "required": ["document_id", "page", "fact"],
        "properties": {
            "document_id": {"type": "string"},
            "page": {"type": "integer"},
            "fact": {"type": "string"},
        },
    },
}
_CONFLICTS_SCHEMA = {"type": "array", "items": {"type": "string"}}


def answer_schema(**fields: dict[str, Any]) -> dict[str, Any]:
    """A strict JSON schema: the given fields plus evidence and conflicts, all required.

    Kept to the JSON-schema subset that strict mode accepts (no min/max);
    ranges are checked afterwards by the Draft models and the output check.
    """
    properties = {**fields, "evidence": _EVIDENCE_SCHEMA, "conflicts": _CONFLICTS_SCHEMA}
    return {
        "type": "object",
        "additionalProperties": False,
        "required": list(properties),
        "properties": properties,
    }


# ---------------------------------------------------------------- retry feedback

_feedback: ContextVar[tuple[str, ...]] = ContextVar("retry_feedback", default=())


@contextmanager
def retry_feedback(problems: list[str]) -> Iterator[None]:
    """While active, ask_model tells the model why its last answer was refused."""
    token = _feedback.set(tuple(problems))
    try:
        yield
    finally:
        _feedback.reset(token)


def retry_feedback_text() -> str:
    """Why the model's last answer was refused, to add to the user prompt ("" on a first try).

    ask_model adds it automatically. Agents that build their own prompt and call
    complete_json directly (e.g. negotiation) can append this to their prompt.
    """
    return _feedback_text()


def _feedback_text() -> str:
    problems = _feedback.get()
    if not problems:
        return ""
    lines = "\n".join(f"- {p}" for p in problems)
    return ("\n\n## Your previous answer was refused\n"
            f"{lines}\n"
            "Answer again and fix these problems. Cite only documents and pages shown above, "
            "and copy each fact word for word from its page.")


# ---------------------------------------------------------------- calling the model

async def ask_model(prompt_id: str, task_text: str, case_file: CaseFile,
                    answer_format: dict[str, Any], rule_results: dict[str, Any] | None = None,
                    schema: dict[str, Any] | None = None) -> dict[str, Any]:
    user = build_user_prompt(task_text, case_file, answer_format, rule_results) + _feedback_text()
    client = get_model_client()
    if schema is not None and accepts_schema(client):
        return await client.complete_json(prompt_id, SYSTEM_RULES, user, schema=schema)
    return await client.complete_json(prompt_id, SYSTEM_RULES, user)


def accepts_schema(client: Any) -> bool:
    """True if the client's complete_json takes a `schema` argument.

    Older clients and test fakes (e.g. in apps/worker tests) take only
    (prompt_id, system, user). They still work, just without the strict format.
    """
    try:
        parameters = inspect.signature(client.complete_json).parameters
    except (TypeError, ValueError):
        return False
    return "schema" in parameters or any(
        p.kind is inspect.Parameter.VAR_KEYWORD for p in parameters.values())


def parse_draft(draft_cls: type[T], raw: dict[str, Any]) -> T:
    try:
        return draft_cls.model_validate(raw)
    except ValidationError as exc:
        problems = "; ".join(f"{'.'.join(map(str, e['loc']))}: {e['msg']}" for e in exc.errors()[:3])
        raise AgentDraftError(f"Model draft has the wrong format: {problems}") from None


def model_name() -> str:
    return get_model_client().name
