"""Calls the other containers when the app runs in Docker (docker/docker-compose.yml). Without SERVICE_URL everything runs in this program.

An agent runs only in its own container: if it is stopped, the case waits and a person can press Try again later.
A helper (documents, letters, notifications) is only fixed code, so if one is stopped this program does its work."""

import asyncio
import base64
import logging
import os
import time
from collections.abc import Callable
from typing import Any

import httpx
from fastapi.encoders import jsonable_encoder

import guard
from documents.reader import UnsupportedDocumentType, read_pages as _read

AGENTS = {"detection": "find", "eligibility": "check", "liability": "prove", "valuation": "value", "negotiation": "ask", "payment": "collect"}
HELPERS = ("documents", "letters", "notifications")
AGENT_SECONDS = 280  # role D's workflow gives a step 5 minutes
REST = 10.0  # seconds before a helper that did not answer is asked again
log = logging.getLogger("recoverai.remote")
_down: dict[str, float] = {}


def on() -> bool:
    return bool(os.environ.get("SERVICE_URL"))


def _url(name: str) -> str:
    return os.environ["SERVICE_URL"].format(name=name)


def _number() -> dict[str, str]:
    """So the log of the other container has the same number."""
    return {"X-Request-ID": n} if (n := guard.REQUEST_ID.get()) else {}


async def _post(name: str, path: str, body: Any, seconds: float) -> httpx.Response:
    async with httpx.AsyncClient(timeout=httpx.Timeout(seconds, connect=4)) as client:
        return (await client.post(_url(name) + path, json=jsonable_encoder(body), headers=_number())).raise_for_status()


async def run_agent(agent: str, body: dict[str, Any]) -> dict[str, Any]:
    name = AGENTS[agent]
    for wait in (1, None):  # once more, because a container may just be starting. An agent stores nothing, so asking twice is safe.
        try:
            return (await _post(f"agent-{name}", "/run", body, AGENT_SECONDS)).json()
        except (httpx.ConnectError, httpx.ConnectTimeout):
            if wait:
                await asyncio.sleep(wait)
        except (httpx.HTTPError, ValueError) as e:
            log.warning("agent-%s: %s", name, type(e).__name__)
            break
    return {"case_id": body["data"]["case_id"], "agent": agent, "status": "blocked", "proposal": {}, "evidence": [],
            "conflicts": [f"blocked: The {name.capitalize()} agent failed: its service does not answer. Start it, then press Try again."],
            "versions": {"prompt": "none", "model": "none"}}


def _resting(name: str) -> bool:
    return time.monotonic() - _down.get(name, -REST) < REST


def _failed(name: str, e: Exception) -> None:
    _down[name] = time.monotonic()
    log.warning("The service %s does not answer (%s). This program does its work.", name, type(e).__name__)


async def helper(name: str, path: str, body: dict[str, Any], here: Callable[[], Any]) -> Any:
    if on() and not _resting(name):
        try:
            answer = await _post(name, path, body, 20)
            return answer.content if answer.headers["content-type"] == "application/pdf" else answer.json()
        except (httpx.HTTPError, ValueError) as e:
            _failed(name, e)
    return here()


def read_here(doc_id: str, data: bytes, content_type: str) -> list[dict[str, Any]]:
    return [p.model_dump() for p in _read(doc_id, data, content_type)]


def read_pages(doc_id: str, data: bytes, content_type: str) -> list[dict[str, Any]]:
    """Runs in a thread, because reading a scan takes a few seconds."""
    if on() and not _resting("documents"):
        try:
            answer = httpx.post(_url("documents") + "/read", timeout=httpx.Timeout(120, connect=4), headers=_number(),
                                json={"document_id": doc_id, "content_type": content_type, "data": base64.b64encode(data).decode()})
            if answer.status_code == 422:  # the service works, but this file cannot be read
                raise UnsupportedDocumentType(answer.json()["detail"])
            return answer.raise_for_status().json()
        except (httpx.HTTPError, ValueError) as e:
            if isinstance(e, UnsupportedDocumentType):
                raise
            _failed("documents", e)
    return read_here(doc_id, data, content_type)


async def status() -> list[dict[str, Any]]:
    """One line for each container, for the admin page."""
    async def ask(client: httpx.AsyncClient, name: str, title: str, without: str) -> dict[str, Any]:
        start = time.perf_counter()
        try:
            more = (await client.get(_url(name) + "/health")).raise_for_status().json().get("note", "")
            return {"name": title, "ok": True, "note": f"Runs in its own container ({name}). Answered in {round((time.perf_counter() - start) * 1000)} ms. {more}".strip()}
        except httpx.HTTPError:
            return {"name": title, "ok": False, "note": f"The container {name} does not answer. {without}"}
    if not on():
        return []
    async with httpx.AsyncClient(timeout=3) as client:
        return list(await asyncio.gather(
            *(ask(client, f"agent-{n}", f"{n.capitalize()} agent", "Its cases wait until it is started again.") for n in AGENTS.values()),
            *(ask(client, n, f"{n.capitalize()} service", "The API does its work.") for n in HELPERS)))


def tools() -> list[dict[str, str]]:
    """Pages for the people who look after the app. The ports are in docker/docker-compose.yml."""
    if not on():
        return [{"name": "Swagger", "url": "/docs", "about": "Every request of the API, to read and to try."}]
    return [{"name": "Swagger", "url": "/docs", "about": "Every request of the API, to read and to try."},
            {"name": "Grafana", "url": "http://localhost:3002", "about": "Charts of the requests, the agents, the AI and the cases."},
            {"name": "Prometheus", "url": "http://localhost:9092/alerts", "about": "Collects the numbers and shows the alerts."},
            {"name": "Temporal", "url": "http://localhost:8233", "about": "The step of every case."}]
