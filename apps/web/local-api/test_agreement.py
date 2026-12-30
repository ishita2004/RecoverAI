"""Compliance takes the offer and signs, a manager agrees, the other side signs, and only then it pays. The specialist has no part in it."""

import json
from datetime import UTC, datetime, timedelta

import agreement
import saving
import server
from test_server import as_user, client, decide, get, pending, wait_stage  # noqa: F401

SPECIALIST, MANAGER, LEGAL, FINANCE, COMPLIANCE, ADMIN = range(1, 7)
OTHERS = (SPECIALIST, MANAGER, LEGAL, FINANCE, ADMIN)
CASE, NAME, INK = "C-1031", "Priya Das", [[10, 20, 60, 90, 120, 30], [200, 80, 260, 82]]


def post(client, path, body, user=COMPLIANCE):  # noqa: F811
    return client.post(path, headers=as_user(user), json=body)


def sign(client, p, user=COMPLIANCE, name=NAME, **more):  # noqa: F811
    return post(client, f"/proposals/{p['id']}/sign", {"name": name, "strokes": [], "agree": True, **more}, user)


def check(client, decision="approve", reason="", user=MANAGER, case=CASE):  # noqa: F811
    return post(client, f"/cases/{case}/agreement/decision", {"decision": decision, "reason": reason}, user)


def offer(client, case=CASE):  # noqa: F811
    return get(client, f"/cases/{case}/extras")["offer"]


def answer(client, what, case=CASE, user=COMPLIANCE, reason=""):  # noqa: F811
    return post(client, f"/cases/{case}/offers/{offer(client, case)['id']}/{what}", {"reason": reason}, user)


def take(client, case=CASE):  # noqa: F811
    r = answer(client, "choose", case)
    assert r.status_code == 202, r.text
    return pending(client, "settlement", case)


def state(client, user=SPECIALIST, case=CASE):  # noqa: F811
    return client.get(f"/cases/{case}/agreement", headers=as_user(user)).json()


def theirs(client, case=CASE):  # noqa: F811
    return next(c for c in client.get("/other-side/inbox").json()["cases"] if c["case_id"] == case)


def letters(client, case=CASE):  # noqa: F811
    return [m for m in client.get("/other-side/inbox").json()["items"] if m["case_id"] == case]


def step(client, user, case=CASE):  # noqa: F811
    return client.get(f"/cases/{case}/next", headers=as_user(user)).json()["step"]


def today(client, user, case=CASE):  # noqa: F811
    return [d["decision_type"] for d in client.get("/my-day", headers=as_user(user)).json()["decide"] if d["case_id"] == case]


def test_an_offer_waits_for_compliance_and_for_nobody_else(client):  # noqa: F811
    reply = pending(client, "reply_issue", CASE)
    assert offer(client)["waiting"] and offer(client)["approvers"] == ["Priya Das, compliance"]
    for user in OTHERS:
        assert answer(client, "choose", user=user).status_code == 403 and answer(client, "refuse", user=user).status_code == 403
    for user in OTHERS[:-1]:
        assert not step(client, user)["you"] and step(client, user)["who"] == [{"name": NAME, "role": "compliance"}] and today(client, user) == []
        assert not any(n["case_id"] == CASE and n["kind"] == "decide" for n in client.get("/notifications", headers=as_user(user)).json()["items"])
    r = decide(client, reply, SPECIALIST)                                               # the usual answer would refuse the offer
    assert r.status_code == 409 and "Compliance decides" in r.json()["error"]["message"]
    assert decide(client, reply, SPECIALIST, "reject", reason="x").status_code == 409 and decide(client, reply, COMPLIANCE).status_code == 403

    assert step(client, COMPLIANCE)["you"] and today(client, COMPLIANCE) == ["settlement"]
    assert [n["title"] for n in client.get("/notifications", headers=as_user(COMPLIANCE)).json()["items"]] == ["Decide about their offer"]
    ask = post(client, "/assistant/ask", {"question": "What needs my attention today?"}).json()
    assert "Decide about their offer" in ask["answer"][0]["text"]


def test_only_compliance_signs_and_its_no_opens_the_offer_again(client):  # noqa: F811
    assert state(client) == {"case_id": CASE, "agreement": None, "draft": None}
    p, before = take(client), len(letters(client))
    assert "₹1,80,000" in state(client)["draft"] and "K. Verma" in state(client)["draft"] and not offer(client)["waiting"]
    for user, name in ((SPECIALIST, "Asha Menon"), (MANAGER, "Imran Shaikh"), (LEGAL, "Leela Nair"), (FINANCE, "Tom Dsouza"), (ADMIN, "Dev Rao")):
        assert sign(client, p, user, name).status_code == 403 and decide(client, p, user).status_code == 403 and decide(client, p, user, "reject", reason="x").status_code == 403
    r = decide(client, p, COMPLIANCE)                                                   # a click is not enough
    assert r.status_code == 409 and r.json()["error"]["code"] == "signature_needed"
    assert "your own name" in sign(client, p, name="Asha Menon").json()["error"]["message"]
    for bad in ({"agree": False}, {"strokes": [[1, 2, 3]]}, {"strokes": [[0, 0, 601, 5]]}, {"strokes": [[0, 0, 5, 161]]}, {"strokes": [[1, 1] * 3001]}):
        assert sign(client, p, **bad).status_code == 400, bad
    assert today(client, COMPLIANCE) == ["settlement"] and today(client, SPECIALIST) == [] and today(client, MANAGER) == []
    assert state(client)["agreement"] is None and len(letters(client)) == before and get(client, f"/cases/{CASE}")["recoverable_minor"] == 24000000

    assert decide(client, p, COMPLIANCE, "reject", reason="The letter is not clear").status_code == 201
    assert offer(client)["status"] == "open" and len(letters(client)) == before and CASE not in server.X.deals and theirs(client)["agreement"] is None
    wait_stage(client, "negotiate", CASE)
    assert step(client, COMPLIANCE)["you"] and today(client, COMPLIANCE) == ["settlement"]


def test_after_the_signature_it_waits_for_the_manager_and_for_nobody_else(client):  # noqa: F811
    p, before = take(client), len(letters(client))
    assert check(client).status_code == 409 and sign(client, p).status_code == 201
    a = state(client)["agreement"]
    assert a["state"] == "manager" and a["ours"]["name"] == NAME and "user_id" not in a["ours"] and state(client)["draft"] is None
    assert len(letters(client)) == before and theirs(client)["agreement"] is None and get(client, f"/cases/{CASE}")["recoverable_minor"] == 24000000
    assert client.get(f"/other-side/agreement/{CASE}.pdf").status_code == 404
    assert sign(client, p).status_code == 409 and decide(client, p, COMPLIANCE, "reject", reason="x").status_code == 409
    for user in (SPECIALIST, LEGAL, FINANCE, COMPLIANCE):
        assert check(client, user=user).status_code == 403 and not step(client, user)["you"] and today(client, user) == []
    assert step(client, MANAGER)["you"] and today(client, MANAGER) == ["settlement"]
    assert ["Approve the settlement"] == [n["title"] for n in client.get("/notifications", headers=as_user(MANAGER)).json()["items"] if n["case_id"] == CASE]

    a = server.X.agreements[CASE]
    for key, value, said in (("text", a["text"].replace("1,80,000", "80,000"), "changed after it was signed"), ("ours", {**a["ours"], "at": (datetime.now(UTC) - timedelta(days=8)).isoformat()}, "older than 7 days")):
        right, a[key] = a[key], value
        assert said in check(client).json()["error"]["message"]
        a[key] = right
    assert check(client, "reject", " ").status_code == 400 and check(client, "reject", "Too low for us").status_code == 201
    a = state(client)["agreement"]
    assert a["state"] == "rejected" and a["check"]["reason"] == "Too low for us" and len(letters(client)) == before and CASE not in server.X.deals
    wait_stage(client, "negotiate", CASE)
    assert offer(client)["status"] == "open" and step(client, COMPLIANCE)["you"] and today(client, MANAGER) == []


def test_compliance_and_the_manager_agree_the_other_side_signs_and_then_it_pays(client):  # noqa: F811
    p, before = take(client), len(letters(client))
    letter = p["output"]["proposal"]
    assert sign(client, p, changed_output={**letter, "amount_minor": 1}).status_code == 400
    assert sign(client, p, name=" priya  DAS ", strokes=INK, changed_output={**letter, "letter_text": letter["letter_text"] + "\nThank you."}).status_code == 201
    assert check(client).status_code == 201 and check(client).status_code == 409 and sign(client, p).status_code == 409
    for _ in range(200):
        if len(letters(client)) > before:
            break
        server.time.sleep(0.05)
    assert len(letters(client)) == before + 1 and "Thank you." in letters(client)[0]["text"] and get(client, f"/cases/{CASE}")["recoverable_minor"] == 18000000
    given = next(x for x in server.X.records.approvals.values() if x.proposal_id == p["id"])
    assert given.approver_id == "U-5" and given.decision == "change"

    a = theirs(client)["agreement"]
    assert "Thank you." in server.STORE.proposal(p["id"])["output"]["letter_text"] and "Imran" not in json.dumps(a)
    assert a["to_sign"] and a["ours"]["name"] == "priya DAS" and a["ours"]["strokes"] == INK and "user_id" not in json.dumps(a)
    pay = {"case_id": CASE, "bank_reference": "AG-1", "amount_minor": 18000000}
    assert "Sign the settlement agreement first" in client.post("/other-side/payment", json=pay).json()["error"]["message"]
    wait_stage(client, "negotiate", CASE)
    assert "signature" in step(client, SPECIALIST)["title"]
    assert client.post("/other-side/sign", json={"case_id": CASE, "name": "Meera Joshi", "agree": False}).status_code == 400
    assert client.post("/other-side/sign", json={"case_id": CASE, "name": "Meera Joshi", "strokes": INK, "agree": True}).status_code == 201
    assert client.post("/other-side/sign", json={"case_id": CASE, "name": "Meera Joshi", "agree": True}).status_code == 409
    a = state(client)["agreement"]
    assert a["state"] == "complete" and a["theirs"]["name"] == "Meera Joshi" and agreement.code(a["text"]) == a["code"]
    assert client.get(f"/other-side/agreement/{CASE}.pdf").content.startswith(b"%PDF") and client.get(f"/cases/{CASE}/agreement.pdf", headers=as_user(COMPLIANCE)).content.startswith(b"%PDF")
    assert "agreement" in " ".join(x["text"] for x in post(client, "/assistant/ask", {"question": "Who signed the settlement agreement?", "case_id": CASE}).json()["answer"])

    assert client.post("/other-side/payment", json=pay).status_code == 202
    wait_stage(client, "closed", CASE)
    events = [(e["actor"], e["action"]) for e in reversed(get(client, f"/cases/{CASE}/events")["items"]) if e["action"].startswith("agreement")]
    assert events[-3:] == [("U-5", "agreement_signed"), ("U-2", "agreement_checked"), ("other_side", "agreement_signed")]
    assert get(client, "/history/check")["ok"] and client.get(f"/cases/{CASE}/report", headers=as_user(1)).status_code == 200


def test_it_is_saved():
    assert "agreements" in saving.PLAIN and json.loads(json.dumps(server.X.agreements)) == server.X.agreements
    assert agreement.same_name("asha  menon ", "Asha Menon") and not agreement.same_name("Asha", "Asha Menon")


def make_offer(client, case, amount=23000000):  # noqa: F811
    assert client.post("/other-side/offer", json={"case_id": case, "text": "We offer less.", "amount_minor": amount}).status_code == 202
    return pending(client, "reply_issue", case)


def test_if_compliance_keeps_asking_the_letter_goes_back_to_the_specialist(client):  # noqa: F811
    case = "C-1050"
    first = next((p for p in get(client, f"/cases/{case}/proposals")["items"] if p["status"] == "pending"), None)
    if first:
        assert decide(client, first, SPECIALIST).status_code == 201
        wait_stage(client, "negotiate", case)
    reply = make_offer(client, case)
    assert decide(client, reply, SPECIALIST).status_code == 409
    assert answer(client, "refuse", case, reason="Too low").status_code == 202
    assert offer(client, case) is None and step(client, SPECIALIST, case)["you"] and today(client, SPECIALIST, case) == ["reply_issue"] and today(client, COMPLIANCE, case) == []
    assert decide(client, reply, SPECIALIST).status_code == 201
    wait_stage(client, "negotiate", case)

    make_offer(client, case)                                                            # taken, then stopped, then refused: the answer is written again
    assert decide(client, take(client, case), COMPLIANCE, "reject", reason="No").status_code == 201
    wait_stage(client, "negotiate", case)
    for _ in range(100):
        if (r := answer(client, "refuse", case)).status_code == 202:
            break
        server.time.sleep(0.05)
    assert r.status_code == 202, r.text
    assert decide(client, pending(client, "reply_issue", case), SPECIALIST).status_code == 201
    wait_stage(client, "negotiate", case)


def test_going_to_court_takes_a_settlement_letter_back(client):  # noqa: F811
    case = "C-1050"
    make_offer(client, case)
    p = take(client, case)
    assert sign(client, p).status_code == 201
    court = post(client, f"/cases/{case}/court", {"reason": ""}, MANAGER).json()["court"]
    assert decide(client, {"id": court["proposal_id"]}, LEGAL).status_code == 201
    assert check(client, case=case).status_code == 409 and state(client, case=case)["agreement"] is None and theirs(client, case)["agreement"] is None
    assert client.post("/other-side/sign", json={"case_id": case, "name": "Meera Joshi", "agree": True}).status_code == 409
    assert not offer(client, case)["waiting"]
