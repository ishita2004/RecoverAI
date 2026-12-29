"""The small services in their own programs, as in Docker. Every service must give the same answer as the code inside the API."""

import asyncio
import json
import os
import socket
import struct
import subprocess
import sys
import threading
import time
from datetime import UTC, datetime
from pathlib import Path

import httpx
import pytest
from fastapi.encoders import jsonable_encoder

import server
import notices
import remote

HERE = Path(__file__).parent


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.fixture(scope="module")
def ports():
    path = os.pathsep.join(str(p) for p in (HERE, server.ROOT, server.ROOT / "packages", server.ROOT / "apps/worker", server.ROOT / "apps/connectors"))
    env = {k: v for k, v in os.environ.items() if not k.startswith("MODEL_") and k != "SERVICE_URL"} | {"PYTHONPATH": path}
    found, programs = {}, []
    try:
        for name, app, agent in [*((f"agent-{n}", "agent", a) for a, n in remote.AGENTS.items()), *((h, h, "") for h in remote.HELPERS)]:
            found[name] = _free_port()
            programs.append(subprocess.Popen([sys.executable, "-m", "uvicorn", f"services.{app}:app", "--port", str(found[name]), "--log-level", "error"], cwd=HERE, env=env | {"AGENT": agent}))
        for port in found.values():
            for _ in range(200):
                try:
                    httpx.get(f"http://127.0.0.1:{port}/health", timeout=2).raise_for_status()
                    break
                except httpx.HTTPError:
                    time.sleep(0.15)
            else:
                pytest.fail("a service did not start")
        yield found
    finally:
        for p in programs:
            p.kill()
            p.wait()


@pytest.fixture
def docker(ports, monkeypatch):
    monkeypatch.setenv("SERVICE_URL", "http://{name}:8000")
    monkeypatch.setattr(remote, "_url", lambda name: f"http://127.0.0.1:{ports[name]}")
    monkeypatch.setattr(remote, "_down", {})
    return ports


def _stop(monkeypatch, name):
    known, nobody = remote._url, f"http://127.0.0.1:{_free_port()}"
    monkeypatch.setattr(remote, "_url", lambda n: nobody if n == name else known(n))


def test_every_agent_gives_the_same_answer_in_its_own_program(docker, monkeypatch):
    """Records what the six agents get while the API prepares its sample cases, then asks the services the same."""
    from fastapi.testclient import TestClient
    asked = []

    async def note(agent, data):
        sent = json.loads(json.dumps(jsonable_encoder(data)))
        answer = await server._agent_here(agent, data)
        asked.append((agent, sent, answer))
        return answer

    monkeypatch.setattr(server, "_run_agent", note)
    with TestClient(server.app):
        samples = dict(server.X.samples)
        day = server.X.samples_day
    seen = set()

    async def compare():
        for agent, data, answer in asked:
            if data["case_id"] in samples and (agent, data["task"]) not in seen:
                seen.add((agent, data["task"]))
                got = await remote.run_agent(agent, {"data": data, "prepared": True, "sample": {"id": data["case_id"], "day": day}, "answering": "", "refused": ()})
                assert got == jsonable_encoder(answer), (agent, data["case_id"])

    asyncio.run(compare())
    assert {a for a, _ in seen} == set(remote.AGENTS)


def test_a_stopped_agent_blocks_its_step_and_says_so(docker, monkeypatch):
    _stop(monkeypatch, "agent-prove")
    got = asyncio.run(remote.run_agent("liability", {"data": {"case_id": "C-1"}}))
    assert got["status"] == "blocked" and got["proposal"] == {}
    assert "Prove agent failed" in got["conflicts"][0] and server._what_was_wrong(got["conflicts"]) == []


def test_helpers_give_the_same_answer_and_the_api_does_the_work_when_one_is_stopped(docker, monkeypatch):
    class Asha:
        id = "U-1"

    now = datetime.now(UTC)
    rows = [{"file": {"case": {"id": "C-1", "owner_id": "U-1", "stage": "closed", "recovered_minor": 9000000}, "proposals": []}, "name": "Sample", "step": None, "limit": None, "closed_at": now.isoformat()}]
    here = notices.build(Asha, rows, [], now)
    body = {"user_id": "U-1", "rows": rows, "read": [], "now": now}
    nobody_here = lambda: pytest.fail("the service did not answer")  # noqa: E731
    assert asyncio.run(remote.helper("notifications", "/build", body, nobody_here)) == here and here
    letter = {"text": "We ask for [Your Name].", "kind": "demand", "amount_minor": 100, "fault_pct": 100, "documents": [], "attached": []}
    import letters
    assert asyncio.run(remote.helper("letters", "/check", letter, nobody_here)) == letters.look(**letter)
    text = b"First page\fSecond page"
    assert remote.read_pages("D-1", text, "text/plain") == remote.read_here("D-1", text, "text/plain")
    with pytest.raises(remote.UnsupportedDocumentType):
        remote.read_pages("D-1", b"x", "application/zip")
    assert remote._down == {}  # a file that cannot be read is not a broken service
    for name in remote.HELPERS:
        _stop(monkeypatch, name)
    assert asyncio.run(remote.helper("notifications", "/build", body, lambda: here)) == here
    assert remote.read_pages("D-1", text, "text/plain") == remote.read_here("D-1", text, "text/plain")
    start = time.monotonic()
    asyncio.run(remote.helper("notifications", "/build", body, lambda: here))
    assert time.monotonic() - start < 0.5  # it is not asked again at once


def test_the_admin_page_sees_each_container(docker, monkeypatch):
    _stop(monkeypatch, "agent-ask")
    rows = {r["name"]: r for r in asyncio.run(remote.status())}
    assert len(rows) == 9 and [n for n, r in rows.items() if not r["ok"]] == ["Ask agent"]
    monkeypatch.delenv("SERVICE_URL")
    assert asyncio.run(remote.status()) == []


def test_the_report_is_a_pdf(docker, monkeypatch):
    from fastapi.testclient import TestClient
    with TestClient(server.app) as client:
        got = client.get("/cases/C-1038/report", headers={"Authorization": "Bearer mock-U-1"})
    assert got.status_code == 200 and got.content.startswith(b"%PDF") and remote._down == {}


def test_a_broken_connection_does_not_stop_the_api():
    """On Windows the usual loop of Python closes its door after one connection that breaks at a bad moment."""
    port = _free_port()
    code = f"import uvicorn, server, services.documents as d; uvicorn.run(d.app, host='127.0.0.1', port={port}, log_level='critical', loop=server.EVENT_LOOP)"
    program = subprocess.Popen([sys.executable, "-c", code], cwd=HERE, env={k: v for k, v in os.environ.items() if not k.startswith("MODEL_")})

    def answers() -> bool:
        try:
            return httpx.get(f"http://127.0.0.1:{port}/health", timeout=3).status_code == 200
        except httpx.HTTPError:
            return False

    def break_some() -> None:
        for _ in range(1200):
            with socket.socket() as s:
                s.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, struct.pack("hh" if sys.platform == "win32" else "ii", 1, 0))
                try:
                    s.connect(("127.0.0.1", port))
                except OSError as e:
                    refused.append(e)
                    return

    refused: list[OSError] = []
    try:
        assert any(answers() or time.sleep(0.2) for _ in range(150))
        threads = [threading.Thread(target=break_some) for _ in range(6)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        assert refused == [] and answers()
    finally:
        program.kill()
        program.wait()


def test_every_program_of_the_api_goes_into_the_docker_image():
    """`data*` keeps saved cases out of the image, and once it also kept database.py out."""
    from fnmatch import fnmatch
    from pathlib import Path
    here, folder = Path(__file__).parent, "apps/web/local-api/"
    rules = [r.strip() for r in (here.parent / "docker/api.Dockerfile.dockerignore").read_text(encoding="utf-8").splitlines() if r.strip().lstrip("!").startswith(folder)]

    def goes_in(name):
        found = [r for r in rules if fnmatch(folder + name, r.lstrip("!"))]
        return not found or found[-1].startswith("!")
    assert [p.name for p in here.glob("*.py") if not p.name.startswith("test_") and not goes_in(p.name)] == []
    assert not goes_in("data") and not goes_in("data-old-1") and not goes_in("test_server.py")
