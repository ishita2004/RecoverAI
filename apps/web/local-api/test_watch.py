"""The numbers for Prometheus, and the Swagger page."""

import asyncio
import json
import re
import time
from pathlib import Path

import pytest

import guard
import model
import server
import watch
from test_server import as_user, get
from test_with_model import client, normal  # noqa: F401

ROOT = Path(__file__).resolve().parents[3]


def value(text: str, line: str) -> float:
    found = re.search(rf"^{re.escape(line)} (\S+)$", text, re.M)
    return float(found[1]) if found else 0.0


def test_numbers_of_the_requests_and_cases(client):  # noqa: F811
    line = 'recoverai_requests_total{method="GET",route="/cases/{case_id}",status="200"}'
    before = value(client.get("/metrics").text, line)
    get(client, "/cases/C-1038")
    text = client.get("/metrics").text
    assert value(text, line) == before + 1
    for _ in range(40):  # an agent may still be working on a sample case, so both sides are read until nothing moves
        text, cases, totals = client.get("/metrics").text, get(client, "/cases")["items"], get(client, "/metrics/portfolio")
        waiting = sum(p["status"] == "pending" for c in cases for p in get(client, f"/cases/{c['id']}/proposals")["items"])
        if value(text, "recoverai_waiting_decisions") == waiting:
            break
        time.sleep(.25)
    assert value(text, "recoverai_waiting_decisions") == waiting > 0
    assert sum(float(n) for n in re.findall(r"^recoverai_cases\{[^}]*\} (\S+)$", text, re.M)) == len(cases)
    assert value(text, 'recoverai_money_rupees{kind="recovered"}') == totals["recovered_minor"] / 100


def test_numbers_hold_no_names_cases_or_papers(client):  # noqa: F811
    get(client, "/cases/C-1038")
    text = client.get("/metrics").text
    assert not re.search(r"C-\d{4}|CL-\d{4}|D-\d+|U-\d|@", text)
    assert all(u.name not in text for u in server.USERS.values())
    assert 'agent="liability"' in text and "connectors_actions_total" in text  # role D's numbers too


def test_only_the_api_tells_about_cases_and_the_ai_model(client, monkeypatch):  # noqa: F811
    monkeypatch.setattr(server, "MODEL_CONNECTED", False)
    assert "recoverai_model_up NaN" in client.get("/metrics").text  # none is set, so there is nothing to warn about
    monkeypatch.setattr(server, "MODEL_CONNECTED", True)
    for answers in (True, False):
        monkeypatch.setattr(server, "_model_answers", lambda a=answers: a)
        assert value(client.get("/metrics").text, "recoverai_model_up") == answers
    small = watch.answer().body.decode()  # what the other containers show
    assert "recoverai_model_up" not in small and "recoverai_waiting_decisions" not in small and "recoverai_model_calls_total" in small


def test_prometheus_is_not_counted_as_a_visitor(client):  # noqa: F811
    client.get("/metrics")
    seen = len(guard._times)
    client.get("/metrics")
    assert len(guard._times) == seen and 'route="/metrics"' not in client.get("/metrics").text


@pytest.mark.parametrize(("status", "body", "result"), [(200, {"choices": [{"message": {"content": '{"a": 1}'}}], "usage": {"prompt_tokens": 70, "completion_tokens": 8}}, "ok"), (401, {}, "failed")])
def test_ai_calls_and_tokens(monkeypatch, status, body, result):
    class Service:
        def __init__(self, **_): ...
        async def __aenter__(self): return self
        async def __aexit__(self, *_): ...
        async def post(self, *_, **__): return model.httpx.Response(status, json=body)
    monkeypatch.setenv("MODEL_BASE_URL", "http://model.test/v1")
    monkeypatch.setenv("MODEL_NAME", "m")
    monkeypatch.setenv("MODEL_API_KEY", "not-a-key")
    monkeypatch.setattr(model.httpx, "AsyncClient", Service, raising=True)
    monkeypatch.setattr(model, "OpenAICompatibleClient", lambda settings, transport: Asks(transport))

    class Asks:
        def __init__(self, transport): self.transport = transport

        async def complete_json(self, *_):
            request = model.httpx.Request("POST", "http://model.test/v1", json={}, extensions={"timeout": {"connect": 1, "read": 1, "write": 1, "pool": 1}})
            answer = await self.transport.handle_async_request(request)
            if answer.status_code != 200:
                raise model.ModelError("no")
            return json.loads(answer.json()["choices"][0]["message"]["content"])
    text = lambda: watch.answer().body.decode()  # noqa: E731
    calls, tokens = f'recoverai_model_calls_total{{result="{result}"}}', 'recoverai_model_tokens_total{kind="in"}'
    before = value(text(), calls), value(text(), tokens)
    try:
        asyncio.run(model.ConnectedModel().complete_json("p", "s", "u"))
    except model.ModelError:
        pass
    assert value(text(), calls) == before[0] + 1 and value(text(), tokens) == before[1] + (70 if result == "ok" else 0)


def test_swagger_page(client, monkeypatch):  # noqa: F811
    assert "url: '/openapi.json'" in client.get("/docs").text
    monkeypatch.setattr(server, "API_PATH", "/api")
    assert "url: '/api/openapi.json'" in client.get("/docs").text
    seen = client.get("/openapi.json").json()
    assert seen["info"]["title"] == "RecoverAI API" and "/metrics" not in seen["paths"]
    parts = {t["name"] for t in seen["tags"]}
    assert all(m["tags"][0] in parts for p in seen["paths"].values() for m in p.values())
    assert seen["paths"]["/cases"]["get"]["security"] == [{"HTTPBearer": []}] and "security" not in seen["paths"]["/login"]["get"]


def test_tools_are_only_for_the_admin_page(client):  # noqa: F811
    assert [t["name"] for t in client.get("/admin/overview", headers=as_user(6)).json()["tools"]] == ["Swagger"]
    assert client.get("/admin/overview", headers=as_user(1)).status_code == 403


def test_every_chart_uses_numbers_that_exist():
    text = watch.answer_of_the_api().body.decode() + "\nup\nALERTS\n"
    names = set(re.findall(r"^(\w+)", text, re.M)) | set(re.findall(r"^# TYPE (\w+)", text, re.M))
    board = json.loads((ROOT / "infra/monitoring/grafana/dashboards/recoverai-app.json").read_text("utf-8"))
    asked = [t["expr"] for p in board["panels"] for t in p.get("targets", [])]
    asked += re.findall(r"expr: (.+)", (ROOT / "infra/monitoring/alerts.yml").read_text("utf-8"))
    used = {n for e in asked for n in re.findall(r"\b(?:recoverai_\w+|up|ALERTS)\b", e)}
    assert len(asked) > 18 and used <= names | {n.removesuffix("_total") for n in names}
