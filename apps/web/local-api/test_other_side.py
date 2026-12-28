"""The demo page where a person plays the other side."""

from test_server import as_user, client, decide, get, pending, wait_stage  # noqa: F401  (client is a fixture)

import server


def view(client, case):  # noqa: F811
    return next((c for c in client.get("/other-side/inbox").json()["cases"] if c["case_id"] == case), None)


def test_the_page_uses_the_look_of_the_website_and_serves_nothing_else(client):  # noqa: F811
    page = client.get("/other-side")
    assert page.status_code == 200 and page.headers["X-Frame-Options"] == "DENY" and "innerHTML" not in page.text
    assert client.get("/other-side/style.css").content == (server.WEB / "src/styles.css").read_bytes()
    assert client.get("/fonts/sans.woff2").headers["content-type"] == "font/woff2"
    for path in ("/other-side/server.py", "/fonts/..%2f..%2fpackage.json", "/other-side/.env", "/fonts/other.woff2"):
        assert client.get(path).status_code == 404, path


def test_the_whole_talk_from_the_letter_to_the_last_payment(client):  # noqa: F811
    assert view(client, "C-1042") is None                                            # no letter was sent yet
    assert decide(client, pending(client, "fault_split")).status_code == 201
    assert decide(client, pending(client, "demand_issue")).status_code == 201
    wait_stage(client, "negotiate")
    v = view(client, "C-1042")
    assert v["state"] == "yours" and v["open_minor"] == 12600000 and [m["kind"] for m in v["talk"]] == ["send_demand"] and v["name"]
    assert client.post("/other-side/reply", json={"case_id": "C-1042", "text": "We <b>do not</b> agree."}).status_code == 202
    v = view(client, "C-1042")
    assert v["state"] == "theirs" and v["talk"][-1] == {**v["talk"][-1], "from": "us", "kind": "reply", "text": "We <b>do not</b> agree."}
    assert decide(client, pending(client, "reply_issue")).status_code == 201
    for _ in range(100):
        if view(client, "C-1042")["state"] == "yours":
            break
    assert client.post("/other-side/payment", json={"case_id": "C-1042", "bank_reference": "OS-1", "amount_minor": 12600001}).status_code == 409
    assert client.post("/other-side/payment", json={"case_id": "C-1042", "bank_reference": "OS-1", "amount_minor": 2600000}).status_code == 202
    assert view(client, "C-1042")["open_minor"] == 10000000                          # also before a person checked it
    assert decide(client, pending(client, "payment_mismatch"), user=4).status_code == 201
    wait_stage(client, "negotiate")
    assert client.post("/other-side/payment", json={"case_id": "C-1042", "bank_reference": "OS-2", "amount_minor": 10000000}).status_code == 202
    wait_stage(client, "closed")
    v = view(client, "C-1042")
    assert v["state"] == "done" and v["paid_minor"] == 12600000 and [m["kind"] for m in v["talk"]] == ["send_demand", "reply", "send_reply", "payment", "payment"]
    assert get(client, "/cases/C-1042")["recovered_minor"] == 12600000 and as_user(1)
