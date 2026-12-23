"""Problems found in review: payments above the balance, forgotten payments and missed time limits. No AI model."""

from datetime import date, timedelta

from test_sample_cases import client, pay  # noqa: F401  (client is a fixture)
from test_server import get, pending, reject, wait_stage

import server


def test_the_demo_page_refuses_more_than_is_open(client):  # noqa: F811
    # C-1019 has Rs 90,000 open, and a payment of Rs 60,000 on it waits for finance.
    body = {"case_id": "C-1019", "bank_reference": "TOO-MUCH", "amount_minor": 3000100}
    r = client.post("/other-side/payment", json=body)
    assert r.status_code == 409 and "Rs 30,000" in r.json()["error"]["message"]


def test_a_payment_is_counted_after_the_waiting_reply_is_rejected(client):  # noqa: F811
    waiting = pending(client, "reply_issue", "C-1031")
    pay(client, "C-1031", 24000000, "PAID-EARLY")
    reject(client, waiting, "Not now")
    wait_stage(client, "closed", "C-1031")
    assert get(client, "/cases/C-1031")["recovered_minor"] == 24000000


def test_a_case_stopped_after_its_time_limit_counts_as_missed(client, monkeypatch):  # noqa: F811
    before = get(client, "/metrics/portfolio")["missed_cases"]
    case = server.STORE._cases["C-1022"]
    case = case.get("case", case) if isinstance(case, dict) else case
    monkeypatch.setitem(case, "limitation_date", (date.today() - timedelta(days=400)).isoformat())
    assert get(client, "/metrics/portfolio")["missed_cases"] == before + 1
