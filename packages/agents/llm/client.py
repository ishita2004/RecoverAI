"""Connection to the language model.

We talk to any server that offers an OpenAI-compatible `/chat/completions`
endpoint, so the code stays cloud-neutral: point MODEL_BASE_URL at the chosen
provider or at a local gateway.

The model only ever returns a JSON draft. It has no tools, so text in a
document cannot make it take an action.
"""

import json
from typing import Any, Protocol

import httpx

from .settings import ModelSettings


class ModelError(RuntimeError):
    """The model could not be reached or did not return a JSON object."""


class ModelNotConfigured(ModelError):
    pass


class ModelClient(Protocol):
    name: str

    async def complete_json(self, prompt_id: str, system: str, user: str) -> dict[str, Any]:
        """Return the model's answer as a JSON object."""
        ...


class OpenAICompatibleClient:
    def __init__(self, settings: ModelSettings, transport: httpx.AsyncBaseTransport | None = None):
        if not settings.base_url:
            raise ModelNotConfigured("MODEL_BASE_URL is not set")
        self._settings = settings
        self._transport = transport
        self.name = settings.model_name

    async def complete_json(self, prompt_id: str, system: str, user: str) -> dict[str, Any]:
        headers = {"Content-Type": "application/json"}
        if self._settings.api_key:
            headers["Authorization"] = f"Bearer {self._settings.api_key}"

        body = {
            "model": self._settings.model_name,
            "temperature": 0,
            "response_format": {"type": "json_object"},
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
        }
        url = self._settings.base_url.rstrip("/") + "/chat/completions"

        try:
            async with httpx.AsyncClient(
                timeout=self._settings.timeout_seconds, transport=self._transport
            ) as client:
                response = await client.post(url, headers=headers, json=body)
                response.raise_for_status()
        except httpx.HTTPError as exc:
            # Do not include headers: they hold the key.
            raise ModelError(f"Model request failed: {type(exc).__name__}") from None

        try:
            content = response.json()["choices"][0]["message"]["content"]
            return parse_json_object(content)
        except (KeyError, IndexError, TypeError, ValueError) as exc:
            raise ModelError(f"Model returned an unexpected answer: {exc}") from None


class ScriptedModelClient:
    """Returns prepared answers. Used in tests, evals and the offline demo.

    `responses` maps a prompt id prefix (such as "liability") to one answer
    or a list of answers given in turn.
    """

    def __init__(self, responses: dict[str, Any], name: str = "scripted-model"):
        self._responses = {key: list(value) if isinstance(value, list) else [value]
                           for key, value in responses.items()}
        self.name = name
        self.calls: list[dict[str, str]] = []

    async def complete_json(self, prompt_id: str, system: str, user: str) -> dict[str, Any]:
        self.calls.append({"prompt_id": prompt_id, "system": system, "user": user})
        agent = prompt_id.split("-")[0]
        queue = self._responses.get(agent)
        if not queue:
            raise ModelError(f"No scripted answer for {prompt_id}")
        answer = queue.pop(0) if len(queue) > 1 else queue[0]
        return json.loads(json.dumps(answer))  # return a copy


def parse_json_object(content: str) -> dict[str, Any]:
    """Parse the model text as one JSON object. Tolerates a ```json fence."""
    text = content.strip()
    if text.startswith("```"):
        text = text.strip("`")
        text = text.removeprefix("json").strip()
    value = json.loads(text)
    if not isinstance(value, dict):
        raise ValueError("expected a JSON object")
    return value


# ---------------------------------------------------------------- current client

_client: ModelClient | None = None


def set_model_client(client: ModelClient | None) -> None:
    """Choose the client agents use. Pass None to go back to the environment."""
    global _client
    _client = client


def get_model_client() -> ModelClient:
    global _client
    if _client is None:
        _client = OpenAICompatibleClient(ModelSettings.from_env())
    return _client
