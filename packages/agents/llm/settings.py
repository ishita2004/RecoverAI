"""Settings for the model connection, read from environment variables.

The API key is never logged or put in prompts.

| Variable | Default | Meaning |
|---|---|---|
| MODEL_BASE_URL | (none) | e.g. https://<provider>/v1, or for Azure OpenAI https://<resource>.openai.azure.com/openai/v1 |
| MODEL_API_KEY | (none) | key for MODEL_AUTH=bearer or api-key |
| MODEL_NAME | configured-model | model name (Azure: the deployment name) |
| MODEL_AUTH | bearer | bearer: "Authorization: Bearer <key>"; api-key: "api-key: <key>" (Azure keys); entra: Microsoft Entra ID token, no key |
| MODEL_API_VERSION | (none) | added as ?api-version=... (older Azure deployment URLs need it) |
| MODEL_RESPONSE_FORMAT | json_schema | json_schema: strict answer format; json_object: any JSON (for providers without schema support) |
| MODEL_TIMEOUT_SECONDS | 60 | per request |
| MODEL_TEMPERATURE | 0 | sampling temperature; "none" leaves it out (reasoning models such as GPT-5 reject it) |
| MODEL_HTTP_RETRIES | 3 | extra tries when the provider is busy (429) or down (5xx) |
| AGENT_MAX_ATTEMPTS | 2 | tries per agent run when the answer is refused |
"""

import os
from dataclasses import dataclass, field

AUTH_MODES = ("bearer", "api-key", "entra")
RESPONSE_FORMATS = ("json_schema", "json_object")


@dataclass(frozen=True)
class ModelSettings:
    base_url: str | None
    model_name: str = "configured-model"
    api_key: str | None = field(default=None, repr=False)
    timeout_seconds: float = 60
    max_attempts: int = 2
    auth: str = "bearer"
    api_version: str | None = None
    response_format: str = "json_schema"
    http_retries: int = 3
    temperature: float | None = 0

    def __post_init__(self) -> None:
        if self.auth not in AUTH_MODES:
            raise ValueError(f"MODEL_AUTH must be one of {AUTH_MODES}")
        if self.response_format not in RESPONSE_FORMATS:
            raise ValueError(f"MODEL_RESPONSE_FORMAT must be one of {RESPONSE_FORMATS}")

    @classmethod
    def from_env(cls) -> "ModelSettings":
        env = os.environ.get
        return cls(
            base_url=env("MODEL_BASE_URL") or None,
            model_name=env("MODEL_NAME") or "configured-model",
            api_key=env("MODEL_API_KEY") or None,
            timeout_seconds=float(env("MODEL_TIMEOUT_SECONDS", "60")),
            max_attempts=int(env("AGENT_MAX_ATTEMPTS", "2")),
            auth=(env("MODEL_AUTH") or "bearer").lower(),
            api_version=env("MODEL_API_VERSION") or None,
            response_format=(env("MODEL_RESPONSE_FORMAT") or "json_schema").lower(),
            http_retries=int(env("MODEL_HTTP_RETRIES", "3")),
            temperature=_temperature(env("MODEL_TEMPERATURE", "0")),
        )


def _temperature(value: str) -> float | None:
    """'none' or empty leaves temperature out of the request."""
    value = value.strip().lower()
    return None if value in ("", "none", "default") else float(value)
