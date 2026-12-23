"""Small helpers shared by all agents."""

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


EVIDENCE_FORMAT = [{"document_id": "D-?", "page": 1, "fact": "short fact as written on that page"}]


async def ask_model(prompt_id: str, task_text: str, case_file: CaseFile,
                    answer_format: dict[str, Any], rule_results: dict[str, Any] | None = None) -> dict[str, Any]:
    user = build_user_prompt(task_text, case_file, answer_format, rule_results)
    return await get_model_client().complete_json(prompt_id, SYSTEM_RULES, user)


def parse_draft(draft_cls: type[T], raw: dict[str, Any]) -> T:
    try:
        return draft_cls.model_validate(raw)
    except ValidationError as exc:
        raise AgentDraftError(f"Model draft has the wrong format: {exc.errors()[:3]}") from None


def model_name() -> str:
    return get_model_client().name
