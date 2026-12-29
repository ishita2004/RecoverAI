"""Escalate to court: a manager and legal must both approve, then the notice goes out once, by itself."""

import time
from datetime import UTC, datetime, timedelta

import pytest

import court
import server
from test_server import as_user, client, decide, get, pending, wait_stage  # noqa: F401



@pytest.fixture()
def case(client):  # noqa: F811
    """A sample case that waits for the other side or for our answer, with no court yet."""
    rows = [c for c in get(client, "/cases")["items"] if c["stage"] == "negotiate" and c["id"] not in server.X.courts]
    assert rows, "no sample case is at the step of negotiation"
    return rows[0]["id"]


def ask(client, case, user, reason=""):  # noqa: F811
    return client.post(f"/cases/{case}/court", headers=as_user(user), json={"reason": reason})


def state(client, case, user=1):  # noqa: F811
    return client.get(f"/cases/{case}/court", headers=as_user(user)).json()


def notices(client, case):  # noqa: F811
    return [m for m in client.get("/other-side/inbox").json()["items"] if m["case_id"] == case and m["type"] == "court_notice"]


def test_a_manager_asks_legal_approves_and_the_letter_goes_out(client, case):  # noqa: F811
    before = server.STORE.case_file(case)["case"]
    assert "escalated to court" in state(client, case)["letter"] and "further notice" in state(client, case)["letter"]
    r = ask(client, case, 2, "They never pay")
    assert r.status_code == 201, r.text
    c = r.json()["court"]
    assert c["state"] == "asked" and c["waits_for"] == ["legal"] and [p["name"] for p in c["people"]] == ["Leela Nair"] and not notices(client, case)
    p = {"id": c["proposal_id"]}
    assert ask(client, case, 1).status_code == 409                                       # not twice
    for user in (1, 4):
        assert decide(client, p, user).status_code == 403
    assert decide(client, p, 2).status_code == 409                                       # one person cannot be both
    day = client.get("/my-day", headers=as_user(3)).json()["decide"]
    assert any(d["case_id"] == case and d["decision_type"] == "legal_action" for d in day)
    assert not any(d["decision_type"] == "legal_action" for d in client.get("/my-day", headers=as_user(2)).json()["decide"])
    assert any(n["case_id"] == case and "court" in n["title"] for n in client.get("/notifications", headers=as_user(3)).json()["items"])
    assert client.get(f"/cases/{case}/next", headers=as_user(3)).json()["step"]["you"]

    assert decide(client, p, 3, reason="").status_code == 201
    c = state(client, case)["court"]
    assert c["state"] == "sent" and c["sent_at"] and {a["role"] for a in c["approved"]} == {"legal", "manager"}
    sent = notices(client, case)
    assert len(sent) == 1 and sent[0]["text"] == c["letter"] and sent[0]["amount_minor"] == before["recoverable_minor"]
    assert decide(client, p, 3).status_code == 409 and len(notices(client, case)) == 1    # a second click sends nothing
    assert not [x for x in get(client, f"/cases/{case}/proposals")["items"] if x["status"] == "pending"]
    assert get(client, f"/cases/{case}")["stage"] == "negotiate" and "in court" in get(client, f"/cases/{case}/next")["step"]["title"]
    assert [m["kind"] for m in get(client, f"/cases/{case}/letters")["talk"]][-1] == "court_notice"

    # From now on the agents are quiet, but the other side can still write and pay.
    runs = len(server.X.runs[case])
    assert client.post("/other-side/offer", json={"case_id": case, "text": "Less?", "amount_minor": 100}).status_code == 409
    assert client.post("/other-side/reply", json={"case_id": case, "text": "We will see you in court."}).status_code == 202
    time.sleep(1)
    assert len(server.X.runs[case]) == runs and get(client, f"/cases/{case}/letters")["talk"][-1]["text"] == "We will see you in court."
    assert client.post("/other-side/payment", json={"case_id": case, "bank_reference": "COURT-1", "amount_minor": before["recoverable_minor"]}).status_code == 202
    wait_stage(client, "closed", case)
    assert get(client, "/history/check")["ok"]
    assert client.get(f"/cases/{case}/report", headers=as_user(1)).status_code == 200
    assert client.get("/reporting/decisions.csv", headers=as_user(1)).status_code in (200, 404)
    for page in ("activity", "insights", "papers", "extras"):
        assert client.get(f"/cases/{case}/{page}", headers=as_user(1)).status_code == 200


def test_a_specialist_asks_and_both_must_approve(client, case):  # noqa: F811
    c = ask(client, case, 1).json()["court"]
    assert c["waits_for"] == ["manager", "legal"]
    p = {"id": c["proposal_id"]}
    assert decide(client, p, 3).status_code == 201
    assert state(client, case)["court"]["waits_for"] == ["manager"] and not notices(client, case)
    assert decide(client, p, 2, decision="reject", reason=" ").status_code == 400        # a no needs a reason
    assert decide(client, p, 2, decision="change", changed={"letter_text": "x"}).status_code == 400
    assert decide(client, p, 2, decision="reject", reason="Too small").status_code == 201
    c = state(client, case)
    assert c["court"]["state"] == "rejected" and c["why_not"] is None and not notices(client, case)
    assert ask(client, case, 1).json()["court"]["waits_for"] == ["manager", "legal"]     # an old yes does not count for a new letter
    server.X.courts.pop(case)


def test_not_before_our_first_letter_and_not_for_other_roles(client):  # noqa: F811
    early = next(c["id"] for c in get(client, "/cases")["items"] if c["stage"] in ("prove", "demand"))
    assert "first letter" in state(client, early)["why_not"] and ask(client, early, 2).status_code == 409
    over = next(c["id"] for c in get(client, "/cases")["items"] if c["stage"] in ("closed", "stopped"))
    assert ask(client, over, 2).status_code == 409
    for user in (3, 4, 5, 6):
        assert ask(client, early, user).status_code == 403


def test_an_old_approval_or_a_new_amount_stops_the_letter(client, case):  # noqa: F811
    p = {"id": ask(client, case, 2).json()["court"]["proposal_id"]}
    row = server.STORE._cases[case]["case"]
    row["recoverable_minor"] -= 100
    assert "amount has changed" in decide(client, p, 3).json()["error"]["message"]
    row["recoverable_minor"] += 100
    for a in server.X.records.approvals_for_proposal(p["id"]):
        a.expires_at = datetime.now(UTC) - timedelta(seconds=1)
    assert state(client, case)["court"]["waits_for"] == ["manager", "legal"]
    assert decide(client, p, 3).status_code == 201 and not notices(client, case)          # the approval of the manager is too old
    assert decide(client, p, 2).status_code == 201 and len(notices(client, case)) == 1


def test_the_connectors_check_both_approvals_again():
    from connectors.guard import check_action
    from connectors.payload_hash import payload_hash
    from connectors.records import Approval, InMemoryRecords, Proposal
    now, letter = datetime.now(UTC), {"letter_text": "x", "amount_minor": 1}
    yes = lambda i, who: Approval(i, "P-1", who, "approve", "", payload_hash(letter), now + timedelta(days=1))  # noqa: E731
    records = InMemoryRecords(users=dict(server.USERS), proposals={"P-1": Proposal("P-1", "C-1", "negotiation", "legal_action", letter, "approved")}, approvals={"A-1": yes("A-1", "U-3")})
    assert check_action(records, "A-1", "send_reply", "send_reply:A-1", letter, now).reason == "second_approval_missing"
    records.approvals["A-2"] = yes("A-2", "U-2")
    assert check_action(records, "A-1", "send_reply", "send_reply:A-1", letter, now).allowed
    assert not check_action(records, "A-1", "send_reply", "send_reply:A-1", {**letter, "letter_text": "y"}, now).allowed
    assert court.NEEDS == ("manager", "legal")
