"""Offers and settlements, injury money, sign-in with a password and the tables for Power BI."""

import csv
import io
import time

import pytest
from fastapi.testclient import TestClient

import login
import server
from test_server import as_user, decide, get, pending, wait_stage


@pytest.fixture(scope="module")
def client():
    server.MODEL_CONNECTED, server.START_WAIT_SECONDS = False, 0.2
    with TestClient(server.app) as c:
        yield c


def post(client, path, body, user=1):
    return client.post(path, headers=as_user(user), json=body)


def test_the_offer_is_compared_with_going_on(client):
    offer = get(client, "/cases/C-1031/extras")["offer"]
    assert offer["status"] == "open" and offer["amount_minor"] == 18000000 and offer["gives_up_minor"] == 6000000
    assert offer["keep_asking"] == {"recoverable_minor": 24000000, "probability_pct": 65, "remaining_cost_minor": 1200000, "expected_net_minor": 14400000}
    assert offer["better_by_minor"] == 3600000 and offer["approvers"] == ["Priya Das, compliance"]
    assert get(client, "/cases/C-1038/extras") == {"case_id": "C-1038", "offer": None, "injury": None}


def test_an_offer_becomes_a_settlement_and_closes_the_case(client):
    offer = get(client, "/cases/C-1031/extras")["offer"]["id"]
    choose = f"/cases/C-1031/offers/{offer}/choose"
    assert [post(client, choose, {"reason": "ok"}, u).status_code for u in (1, 2, 3, 4)] == [403] * 4  # only compliance settles
    assert post(client, choose, {"reason": ""}, 5).status_code == 202
    assert post(client, choose, {"reason": "again"}, 5).status_code == 409
    letter = pending(client, "settlement", "C-1031")
    assert letter["output"]["proposal"]["amount_minor"] == 18000000 and "₹1,80,000" in letter["output"]["proposal"]["letter_text"]
    assert decide(client, letter, 4).status_code == 403
    assert get(client, "/cases/C-1031")["recoverable_minor"] == 24000000  # nothing is agreed yet
    assert post(client, f"/proposals/{letter['id']}/sign", {"name": "Priya Das", "agree": True}, 5).status_code == 201
    assert get(client, "/cases/C-1031")["recoverable_minor"] == 24000000  # the manager has not agreed yet
    assert post(client, "/cases/C-1031/agreement/decision", {"decision": "approve"}, 2).status_code == 201
    wait_stage(client, "negotiate", "C-1031")
    assert get(client, "/cases/C-1031")["recoverable_minor"] == 18000000
    for _ in range(200):  # the letter arrives a moment later
        if client.post("/other-side/sign", json={"case_id": "C-1031", "name": "Meera Joshi", "agree": True}).status_code == 201:
            break
        time.sleep(0.05)
    lines = {x["key"]: x["amount_minor"] for x in get(client, "/cases/C-1031/valuation")["lines"]}
    assert lines["given_up"] == -6000000 and lines["recoverable"] == 18000000
    assert get(client, "/cases/C-1031/extras")["offer"]["gives_up_minor"] == 6000000
    assert client.post("/other-side/offer", json={"case_id": "C-1031", "text": "less", "amount_minor": 100}).status_code == 409
    for reference, amount in (("S-1", 10000000), ("S-2", 8000000)):  # paid in two parts
        assert client.post("/other-side/payment", json={"case_id": "C-1031", "bank_reference": reference, "amount_minor": amount}).status_code == 202
        if reference == "S-1":
            part = pending(client, "payment_mismatch", "C-1031")
            assert part["output"]["proposal"]["balance_minor"] == 8000000 and decide(client, part, 4).status_code == 201
            wait_stage(client, "negotiate", "C-1031")
    wait_stage(client, "closed", "C-1031")
    case = get(client, "/cases/C-1031")
    assert case["recovered_minor"] == 18000000 and case["recoverable_minor"] == 0
    assert client.get("/cases/C-1031/report", headers=as_user(1)).content.startswith(b"%PDF")


def test_a_rejected_settlement_leaves_the_full_claim(client):
    offer = {"case_id": "C-1050", "text": "We offer Rs 2,30,000.", "amount_minor": 23000000}
    assert client.post("/other-side/offer", json={**offer, "amount_minor": 24500001}).status_code == 400  # more than we ask
    assert client.post("/other-side/offer", json={**offer, "amount_minor": 24500000}).status_code == 202  # exact agreed amount
    pending(client, "reply_issue", "C-1050")
    assert get(client, "/cases/C-1050/extras")["offer"]["gives_up_minor"] == 0
    assert client.post("/other-side/offer", json=offer).status_code == 202
    pending(client, "reply_issue", "C-1050")
    found = get(client, "/cases/C-1050/extras")["offer"]
    assert found["approvers"] == ["Priya Das, compliance"]
    assert post(client, f"/cases/C-1050/offers/{found['id']}/choose", {"reason": "Quick money."}, 5).status_code == 202
    letter = pending(client, "settlement", "C-1050")
    assert decide(client, letter, 1).status_code == 403 and decide(client, letter, 2).status_code == 403
    assert decide(client, letter, 5, "reject", reason="Too low.").status_code == 201
    assert get(client, "/cases/C-1050/extras")["offer"]["status"] == "open" and get(client, "/cases/C-1050")["recoverable_minor"] == 24500000


def test_injury_money_stays_apart_and_legal_decides(client):
    before = get(client, "/cases/C-1062"), get(client, "/cases/C-1062/valuation")
    assert post(client, "/cases/C-1062/injury", {"paid_minor": 5000000}, 4).status_code == 403
    assert post(client, "/cases/C-1062/injury", {"paid_minor": 5000000}).json()["injury"]["share_minor"] is None  # no fault split yet
    assert decide(client, pending(client, "fault_split", "C-1062"), decision="change", changed={**pending(client, "fault_split", "C-1062")["output"]["proposal"], "third_party_fault_pct": 80}).status_code == 201
    pending(client, "demand_issue", "C-1062")
    assert get(client, "/cases/C-1062/extras")["injury"]["share_minor"] == 4000000
    assert post(client, "/cases/C-1062/injury/decision", {"decision": "follow_up", "reason": "x"}).status_code == 403
    assert post(client, "/cases/C-1062/injury/decision", {"decision": "follow_up", "reason": ""}, 3).status_code == 400
    assert post(client, "/cases/C-1062/injury/decision", {"decision": "follow_up", "reason": "Own case at the tribunal."}, 3).status_code == 201
    assert post(client, "/cases/C-1062/injury", {"paid_minor": 1}).status_code == 409
    paid = lambda v: next(x["amount_minor"] for x in v["lines"] if x["key"] == "paid")  # noqa: E731
    assert paid(get(client, "/cases/C-1062/valuation")) == paid(before[1])


def test_password_sign_in(client, tmp_path, monkeypatch):
    monkeypatch.setattr(login, "FILE", tmp_path / "p" / "passwords.json")
    assert client.get("/login").json() == {"mode": "choose", "microsoft": False, "removed": []} and client.post("/login", json={"email": "a", "password": "b"}).status_code == 409
    with pytest.raises(ValueError):
        login.set_password("asha@example.com", "short")
    login.set_password("Asha@example.com", "a long password")
    assert "a long password" not in login.FILE.read_text()
    monkeypatch.setattr(server, "LOGIN", "password")
    assert client.get("/me", headers=as_user(1)).status_code == 401  # the invented tokens stop working
    good = client.post("/login", json={"email": " ASHA@example.com ", "password": "a long password"})
    token = {"Authorization": f"Bearer {good.json()['token']}"}
    assert client.get("/me", headers=token).json()["name"] == "Asha Menon"
    assert client.post("/logout", headers=token).status_code == 204 and client.get("/me", headers=token).status_code == 401
    assert client.post("/login", json={"email": "nobody@example.com", "password": "a long password"}).status_code == 401
    for _ in range(5):
        assert client.post("/login", json={"email": "asha@example.com", "password": "wrong"}).status_code == 401
    assert client.post("/login", json={"email": "asha@example.com", "password": "a long password"}).status_code == 429


def test_power_bi_tables_have_no_personal_data(client):
    tables = {}
    for name in ("cases", "decisions", "payments", "agent_runs", "months"):
        assert client.get(f"/reporting/{name}.csv").status_code == 401
        r = client.get(f"/reporting/{name}.csv", headers=as_user(2))
        assert r.status_code == 200
        tables[name] = list(csv.DictReader(io.StringIO(r.text)))
        assert tables[name] and not any(who in r.text for who in ("Northline", "Farah", "Asha", "U-1", "@", "Dear"))
    assert client.get("/reporting/secrets.csv", headers=as_user(2)).status_code == 400
    cases = {c["case_id"]: c for c in tables["cases"]}
    assert cases["C-1038"]["recoverable"] == "440000.00" and cases["C-1026"]["expected_net"] == "-4400.00"
    counted = sum(float(p["amount"]) for p in tables["payments"] if p["is_counted"] == "1")
    assert counted == sum(float(c["recovered"]) for c in cases.values()) == get(client, "/metrics/portfolio")["recovered_minor"] / 100
    months = [m["month_start"] for m in tables["months"]]
    assert months == sorted(months) and all(c["opened_on"][:7] + "-01" in months for c in cases.values())
