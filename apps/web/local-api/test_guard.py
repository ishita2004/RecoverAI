"""The tracking number, the limits and the errors nobody expected."""

import json
import logging

import pytest

import guard
import server
from test_server import as_user, decide, get, pending
from test_with_model import add, client, new_case, normal  # noqa: F401

SECRET = "the van of Mr. Secret"


@pytest.fixture()
def lines():
    seen: list[dict] = []

    class Keep(logging.Handler):
        def emit(self, record):
            seen.append(json.loads(record.getMessage()))
    keep, level = Keep(), guard.log.level
    guard._times.clear()
    guard.log.addHandler(keep)
    guard.log.setLevel(logging.INFO)
    yield seen
    guard.log.removeHandler(keep)
    guard.log.setLevel(level)
    guard.limits = guard.Limits()
    guard._times.clear()


def test_every_answer_has_its_own_number(client):  # noqa: F811
    a, b = (client.get("/cases", headers=as_user(1)).headers["x-request-id"] for _ in range(2))
    assert guard.known(a) and guard.known(b) and a != b
    assert guard.known(client.get("/cases").headers["x-request-id"])  # also an answer that says no
    mine = "R-0123456789"
    assert client.get("/cases", headers=as_user(1) | {"X-Request-ID": mine}).headers["x-request-id"] == mine
    assert client.get("/cases", headers=as_user(1) | {"X-Request-ID": 'x","user":"U-6'}).headers["x-request-id"] != 'x","user":"U-6'


def test_an_unexpected_error_shows_a_number_and_no_details(client, monkeypatch, lines):  # noqa: F811
    def broken(*_):
        raise RuntimeError(f"no database: {SECRET}")
    monkeypatch.setattr(server.desk, "papers", broken)
    r = client.get("/cases/C-1038/papers", headers=as_user(1))
    number = r.headers["x-request-id"]
    assert r.status_code == 500 and r.json()["error"]["code"] == "server_error" and number in r.json()["error"]["message"]
    assert SECRET not in r.text and "Traceback" not in r.text and "RuntimeError" not in r.text
    line = next(x for x in lines if x["request_id"] == number)
    assert (line["status"], line["error"], line["user"], line["route"]) == (500, "RuntimeError", "U-1", "/cases/{case_id}/papers") and "test_guard.py" in line["place"]
    assert SECRET not in json.dumps(lines) and guard.summary()["errors"] == 1
    monkeypatch.undo()
    assert client.get("/cases/C-1038/papers", headers=as_user(1)).status_code == 200  # the app goes on


def test_too_many_requests_are_refused_for_that_person_and_work_only(client, monkeypatch, lines):  # noqa: F811
    ask = lambda user: client.post("/assistant/ask", headers=as_user(user), json={"question": f"What about {SECRET}?"})  # noqa: E731
    most = next(n for name, n, *_ in guard.LIMITS if name == "AI")
    assert all(ask(1).status_code != 429 for _ in range(most + 3))  # off in the tests, on when the app runs
    guard.limits.on = True
    assert all(ask(1).status_code != 429 for _ in range(most))
    r = ask(1)
    assert r.status_code == 429 and 1 <= int(r.headers["retry-after"]) <= 60 and r.json()["error"]["code"] == "too_many_requests"
    assert ask(2).status_code != 429 and client.get("/cases", headers=as_user(1)).status_code == 200
    now = guard.time.monotonic()
    monkeypatch.setattr(guard.time, "monotonic", lambda: now + 61)
    assert ask(1).status_code != 429  # a minute later it works again
    text = json.dumps(lines)
    assert SECRET not in text and "mock-U" not in text and any(x.get("limit") == "AI" for x in lines)


def test_normal_work_never_reaches_the_limit(client):  # noqa: F811
    guard.limits.on = True
    try:
        for _ in range(60):  # one minute with an open case, which asks again every second
            for path in ("", "/proposals", "/events", "/activity", "/insights", "/next"):
                assert client.get(f"/cases/C-1038{path}", headers=as_user(1)).status_code == 200
    finally:
        guard.limits = guard.Limits()


def test_one_click_can_be_followed_to_the_agents(client, lines):  # noqa: F811
    case = new_case(client, "CL-LOG-1")
    add(client, case, "a.txt", b"Police report (demo)\nThe van driver failed to stop at the light.", "text/plain", "police_report")
    split = pending(client, "fault_split", case)
    added = next(x for x in lines if x.get("route") == "/cases/{case_id}/documents")
    assert [x["agent"] for x in lines if x["event"] == "agent" and x["request_id"] == added["request_id"]] == ["detection", "eligibility", "liability"]
    r = decide(client, split)
    pending(client, "demand_issue", case)
    assert [x["agent"] for x in lines if x["event"] == "agent" and x["request_id"] == r.headers["x-request-id"]] == ["valuation", "negotiation"]
    assert get(client, f"/cases/{case}")["stage"] == "demand"
