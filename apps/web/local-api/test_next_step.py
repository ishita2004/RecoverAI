"""The message at the top of a case: what it waits for and who must act."""

import time

from test_server import as_user, client, decide, get, pending, reject, wait_stage  # noqa: F401  (client is a fixture)


def step(client, user=1, case="C-1042"):  # noqa: F811
    r = client.get(f"/cases/{case}/next", headers=as_user(user))
    assert r.status_code == 200, r.text
    return r.json()["step"]


def wait_kind(client, kind, user=1):  # noqa: F811
    for _ in range(100):
        if (s := step(client, user)) and s["kind"] == kind:
            return s
        time.sleep(0.05)
    raise AssertionError(step(client, user))


def test_the_message_follows_a_case_that_was_paid_while_a_letter_was_open(client):  # noqa: F811
    p = pending(client, "fault_split")
    mine, other = step(client), step(client, user=4)
    assert mine["you"] and mine["title"] == "Decide who was at fault" and mine["proposal_id"] == p["id"]
    assert not other["you"] and other["who"] == [{"name": "Asha Menon", "role": "specialist"}]
    reject(client, p, "Look again")
    assert wait_kind(client, "stuck")["title"].startswith("A person said no")
    assert client.post("/cases/C-1042/try-again", headers=as_user(1), json={"proposal_id": p["id"], "how": "agent"}).status_code == 202
    assert decide(client, pending(client, "fault_split")).status_code == 201
    assert decide(client, pending(client, "demand_issue")).status_code == 201
    wait_stage(client, "negotiate")
    assert wait_kind(client, "other_side")["who"] == []

    assert client.post("/other-side/offer", json={"case_id": "C-1042", "text": "We offer Rs 10,000.", "amount_minor": 1000000}).status_code == 202
    letter = pending(client, "reply_issue")
    s = step(client)
    assert "They offer ₹10,000." in s["text"] and not s["you"] and [w["role"] for w in s["who"]] == ["compliance"]
    offer = client.get("/cases/C-1042/extras", headers=as_user(5)).json()["offer"]["id"]
    assert client.post(f"/cases/C-1042/offers/{offer}/refuse", headers=as_user(5), json={"reason": ""}).status_code == 202
    assert client.post("/other-side/reply", json={"case_id": "C-1042", "text": "We agree and will pay soon."}).status_code == 202
    assert "something newer" in step(client)["text"]
    for ref, amount in (("N-1", 10000000), ("N-2", 2600000)):
        assert client.post("/other-side/payment", json={"case_id": "C-1042", "bank_reference": ref, "amount_minor": amount}).status_code == 202
    s = step(client)
    assert s["text"].startswith("₹1,26,000 has already arrived.") and "you can reject the letter" in s["text"]

    reject(client, letter, "They paid")
    pay = pending(client, "payment_mismatch")
    s = step(client, user=4)
    assert s["you"] and s["text"] == "₹1,00,000 arrived. ₹26,000 is still open after it. Another ₹26,000 has arrived too. It is checked right after this one."
    assert step(client)["who"] == [{"name": "Tom Dsouza", "role": "finance"}] and s["proposal_id"] == pay["id"]
    assert decide(client, pay, user=4).status_code == 201


def test_every_case_has_a_message_or_is_over(client):  # noqa: F811
    cases = get(client, "/cases")["items"]
    for c in cases:
        s = step(client, case=c["id"])
        if c["stage"] in ("closed", "stopped"):
            assert s is None
        elif c["id"] != "C-1042":  # the test above may still move it
            assert s and s["title"] and s["text"], c
    assert client.get("/cases/C-1/next", headers=as_user(1)).status_code == 404 and client.get(f"/cases/{cases[0]['id']}/next").status_code == 401
