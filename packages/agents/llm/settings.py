"""Settings for the model connection, read from environment variables.

The API key is never logged or put in prompts.
"""

import os
from dataclasses import dataclass, field


@dataclass(frozen=True)
class ModelSettings:
    base_url: str | None
    model_name: str
    api_key: str | None = field(repr=False)
    timeout_seconds: float
    max_attempts: int

    @classmethod
    def from_env(cls) -> "ModelSettings":
        return cls(
            base_url=os.environ.get("MODEL_BASE_URL") or None,
            model_name=os.environ.get("MODEL_NAME") or "configured-model",
            api_key=os.environ.get("MODEL_API_KEY") or None,
            timeout_seconds=float(os.environ.get("MODEL_TIMEOUT_SECONDS", "60")),
            max_attempts=int(os.environ.get("AGENT_MAX_ATTEMPTS", "2")),
        )
