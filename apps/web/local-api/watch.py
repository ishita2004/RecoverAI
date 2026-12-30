"""The numbers for Prometheus, at /metrics in every container of ours. PROPOSED by role A.

Only counts, times and totals. Never a name, a case number, a question or the text of a paper.
Role D's own numbers (worker_..., connectors_...) come out here too, because the workflow steps and the sending run in the same program."""

import math
from typing import Any

from fastapi import FastAPI, Response
from prometheus_client import CONTENT_TYPE_LATEST, CollectorRegistry, Counter, Gauge, Histogram, generate_latest

AGENTS = ("detection", "eligibility", "liability", "valuation", "negotiation", "payment")

REQUESTS = Counter("recoverai_requests_total", "Requests to the API", ["method", "route", "status"])
REQUEST_SECONDS = Histogram("recoverai_request_seconds", "How long the API took to answer", buckets=(.025, .05, .1, .25, .5, 1, 2, 5, 10, 30, 60))
AGENT_SECONDS = Histogram("recoverai_agent_seconds", "How long one agent worked on one case", ["agent"], buckets=(1, 2, 5, 10, 20, 30, 60, 120, 300))
MODEL_CALLS = Counter("recoverai_model_calls_total", "Questions to the AI model", ["result"])
MODEL_SECONDS = Histogram("recoverai_model_seconds", "How long the AI model took to answer", buckets=(.5, 1, 2, 5, 10, 20, 30, 60, 120))
MODEL_TOKENS = Counter("recoverai_model_tokens_total", "Tokens, the unit that the AI model is paid by", ["kind"])

# Only the API knows these. In a register of their own, because the small services would show them as 0.
_CASES = CollectorRegistry()
MODEL_UP = Gauge("recoverai_model_up", "1 if the AI model answers, 0 if not, NaN if none is set", registry=_CASES)
CASES = Gauge("recoverai_cases", "Cases by stage", ["stage"], registry=_CASES)
WAITING = Gauge("recoverai_waiting_decisions", "Suggestions that wait for a person", registry=_CASES)
MONEY = Gauge("recoverai_money_rupees", "Money of all cases", ["kind"], registry=_CASES)

# A number that starts at 0 shows its first step too. Without this, Prometheus misses the first run of an agent.
for _name in AGENTS:
    AGENT_SECONDS.labels(_name)
for _result in ("ok", "failed"):
    MODEL_CALLS.labels(_result)
for _kind in ("in", "out"):
    MODEL_TOKENS.labels(_kind)


def request(method: str, route: str, status: int, ms: float) -> None:
    REQUESTS.labels(method, route, str(status)).inc()
    REQUEST_SECONDS.observe(ms / 1000)


def model(ok: bool, seconds: float, usage: Any) -> None:
    MODEL_CALLS.labels("ok" if ok else "failed").inc()
    MODEL_SECONDS.observe(seconds)
    for kind, field in (("in", "prompt_tokens"), ("out", "completion_tokens")):
        if isinstance(usage, dict) and isinstance(n := usage.get(field), int) and n > 0:
            MODEL_TOKENS.labels(kind).inc(n)


def cases(stages: list[str], waiting: int, recovered_minor: int, open_minor: int, model_up: bool | None) -> None:
    CASES.clear()
    for stage in stages:
        CASES.labels(stage).inc()
    WAITING.set(waiting)
    MONEY.labels("recovered").set(recovered_minor / 100)
    MONEY.labels("open").set(open_minor / 100)
    MODEL_UP.set(math.nan if model_up is None else model_up)


def answer() -> Response:
    return Response(generate_latest(), media_type=CONTENT_TYPE_LATEST)


def answer_of_the_api() -> Response:
    return Response(generate_latest() + generate_latest(_CASES), media_type=CONTENT_TYPE_LATEST)


def page(app: FastAPI) -> None:
    """For the small services. server.py has its own page, because it adds the numbers of the cases."""
    app.add_api_route("/metrics", answer, include_in_schema=False)
