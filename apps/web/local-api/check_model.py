"""Checks the AI model settings in .env with one very small request. Never prints the key."""

import asyncio
import os

import server  # noqa: F401  (finds the packages and loads .env)
from agents.llm import ModelError
from model import ConnectedModel

missing = [k for k in ("MODEL_BASE_URL", "MODEL_API_KEY", "MODEL_NAME") if not os.environ.get(k)]
if missing:
    print("Not ready. Please fill in:", ", ".join(missing))
    raise SystemExit(1)
try:
    answer = asyncio.run(ConnectedModel().complete_json("check", 'Answer with one JSON object only.', 'Return {"ok": true} as JSON.'))
    print("The AI model works." if answer.get("ok") is True else "The AI model answered, but not as asked. Try another model.")
except ModelError as e:
    print("It does not work yet:", e)
    raise SystemExit(1) from None
