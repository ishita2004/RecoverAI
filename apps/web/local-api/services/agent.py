"""One agent in its own container. AGENT says which one: detection, eligibility, liability, valuation, negotiation or payment.

It gets one case, runs role C's agent with all its checks, and gives the suggestion back. It stores nothing, never calls
another agent and cannot approve or send anything: that stays with the workflow and a person."""

import contextvars
import logging
import os
import socket
import time
from datetime import date
from functools import lru_cache
from typing import Any

AGENT = os.environ["AGENT"]
os.environ["REAL_AGENTS"] = AGENT  # read by worker.settings

from agents.llm import set_model_client  # noqa: E402
from fastapi import FastAPI, Header  # noqa: E402
from pydantic import BaseModel  # noqa: E402
from worker import agent_calls  # noqa: E402

import agent_model  # noqa: E402
import finder  # noqa: E402
import guard  # noqa: E402
import sample_cases  # noqa: E402
import team_fixes  # noqa: E402
import watch  # noqa: E402
from model import ConnectedModel  # noqa: E402

logging.basicConfig(level=logging.WARNING)
log = logging.getLogger(f"recoverai.{AGENT}")
log.setLevel(logging.INFO)


class Sample(BaseModel):
    """A case with prepared answers: a sample case (id), or a closed claim that the search found (claim_id, documents)."""
    day: date
    id: str = ""
    claim_id: str = ""
    documents: dict[str, str] = {}


class Run(BaseModel):
    data: dict[str, Any]
    prepared: bool
    sample: Sample | None = None
    answering: str = ""
    refused: tuple[str, ...] = ()


_run: contextvars.ContextVar[Run] = contextvars.ContextVar("run")


@lru_cache(maxsize=2)
def _samples(day: date) -> dict[str, sample_cases.Sample]:
    return {s.id: s for s in sample_cases.all_cases(day)}


@lru_cache(maxsize=2)
def _claims(day: date) -> dict[str, finder.OldClaim]:
    return {c.id: c for c in finder.claims(day)}


def _sample_of(case_id: str) -> sample_cases.Sample | None:
    if not (s := _run.get().sample):
        return None
    return finder.prepared(_claims(s.day)[s.claim_id], case_id, s.documents) if s.claim_id else _samples(s.day).get(s.id)


team_fixes.apply()  # the same small fixes as in the API
set_model_client(agent_model.ModelForCase(_sample_of, lambda _: _run.get().prepared, ConnectedModel() if os.environ.get("MODEL_BASE_URL") else None))
app = FastAPI(title=f"RecoverAI agent: {AGENT}", docs_url=None, redoc_url=None)
watch.page(app)


@app.post("/run")
async def run(body: Run, x_request_id: str = Header("")) -> dict[str, Any]:
    start = time.perf_counter()
    _run.set(body)
    agent_model._current_case.set(body.data["case_id"])
    agent_model._answering.set(body.answering)
    agent_model._refused.set(body.refused)
    output = await agent_calls.run_agent(AGENT, body.data)
    log.info("%s: %s in %.1f s, request %s", body.data["case_id"], output["status"], time.perf_counter() - start, guard.known(x_request_id) or "unknown")
    return output


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok", "agent": AGENT, "container": socket.gethostname()}
