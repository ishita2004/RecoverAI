"""The notification service: who is told what, and when it goes away."""

import time
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import notices
import server
from test_server import as_user, client, decide, pending  # noqa: F401  (client is a fixture)

NOW = datetime(2026, 12, 28, 10, tzinfo=UTC)
ASHA = SimpleNamespace(id="U-1", name="Asha", role="specialist")


def row(stage="value", limit=None, closed=None, step=None, proposals=(), owner="U-1"):
    return {"file": {"case": {"id": "C-1", "stage": stage, "owner_id": owner, "recovered_minor": 100000}, "proposals": list(proposals)}, "name": "Sample Ltd", "step": step, "limit": limit, "closed_at": closed}


def kinds(*rows, user=ASHA, read=()):
    return [(n["kind"], n["id"], n["read"]) for n in notices.build(user, list(rows), list(read), NOW)]


def test_reminders_come_90_30_and_7_days_before_the_limit():
    day = lambda n: (NOW.date() + timedelta(days=n)).isoformat()  # noqa: E731
    assert kinds(row(limit=day(91))) == []
    assert [kinds(row(limit=day(n)))[0][1] for n in (90, 31, 30, 8, 7, 0)] == ["limit-C-1-90", "limit-C-1-90", "limit-C-1-30", "limit-C-1-30", "limit-C-1-7", "limit-C-1-7"]
    assert kinds(row(limit=day(-1))) == [] and kinds(row(limit=day(5), owner="U-2")) == []            # too late, or not my case
    assert kinds(row(limit=day(25)), read=["limit-C-1-90"]) == [("limit", "limit-C-1-30", False)]     # the next reminder is new again


def test_finished_and_stuck_cases():
    at = (NOW - timedelta(days=2)).isoformat()
    assert kinds(row("closed", closed=at)) == [("closed", "closed-C-1", False)] and kinds(row("closed", closed=(NOW - timedelta(days=15)).isoformat())) == []
    stuck = {"kind": "stuck", "title": "The Ask agent needs help", "text": "", "you": False, "proposal_id": "P-1"}
    p = {"id": "P-1", "status": "not_required", "created_at": at}
    assert kinds(row(step=stuck, proposals=[p])) == [("stuck", "stuck-P-1", False)]
    assert kinds(row(step=stuck, proposals=[{**p, "status": "rejected"}])) == []                       # this person said no and knows it


def test_a_reply_is_shown_in_their_own_words():
    p = {"id": "P-1", "status": "pending", "created_at": NOW.isoformat()}
    step = {"kind": "decide", "title": "They replied", "text": "General.", "you": True, "proposal_id": "P-1", "they_wrote": "We agree. " * 30}
    text = notices.build(ASHA, [row(step=step, proposals=[p])], [], NOW)[0]["text"]
    assert text.startswith("“We agree. We agree.") and text.endswith("…”") and len(text) < 130


def test_the_right_person_is_told_and_it_goes_away_when_the_work_is_done(client):  # noqa: F811
    mine = lambda user: {n["id"]: n for n in client.get("/notifications", headers=as_user(user)).json()["items"]}  # noqa: E731
    p = pending(client, "fault_split")
    key = f"decide-{p['id']}"
    assert mine(1)[key]["title"] == "Decide who was at fault" and mine(1)[key]["case_id"] == "C-1042" and key not in mine(4)
    before = client.get("/notifications", headers=as_user(1)).json()["new"]
    after = client.post("/notifications/read", headers=as_user(1), json={"ids": [key, "decide-P-0"]}).json()
    assert after["new"] == before - 1 and mine(1)[key]["read"] and server.X.read["U-1"] == [key]       # an unknown id is not kept
    assert decide(client, p).status_code == 201
    letter = pending(client, "demand_issue")
    for _ in range(100):
        if f"decide-{letter['id']}" in mine(1):
            break
        time.sleep(0.05)
    assert key not in mine(1) and mine(1)[f"decide-{letter['id']}"]["read"] is False
    assert client.get("/notifications").status_code == 401
