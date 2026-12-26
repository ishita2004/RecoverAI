"""Connection to the language model.

We talk to any server that offers an OpenAI-compatible `/chat/completions`
endpoint, so the code stays cloud-neutral: point MODEL_BASE_URL at the chosen
provider, at Azure OpenAI, or at a local gateway. See settings.py.

The model only ever returns a JSON draft. It has no tools, so text in a
document cannot make it take an action.
"""

import asyncio
import json
import logging
import time
from collections.abc import Awaitable, Callable
from typing import Any, Protocol

import httpx

from .settings import ModelSettings

log = logging.getLogger("recoverai.agents.llm")

ENTRA_SCOPE = "https://cognitiveservices.azure.com/.default"
_RETRY_STATUSES = {429, 500, 502, 503, 504}
_MAX_WAIT_SECONDS = 30.0


class ModelError(RuntimeError):
    """The model could not be reached or did not return a JSON object."""


class ModelNotConfigured(ModelError):
    pass


class ModelClient(Protocol):
    name: str

    async def complete_json(self, prompt_id: str, system: str, user: str,
                            schema: dict[str, Any] | None = None) -> dict[str, Any]:
        """Return the model's answer as a JSON object, following `schema` when given."""
        ...


class OpenAICompatibleClient:
    def __init__(self, settings: ModelSettings, transport: httpx.AsyncBaseTransport | None = None,
                 sleep: Callable[[float], Awaitable[None]] = asyncio.sleep):
        if not settings.base_url:
            raise ModelNotConfigured("MODEL_BASE_URL is not set")
        if settings.auth in ("bearer", "api-key") and not settings.api_key:
            log.warning("MODEL_API_KEY is not set; requests are sent without a key")
        self._settings = settings
        self._transport = transport
        self._sleep = sleep
        self._entra = _EntraToken() if settings.auth == "entra" else None
        self.name = settings.model_name

    async def complete_json(self, prompt_id: str, system: str, user: str,
                            schema: dict[str, Any] | None = None) -> dict[str, Any]:
        body = {
            "model": self._settings.model_name,
            "response_format": self._response_format(prompt_id, schema),
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
        }
        if self._settings.temperature is not None:
            body["temperature"] = self._settings.temperature
        response = await self._post(body)
        try:
            content = response.json()["choices"][0]["message"]["content"]
            return parse_json_object(content)
        except (KeyError, IndexError, TypeError, ValueError) as exc:
            raise ModelError(f"Model returned an unexpected answer: {exc}") from None

    def _response_format(self, prompt_id: str, schema: dict[str, Any] | None) -> dict[str, Any]:
        if schema is None or self._settings.response_format == "json_object":
            return {"type": "json_object"}
        name = prompt_id.replace(".", "_")
        return {"type": "json_schema", "json_schema": {"name": name, "schema": schema, "strict": True}}

    async def _headers(self) -> dict[str, str]:
        headers = {"Content-Type": "application/json"}
        if self._entra:
            headers["Authorization"] = f"Bearer {await self._entra.get()}"
        elif self._settings.api_key and self._settings.auth == "api-key":
            headers["api-key"] = self._settings.api_key
        elif self._settings.api_key:
            headers["Authorization"] = f"Bearer {self._settings.api_key}"
        return headers

    async def _post(self, body: dict[str, Any]) -> httpx.Response:
        url = self._settings.base_url.rstrip("/") + "/chat/completions"
        params = {"api-version": self._settings.api_version} if self._settings.api_version else None
        tries = self._settings.http_retries + 1

        async with httpx.AsyncClient(timeout=self._settings.timeout_seconds,
                                     transport=self._transport) as client:
            for attempt in range(1, tries + 1):
                problem, wait = None, None
                try:
                    response = await client.post(url, headers=await self._headers(),
                                                 params=params, json=body)
                    if response.status_code not in _RETRY_STATUSES:
                        if response.is_error:
                            # Do not include headers or body: they may hold the key or case data.
                            raise ModelError(f"Model request refused: HTTP {response.status_code}")
                        return response
                    problem = f"HTTP {response.status_code}"
                    wait = _retry_after(response)
                except (httpx.TimeoutException, httpx.TransportError) as exc:
                    problem = type(exc).__name__

                if attempt == tries:
                    raise ModelError(f"Model request failed after {tries} tries: {problem}")
                wait = wait if wait is not None else min(2 ** (attempt - 1), _MAX_WAIT_SECONDS)
                log.warning("model busy or unreachable (%s); waiting %.1fs, try %d of %d",
                            problem, wait, attempt + 1, tries)
                await self._sleep(wait)
        raise ModelError("unreachable")  # pragma: no cover


def _retry_after(response: httpx.Response) -> float | None:
    """Seconds to wait, from the provider's Retry-After header, capped."""
    for header in ("retry-after-ms", "retry-after"):
        value = response.headers.get(header)
        if value:
            try:
                seconds = float(value) / (1000 if header.endswith("ms") else 1)
                return max(0.0, min(seconds, _MAX_WAIT_SECONDS))
            except ValueError:
                return None
    return None


class _EntraToken:
    """A Microsoft Entra ID token for Azure OpenAI, refreshed before it expires.

    Needs the optional 'azure-identity' package. Uses DefaultAzureCredential, so
    it works with a managed identity in Azure and with `az login` locally.
    """

    def __init__(self) -> None:
        try:
            from azure.identity.aio import DefaultAzureCredential
        except ImportError as exc:
            raise ModelNotConfigured("MODEL_AUTH=entra needs the 'azure-identity' package") from exc
        self._credential = DefaultAzureCredential()
        self._token: str | None = None
        self._expires_on = 0.0

    async def get(self) -> str:
        if self._token is None or time.time() > self._expires_on - 300:
            try:
                token = await self._credential.get_token(ENTRA_SCOPE)
            except Exception as exc:
                raise ModelError(f"Could not get an Entra ID token: {type(exc).__name__}") from None
            self._token, self._expires_on = token.token, float(token.expires_on)
        return self._token


class ScriptedModelClient:
    """Returns prepared answers. Used in tests, evals and the offline demo.

    `responses` maps a prompt id prefix (such as "liability") to one answer
    or a list of answers given in turn.
    """

    def __init__(self, responses: dict[str, Any], name: str = "scripted-model"):
        self._responses = {key: list(value) if isinstance(value, list) else [value]
                           for key, value in responses.items()}
        self.name = name
        self.calls: list[dict[str, Any]] = []

    async def complete_json(self, prompt_id: str, system: str, user: str,
                            schema: dict[str, Any] | None = None) -> dict[str, Any]:
        self.calls.append({"prompt_id": prompt_id, "system": system, "user": user, "schema": schema})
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
