"""Connectors tests: the approval guard, send-once and the mock inbox,
using the sample claim C-1042 (all data invented)."""

from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from connectors import guard
from connectors.app import create_app
from connectors.mock_systems import MockSystems
from connectors.payload_hash import payload_hash
from connectors.records import Approval, InMemoryRecords, Proposal, User

NOW = datetime(2026, 12, 23, 10, 0, tzinfo=UTC)

DEMAND = {
    "kind": "demand",
    "recipient": "PT-2",
    "amount_minor": 12600000,
    "currency": "INR",
    "letter_text": "Dear Sample Mutual Insurance, ... We ask you to pay ₹1,26,000.",
    "attachment_ids": ["D-7"],
}


def approval(id, proposal_id, approver_id, payload, decision="approve", expires=NOW + timedelta(days=7)):
    return Approval(id=id, proposal_id=proposal_id, approver_id=approver_id, decision=decision,
                    reason="ok", payload_hash=payload_hash(payload), expires_at=expires)


@pytest.fixture
def records():
    r = InMemoryRecords()
    for u in [
        User("U-1", "spec@example.test", "Spec One", "specialist", 0),
        User("U-2", "legal@example.test", "Legal One", "legal", 0),
        User("U-3", "mgr@example.test", "Manager One", "manager", 20000000),
        User("U-4", "fin@example.test", "Finance One", "finance", 0),
        User("U-5", "low@example.test", "Manager Low", "manager", 100),
    ]:
        r.users[u.id] = u
    r.proposals["P-10"] = Proposal("P-10", "C-1042", "negotiation", "demand_issue", DEMAND, "approved")
    r.approvals["A-1"] = approval("A-1", "P-10", "U-1", DEMAND)
    return r


@pytest.fixture
def systems():
    return MockSystems()


@pytest.fixture
def client(records, systems):
    return TestClient(create_app(records, systems, clock=lambda: NOW, mock_endpoints=True))


def send(client, approval_id="A-1", action_type="send_demand", payload=DEMAND, key=None):
    body = {"approval_id": approval_id, "action_type": action_type,
            "unique_key": key or f"{action_type}:{approval_id}", "payload": payload}
    return client.post("/actions", json=body)


# --- Phase 4 goal: an approved letter reaches the mock inbox ----------------


def test_approved_demand_reaches_mock_inbox(client):
    r = send(client)
    assert r.status_code == 200
    assert r.json() == {"status": "sent", "reason": None}
    inbox = client.get("/mock/inbox").json()["items"]
    assert len(inbox) == 1
    assert inbox[0]["payload"]["amount_minor"] == 12600000


# --- Final checks (Section 13) at the connector level ------------------------


def test_refused_send_without_approval(client):
    r = send(client, approval_id="A-404")
    assert r.status_code == 403
    assert r.json() == {"status": "refused", "reason": "approval_not_found"}
    assert client.get("/mock/inbox").json()["items"] == []


def test_refused_send_after_edited_letter(client):
    edited = dict(DEMAND, letter_text=DEMAND["letter_text"] + " Also pay ₹50,000 costs.")
    r = send(client, payload=edited)
    assert r.json() == {"status": "refused", "reason": "payload_hash_mismatch"}
    assert client.get("/mock/inbox").json()["items"] == []


def test_no_duplicate_send(client):
    assert send(client).json()["status"] == "sent"
    second = send(client)
    assert second.json() == {"status": "sent", "reason": "already_sent"}
    assert len(client.get("/mock/inbox").json()["items"]) == 1


# --- Other guard checks -------------------------------------------------------


def test_rejected_approval_refused(client, records):
    records.approvals["A-1"].decision = "reject"
    assert send(client).json()["reason"] == "approval_rejected"


def test_expired_approval_refused(client, records):
    records.approvals["A-1"].expires_at = NOW
    assert send(client).json()["reason"] == "approval_expired"


def test_approver_without_authority_refused(client, records):
    records.approvals["A-1"].approver_id = "U-4"  # finance cannot approve a demand
    assert send(client).json()["reason"] == "approver_not_authorised"


def test_action_must_fit_the_approved_decision(client):
    r = send(client, action_type="post_payment")
    assert r.json()["reason"] == "action_not_allowed_for_decision"


def test_unique_key_must_belong_to_the_approval(client):
    r = send(client, key="send_demand:A-999")
    assert r.json()["reason"] == "unique_key_does_not_match"


def test_reminder_uses_the_demand_approval(client):
    r = send(client, action_type="send_reminder", key="send_reminder:A-1:1")
    assert r.json()["status"] == "sent"


def test_unknown_fields_are_rejected(client):
    body = {"approval_id": "A-1", "action_type": "send_demand", "unique_key": "send_demand:A-1",
            "payload": DEMAND, "force": True}
    assert client.post("/actions", json=body).status_code == 422


def test_failed_delivery_can_be_retried(client, systems):
    calls = {"n": 0}
    original = systems.mailbox.deliver

    def flaky(*args):
        calls["n"] += 1
        if calls["n"] == 1:
            raise ConnectionError("mock outage")
        original(*args)

    systems.mailbox.deliver = flaky
    assert send(client).json() == {"status": "failed", "reason": "ConnectionError"}
    assert send(client).json() == {"status": "sent", "reason": None}
    assert len(client.get("/mock/inbox").json()["items"]) == 1


def test_settlement_needs_authority_for_the_amount(client, records):
    settlement = dict(DEMAND, kind="settlement", amount_minor=11000000)
    records.proposals["P-20"] = Proposal("P-20", "C-1042", "negotiation", "settlement", settlement, "approved")
    records.approvals["A-20"] = approval("A-20", "P-20", "U-5", settlement)   # limit 100 paise
    records.approvals["A-21"] = approval("A-21", "P-20", "U-3", settlement)   # limit ₹2,00,000
    assert send(client, "A-20", "send_reply", settlement).json()["reason"] == "approver_not_authorised"
    assert send(client, "A-21", "send_reply", settlement).json()["status"] == "sent"


def test_legal_action_needs_legal_and_manager(records, monkeypatch):
    # No action type maps to legal_action yet (open question), so test the guard directly.
    monkeypatch.setitem(guard.ALLOWED_DECISIONS, "update_claim", frozenset({"legal_action"}))
    payload = {"case_id": "C-1042", "action": "start_proceedings"}
    records.proposals["P-30"] = Proposal("P-30", "C-1042", "negotiation", "legal_action", payload, "approved")
    records.approvals["A-30"] = approval("A-30", "P-30", "U-2", payload)  # legal

    def check():
        return guard.check_action(records, "A-30", "update_claim", "update_claim:A-30", payload, NOW)

    assert check().reason == "second_approval_missing"
    records.approvals["A-31"] = approval("A-31", "P-30", "U-3", payload)  # manager
    assert check().allowed


def test_update_claim_refused_until_decided(client):
    assert send(client, action_type="update_claim").json()["reason"] == "action_not_allowed_for_decision"


def test_payload_hash_is_sorted_compact_utf8():
    assert payload_hash({"b": 1, "a": "₹"}) == payload_hash({"a": "₹", "b": 1})
    import hashlib
    assert payload_hash({"b": 1, "a": "x"}) == hashlib.sha256(b'{"a":"x","b":1}').hexdigest()
