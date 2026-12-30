"""The letters service: checks a letter while a person types it, and makes the PDF report of a case. It never sends anything."""

from datetime import datetime
from typing import Any

from fastapi import FastAPI, Response
from pydantic import BaseModel

import letters
import report
import watch

app = FastAPI(title="RecoverAI letters", docs_url=None, redoc_url=None)
watch.page(app)


class Letter(BaseModel):
    text: str
    kind: str
    amount_minor: int | None
    fault_pct: int | None
    documents: list[dict[str, Any]]
    attached: list[str]


class Report(BaseModel):
    case: dict[str, Any]
    insights: dict[str, Any]
    proposals: list[dict[str, Any]]
    valuation: dict[str, Any]
    extras: dict[str, Any]
    events: list[dict[str, Any]]
    documents: list[dict[str, Any]]
    people: dict[str, str]
    decisions: dict[str, str]
    now: datetime


@app.post("/check")
def check(body: Letter) -> dict[str, Any]:
    return letters.look(**dict(body))


@app.post("/report")
def make_report(body: Report) -> Response:
    return Response(bytes(report.build(**dict(body))), media_type="application/pdf")


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}
