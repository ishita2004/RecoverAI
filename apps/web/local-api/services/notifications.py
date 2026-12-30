"""The notification service: which cases need this person. The rules are in ../notices.py."""

from datetime import datetime
from types import SimpleNamespace
from typing import Any

from fastapi import FastAPI
from pydantic import BaseModel

import notices
import watch

app = FastAPI(title="RecoverAI notifications", docs_url=None, redoc_url=None)
watch.page(app)


class Ask(BaseModel):
    user_id: str
    rows: list[dict[str, Any]]
    read: list[str]
    now: datetime


@app.post("/build")
def build(ask: Ask) -> list[dict[str, Any]]:
    return notices.build(SimpleNamespace(id=ask.user_id), ask.rows, ask.read, ask.now)


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}
