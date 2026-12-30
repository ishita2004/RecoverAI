"""My day and the papers of a case."""

import json
from datetime import UTC, date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

import desk
import server
from packages.rules import may_approve
from test_server import as_user, decide, get, pending


@pytest.fixture(scope="module")
def client():
    server.MODEL_CONNECTED, server.START_WAIT_SECONDS = False, 0.2
    with TestClient(server.app) as c:
        pending(c, "fault_split")  # the first sample is ready a moment later than the others
        yield c


def day(client, user):
    r = client.get("/my-day", headers=as_user(user))
    assert r.status_code == 200, r.text
    return r.json()


def test_each_person_gets_exactly_the_decisions_the_rules_allow(client):
    waiting = [(p["case_id"], p["decision_type"], p["output"]["proposal"].get("amount_minor", 0)) for c in get(client, "/cases")["items"]
               for p in get(client, f"/cases/{c['id']}/proposals")["items"] if p["status"] == "pending"]
    waiting = [(c, "settlement", 18000000) if (c, t) == ("C-1031", "reply_issue") else (c, t, a) for c, t, a in waiting]  # their offer is decided first
    assert len(waiting) > 8
    for n, u in enumerate(server.USERS.values(), start=1):
        if u.role == "admin":  # sees no claims, see test_roles.py
            continue
        d = day(client, n)
        assert sorted((r["case_id"], r["decision_type"]) for r in d["decide"]) == sorted((c, t) for c, t, a in waiting if may_approve(u.role, u.authority_limit_minor, t, a))
        assert len(d["decide"]) + sum(o["count"] for o in d["others"]) == len(waiting)


def test_the_closest_limit_comes_first_and_the_days_match_the_case(client):
    d = day(client, 1)
    limit = date.fromisoformat(get(client, "/cases/C-1038")["limitation_date"])
    assert d["decide"][0]["case_id"] == "C-1038" and d["decide"][0]["days_left"] == (limit - date.today()).days
    assert [r["days_left"] for r in d["limits"]][0] is None  # not known is the most urgent
    later = [r["waiting_days"] for r in d["decide"] if r["days_left"] is not None and r["days_left"] > desk.SOON_DAYS]
    assert later == sorted(later, reverse=True)


def test_legal_settles_the_injury_until_it_is_decided(client):
    assert [(r["case_id"], "legal" in r["action"]) for r in day(client, 3)["settle"]] == [("C-1062", False)]
    assert client.post("/cases/C-1062/injury", headers=as_user(1), json={"paid_minor": 100000}).status_code == 201
    assert client.post("/cases/C-1062/injury/decision", headers=as_user(3), json={"decision": "leave_out", "reason": "Checked."}).status_code == 201
    assert day(client, 3)["settle"] == []


def test_news_is_only_about_my_cases(client):
    assert {(r["case_id"], r["kind"], r["amount_minor"]) for r in day(client, 1)["news"]} == {("C-1031", "offer", 18000000), ("C-1019", "payment", 6000000)}
    assert [r["case_id"] for r in day(client, 4)["news"]] == ["C-1019"] and day(client, 2)["news"] == []
    old = [{"case_id": "C-1", "actor": "bank", "action": "payment_received", "details": {"amount_minor": 5}, "created_at": (datetime.now(UTC) - timedelta(days=n)).isoformat()} for n in (20, 8)]
    assert desk._news(old, datetime.now(UTC)) == {}


def test_a_decision_leaves_my_day(client):
    p = pending(client, "write_off", "C-1026")
    assert decide(client, p).status_code == 201
    assert "C-1026" not in {r["case_id"] for r in day(client, 1)["decide"]}


def test_a_paper_counts_as_soon_as_it_is_added(client):
    row = lambda: next(r for r in get(client, "/cases/C-1042/papers")["items"] if r["item"] == "Repair bill")  # noqa: E731
    before = get(client, "/cases/C-1042/papers")
    assert not row()["here"] and row()["type"] == "repair_bill" and "Repair bill" in next(r for r in day(client, 1)["missing"] if r["case_id"] == "C-1042")["items"]
    d = client.post("/cases/C-1042/documents", headers=as_user(1), files={"file": ("bill.txt", b"Repair bill. Total 1000.", "text/plain")}, data={"type": row()["type"]}).json()
    assert row()["here"] and row()["added_later"] and [x["id"] for x in row()["documents"]] == [d["id"]]
    assert get(client, "/cases/C-1042/papers")["here"] == before["here"] + 1
    assert "Repair bill" not in next(r for r in day(client, 1)["missing"] if r["case_id"] == "C-1042")["items"]


def test_every_item_of_role_c_is_explained_and_can_be_added(client):
    for item, accepted in desk.CHECKLIST:
        kind, why, ask = desk.WHY[item]
        assert kind in accepted and why and ask
    assert desk.THIRD_PARTY_INSURER_ITEM in desk.WHY


def test_only_signed_in_people_and_real_cases(client):
    assert client.get("/my-day").status_code == 401 and client.get("/cases/C-1042/papers").status_code == 401
    assert client.get("/cases/C-0/papers", headers=as_user(1)).status_code == 404
    assert "output" not in json.dumps(day(client, 1))


def test_the_papers_page_lists_every_file_and_each_one_opens(client):
    for case in server.STORE._cases:
        files = get(client, f"/cases/{case}/papers")["files"]
        assert [f["id"] for f in files] == [d["id"] for d in server.STORE.case_file(case)["documents"]]
        assert all(client.get(f"/documents/{f['id']}/content", headers=as_user(1)).status_code == 200 for f in files)
    stopped = get(client, "/cases/C-1022/papers")
    assert "policy" in {f["type"] for f in stopped["files"]}
    them = stopped["other_side"]
    assert (them["name"], them["insurer"], them["typed"]) == ("Palmgrove Builders", "Demo Trade Insurance", False)
    assert "Schedule B: Palmgrove Builders." in [x["fact"] for x in them["lines"]]


def test_the_insurer_is_found_in_the_papers_also_over_a_line_break():
    text = "Page one.\nThe van of Maple Movers is insured with Riverstone\nExample Insurance. Nobody was hurt."
    case = {"parties": [{"role": "third_party", "name": "Maple Movers", "insurer": "Riverstone Example Insurance", "contact": None}],
            "documents": [{"id": "D-1", "type": "police_report", "pages": [{"page": 1, "text": text}]}]}
    them = desk.other_side(case, {"same_company": False}, True)
    assert them["lines"][0]["fact"] == "The van of Maple Movers is insured with Riverstone\nExample Insurance." and them["lines"][0]["fact"] in text
    assert them["same_company"] is False and them["policy_no"] is None and desk.other_side({"parties": [], "documents": []}, {}, False) is None


def test_the_other_sides_policy_is_kept_and_shown(client):
    claim = {"id": "CL-POLICY", "loss_type": "motor_damage", "loss_date": "2026-11-02", "jurisdiction": "DEMO", "paid_minor": 100, "deductible_minor": 0, "salvage_minor": 0, "currency": "INR"}
    case = client.post("/claims/import", headers=as_user(1), json=claim).json()["id"]
    body = {"third_party_insurer": "Lotus Demo Insurance", "third_party_policy_no": " LDI-77 ", "third_party_contact": "claims@example.com"}  # Without a name.
    assert client.post(f"/cases/{case}/details", headers=as_user(1), json=body).status_code == 201
    text = b"Motor policy (demo)\nPolicy number: LDI-77\nCovers damage to others."
    assert client.post(f"/cases/{case}/documents", headers=as_user(1), files={"file": ("p.txt", text, "text/plain")}, data={"type": "third_party_policy"}).status_code == 201
    page = get(client, f"/cases/{case}/papers")
    them, row = page["other_side"], next(r for r in page["items"] if r["type"] is None)
    assert (them["name"], them["insurer"], them["policy_no"], them["contact"], them["typed"]) == (None, "Lotus Demo Insurance", "LDI-77", "claims@example.com", True)
    assert [x["fact"] for x in them["lines"]] == ["Policy number: LDI-77"] and [d["type"] for d in row["documents"]] == ["third_party_policy"]
