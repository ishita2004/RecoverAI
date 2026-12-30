"""The ten sample cases, the agent activity, the money picture and the dashboard numbers. No AI model.
Run: python -m pytest apps/web/local-api"""

import asyncio
import re
import time
from datetime import UTC, date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

import sample_cases
import server
from test_server import as_user, check, decide, full_fault, get, keep_asking, pending, reject, wait_stage

TARGETS = {  # case -> stage, decision that waits
    "C-1038": ("demand", "demand_issue"), "C-1031": ("negotiate", "reply_issue"), "C-1019": ("payment", "payment_mismatch"),
    "C-1047": ("check", "eligibility_unclear"), "C-1026": ("value", "write_off"), "C-1055": ("prove", "fault_split"),
    "C-1050": ("negotiate", None), "C-1022": ("stopped", None), "C-1015": ("closed", None), "C-1009": ("closed", None),
    "C-1061": ("check", "eligibility_unclear"), "C-1062": ("prove", "fault_split"), "C-1063": ("prove", "fault_split"), "C-1064": ("prove", "fault_split")}


@pytest.fixture(scope="module")
def client():
    server.MODEL_CONNECTED, server.START_WAIT_SECONDS = False, 0.2
    with TestClient(server.app) as c:
        yield c


def add(client, case, text=b"One more photo of the damage."):
    r = client.post(f"/cases/{case}/documents", headers=as_user(1), files={"file": ("more.txt", text, "text/plain")}, data={"type": "photo"})
    assert r.status_code == 201, r.text


def pay(client, case, amount, ref):
    assert client.post("/other-side/payment", json={"case_id": case, "bank_reference": ref, "amount_minor": amount}).status_code == 202


def lines(client, case):
    return {x["key"]: x for x in get(client, f"/cases/{case}/valuation")["lines"]}


def adds_up(rows):
    at = 0
    for x in rows:
        assert set(x) == {"key", "kind", "amount_minor", "from_minor", "to_minor"}
        assert x["from_minor"] == (0 if x["kind"] == "total" else at) and x["to_minor"] == x["from_minor"] + x["amount_minor"]
        assert at == 0 or x["kind"] == "change" or x["to_minor"] == at  # a total is where the changes ended
        at = x["to_minor"]


# These read the queue as it is at start-up, so they come before the tests that click.

def test_every_sample_reaches_its_stage_and_matches_the_contract(client):
    cases = {c["id"]: c for c in get(client, "/cases")["items"]}
    assert set(cases) == {*TARGETS, "C-1042"}
    for case, (stage, decision_type) in TARGETS.items():
        check("common.schema.json#/$defs/case", cases[case])
        detail = get(client, f"/cases/{case}")
        check("api/schemas.json#/$defs/case_detail", detail)
        for e in get(client, f"/cases/{case}/events")["items"]:
            check("common.schema.json#/$defs/event", e)
        proposals = get(client, f"/cases/{case}/proposals")["items"]
        for p in proposals:
            check("common.schema.json#/$defs/proposal", p)
            check("agents/agent_output.schema.json", p["output"])
            assert p["output"]["status"] != "blocked", (case, p["output"]["conflicts"])
        assert detail["stage"] == stage
        assert [p["decision_type"] for p in proposals if p["status"] == "pending"] == ([decision_type] if decision_type else [])
    assert cases["C-1047"]["limitation_date"] is None
    assert cases["C-1026"]["expected_net_minor"] < 0
    assert "Waiver" in cases["C-1022"]["stop_reason"]
    assert all(cases[c]["recoverable_minor"] == 0 and cases[c]["recovered_minor"] > 0 for c in ("C-1015", "C-1009"))


def test_every_fact_is_quoted_from_its_page(client):
    for case in TARGETS:
        for p in get(client, f"/cases/{case}/proposals")["items"]:
            for e in p["output"]["evidence"]:
                pages = client.get(f"/documents/{e['document_id']}/content", headers=as_user(1)).text.split("\f")
                assert e["fact"].lower() in pages[e["page"] - 1].lower(), (case, e)
            assert not any("Could not confirm" in c or "instruction" in c for c in p["output"]["conflicts"])


def test_history_is_in_order_and_in_the_past(client):
    now = datetime.now(UTC)
    for case in TARGETS:
        detail = get(client, f"/cases/{case}")
        times = [datetime.fromisoformat(e["created_at"]) for e in reversed(get(client, f"/cases/{case}/events")["items"])]
        assert times == sorted(set(times)) and times[0] == datetime.fromisoformat(detail["created_at"])
        assert now - timedelta(days=183) < times[0] and times[-1] < now - timedelta(hours=12)
        runs = get(client, f"/cases/{case}/activity")["runs"]
        rows = [*get(client, f"/cases/{case}/proposals")["items"], *detail["facts"], *detail["demands"], *detail["payments"]]
        assert all(datetime.fromisoformat(r["created_at"]) in times for r in rows)
        assert [r["finished_at"] for r in runs] == [p["created_at"] for p in get(client, f"/cases/{case}/proposals")["items"]]
    assert datetime.fromisoformat(get(client, "/cases/C-1042")["created_at"]) > now - timedelta(hours=1)
    assert all(a.expires_at > now + timedelta(days=6) for a in server.X.records.approvals.values())  # still valid for a later send


def test_dashboard_numbers_add_up(client):
    pending(client, "fault_split")
    m, cases = get(client, "/metrics/portfolio"), get(client, "/cases")["items"]
    is_open = [c for c in cases if c["stage"] not in ("closed", "stopped")]
    assert set(m) == {"as_of", "recovered_minor", "open_recoverable_minor", "open_cases", "missed_cases", "average_days_to_close",
                      "recovered_by_month", "open_by_stage", "deadlines", "waiting"}
    assert m["open_cases"] == len(is_open) == 12 == sum(s["count"] for s in m["open_by_stage"])
    assert m["open_recoverable_minor"] == sum(c["recoverable_minor"] or 0 for c in is_open) == sum(s["recoverable_minor"] for s in m["open_by_stage"])
    assert m["recovered_minor"] == sum(c["recovered_minor"] for c in cases) == sum(x["amount_minor"] for x in m["recovered_by_month"]) == 18200000
    assert [s["stage"] for s in m["open_by_stage"]] == ["detect", "check", "prove", "value", "demand", "negotiate", "payment"]
    months = [x["month"] for x in m["recovered_by_month"]]
    assert len(months) == 6 and months == sorted(set(months)) and months[-1] == datetime.now(UTC).strftime("%Y-%m")
    assert (m["missed_cases"], m["average_days_to_close"]) == (0, 60)
    assert [(d["case_id"], d["days_left"]) for d in m["deadlines"][:3]] == [("C-1047", None), ("C-1038", 28), ("C-1050", 92)]
    assert len(m["deadlines"]) == 6 and m["deadlines"][1]["limitation_date"] == (date.today() + timedelta(days=28)).isoformat()
    assert {w["decision_type"]: w["count"] for w in m["waiting"]} == {
        "demand_issue": 1, "eligibility_unclear": 2, "fault_split": 5, "payment_mismatch": 1, "reply_issue": 1, "write_off": 1}


def test_money_picture_joins_up(client):
    before = get(client, "/cases/C-1042/valuation")
    assert (before["fault_pct"], [x["key"] for x in before["lines"]]) == (None, ["paid", "deductible", "salvage", "loss"])
    assert decide(client, pending(client, "fault_split")).status_code == 201
    pending(client, "demand_issue")
    after = get(client, "/cases/C-1042/valuation")
    assert (after["case_id"], after["currency"], after["fault_pct"], after["probability_pct"]) == ("C-1042", "INR", 70, 60)
    assert [(x["key"], x["kind"], x["amount_minor"]) for x in after["lines"]] == [
        ("paid", "total", 19000000), ("deductible", "change", 1000000), ("salvage", "change", -2000000), ("loss", "total", 18000000),
        ("our_share", "change", -5400000), ("recoverable", "total", 12600000), ("chance", "change", -5040000),
        ("remaining_cost", "change", -800000), ("expected_net", "total", 6760000)]
    for case in [*TARGETS, "C-1042"]:
        adds_up(get(client, f"/cases/{case}/valuation")["lines"])
    assert lines(client, "C-1026")["expected_net"]["to_minor"] == lines(client, "C-1026")["remaining_cost"]["to_minor"] == -440000
    closed = lines(client, "C-1015")
    assert list(closed)[-2:] == ["recovered", "recoverable"] and closed["recovered"]["amount_minor"] == -11700000
    assert client.get("/cases/C-9/valuation", headers=as_user(1)).status_code == 404 == client.get("/cases/C-9/activity", headers=as_user(1)).status_code


def test_activity_shows_what_each_agent_read(client):
    a = get(client, "/cases/C-1031/activity")
    assert a["running"] is None and [r["agent"] for r in a["runs"]] == ["detection", "eligibility", "liability", "valuation", "negotiation", "negotiation"]
    for r in a["runs"]:
        assert set(r) == {"agent", "proposal_id", "status", "started_at", "finished_at", "documents"} and r["started_at"] <= r["finished_at"]
    assert a["runs"][0]["documents"][2] == {"id": "D-313", "type": "police_report"} and len(a["runs"][0]["documents"]) == 5
    assert [d["type"] for d in a["runs"][-1]["documents"]] == ["police_report", "witness_statement", "letter"]  # approved facts and the reply
    assert get(client, "/cases/C-1047/activity")["runs"][-1]["documents"] == []                                # only the fixed rules answered


@pytest.mark.parametrize("error", [RuntimeError, asyncio.CancelledError])
def test_running_is_shown_and_cleared_when_the_agent_fails(client, monkeypatch, error):
    seen = []

    async def broken(agent, data):
        seen.append(get(client, "/cases/C-1050/activity")["running"] if error is RuntimeError else True)
        raise error()

    monkeypatch.setattr(server, "_run_agent", broken)
    data = {"case_id": "C-1050", "case_file": server.STORE.case_file("C-1050"), "rule_results": {}}
    with pytest.raises(error):
        asyncio.run(server._run_agent_with_case("detection", data))
    assert error is not RuntimeError or (seen[0]["agent"], len(seen[0]["documents"])) == ("detection", 6)
    assert get(client, "/cases/C-1050/activity")["running"] is None


# From here on, people click.

def test_legal_and_a_rejected_fault_split_continue(client):
    assert decide(client, pending(client, "eligibility_unclear", "C-1047"), user=3).status_code == 201
    first = pending(client, "fault_split", "C-1047")
    reject(client, first, "Need the partner list")
    add(client, "C-1047")
    p = pending(client, "fault_split", "C-1047")
    assert p["id"] != first["id"] and full_fault(client, p).status_code == 201
    first = pending(client, "demand_issue", "C-1047")
    reject(client, first, "Not yet")
    add(client, "C-1047")
    p = pending(client, "demand_issue", "C-1047")
    assert p["id"] != first["id"] and decide(client, p).status_code == 201
    wait_stage(client, "negotiate", "C-1047")
    pay(client, "C-1047", 16000000, "FULL-1047")
    wait_stage(client, "closed", "C-1047")


def test_conflicting_witnesses_with_a_changed_share(client):
    p = pending(client, "fault_split", "C-1055")
    assert len(p["output"]["conflicts"]) == 2
    assert decide(client, p, decision="change", changed={**p["output"]["proposal"], "third_party_fault_pct": 50}, reason="Witnesses disagree").status_code == 201
    p = pending(client, "demand_issue", "C-1055")
    assert p["output"]["proposal"]["amount_minor"] == 10250000 and "50%" in p["output"]["proposal"]["letter_text"]


def test_finance_accepts_the_part_payment_then_the_rest_closes(client):
    before = get(client, "/metrics/portfolio")
    assert decide(client, pending(client, "payment_mismatch", "C-1019"), user=4).status_code == 201
    wait_stage(client, "negotiate", "C-1019")
    case = get(client, "/cases/C-1019")
    assert (case["recovered_minor"], case["recoverable_minor"]) == (6000000, 3000000)
    assert lines(client, "C-1019")["recovered"]["amount_minor"] == -6000000
    after = get(client, "/metrics/portfolio")
    assert after["recovered_minor"] - before["recovered_minor"] == 6000000 == before["open_recoverable_minor"] - after["open_recoverable_minor"]
    pay(client, "C-1019", 3000000, "REST-1019")
    wait_stage(client, "closed", "C-1019")


def test_rejected_write_off_leads_to_a_demand_and_a_reply(client):
    reject(client, pending(client, "write_off", "C-1026"), "Try once")
    assert decide(client, pending(client, "demand_issue", "C-1026")).status_code == 201
    wait_stage(client, "negotiate", "C-1026")
    assert client.post("/other-side/reply", json={"case_id": "C-1026", "text": "I do not agree."}).status_code == 202
    p = pending(client, "reply_issue", "C-1026")
    assert p["output"]["conflicts"] == [] and decide(client, p).status_code == 201


def test_rejected_reply_and_the_waiting_letters_continue(client):
    first = pending(client, "reply_issue", "C-1031")
    assert "driving too fast" in first["output"]["conflicts"][0]
    keep_asking(client, "C-1031")
    reject(client, first, "Too soft")
    assert client.post("/other-side/reply", json={"case_id": "C-1031", "text": "Please answer us."}).status_code == 202
    assert client.post("/other-side/reply", json={"case_id": "C-1031", "text": "Please answer us."}).status_code == 409  # a second click
    p = pending(client, "reply_issue", "C-1031")
    assert p["id"] != first["id"] and decide(client, p).status_code == 201
    pay(client, "C-1031", 24000000, "FULL-1031")
    wait_stage(client, "closed", "C-1031")

    assert decide(client, pending(client, "demand_issue", "C-1038")).status_code == 201
    wait_stage(client, "negotiate", "C-1038")
    pay(client, "C-1050", 24500000, "FULL-1050")
    wait_stage(client, "closed", "C-1050")


def test_new_ids_never_clash_with_the_samples(client):
    claim = {"id": "CL-NEW", "loss_type": "motor_damage", "loss_date": (date.today() - timedelta(days=1096)).isoformat(), "jurisdiction": "DEMO",
             "paid_minor": 100, "deductible_minor": 0, "salvage_minor": 0, "currency": "INR"}
    r = client.post("/claims/import", headers=as_user(1), json=claim)
    assert int(re.fullmatch(r"C-(\d+)", r.json()["id"])[1]) > 2000
    m = get(client, "/metrics/portfolio")
    assert m["missed_cases"] == 1 and {"case_id": r.json()["id"], "days_left": -1}.items() <= next(d for d in m["deadlines"] if d["case_id"] == r.json()["id"]).items()
    assert client.post("/claims/import", headers=as_user(1), json={**claim, "id": "CL-1038"}).status_code == 409


def test_a_broken_sample_is_reported_and_left_out(client, monkeypatch, caplog):  # last: it starts the API again
    good, broken = (next(s for s in sample_cases.all_cases(date.today()) if s.id == i) for i in ("C-1055", "C-1038"))
    broken.answers["detection"]["evidence"] = [{"document_id": "D-999", "page": 1, "fact": "Not in the file"}]
    monkeypatch.setattr(sample_cases, "all_cases", lambda today: [broken, good])
    monkeypatch.setattr(server, "SAMPLE_WAIT_SECONDS", 3.0)
    started = time.monotonic()
    with TestClient(server.app) as c:
        assert time.monotonic() - started < 15
        assert {x["id"] for x in get(c, "/cases")["items"]} == {"C-1055", "C-1042"}
        assert "C-1038 could not be prepared" in caplog.text
        assert decide(c, pending(c, "fault_split", "C-1055")).status_code == 201
