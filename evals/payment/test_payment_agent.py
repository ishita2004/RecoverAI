"""Evals for the payment agent: Section 14 test cases 5 to 7, plus guards and contract."""

import asyncio

import sample_case as s

from agents.payment import agent
from agents.runtime import Orchestrator, check_output, decision_type_for
from agents.schemas import AgentName, Demand


def run(cf, balance_minor):
    rr = s.rule_results() if balance_minor is None else s.rule_results(balance_minor=balance_minor)
    if balance_minor is None:
        rr.pop("balance_minor", None)
    data = s.agent_input("default", cf, rr)
    out = asyncio.run(agent.run(data))
    result = check_output(out, data, AgentName.payment)   # C1's shared Section 10 check
    assert result.ok, result.errors
    return out


# --- Test case 5: full payment --------------------------------------------


def test_5_full_payment():
    out = run(s.with_payment(12600000), balance_minor=0)
    assert out.status == "ready"
    assert out.proposal == {"payment_id": "PY-1", "demand_id": "DM-1", "match": "full", "balance_minor": 0}
    assert out.evidence[0].document_id == "D-21"
    assert decision_type_for(out) is None


# --- Test case 6: partial payment -----------------------------------------


def test_6_partial_payment_keeps_balance_from_rules():
    out = run(s.with_payment(10000000), balance_minor=2600000)
    assert out.status == "needs_review"
    assert out.proposal["match"] == "partial"
    assert out.proposal["balance_minor"] == 2600000
    assert decision_type_for(out) == "payment_mismatch"


# --- Test case 7: unknown payment -----------------------------------------


def test_7_receipt_with_no_matching_demand_is_unmatched():
    out = run(s.with_payment(5000000, demands=[]), balance_minor=12600000)
    assert out.status == "needs_review"
    assert out.proposal["match"] == "unmatched"
    assert out.proposal["demand_id"] is None
    assert out.conflicts
    assert decision_type_for(out) == "payment_mismatch"


# --- Guards ----------------------------------------------------------------


def test_never_guesses_between_two_demands():
    cf = s.with_payment(12600000)
    cf.candidate_demands = [
        Demand(id="DM-1", case_id="C-1042", amount_minor=12600000, status="sent", sent_at="2026-11-02T10:00:00Z"),
        Demand(id="DM-8", case_id="C-2001", amount_minor=12600000, status="sent", sent_at="2026-11-05T10:00:00Z"),
    ]
    out = run(cf, balance_minor=0)
    assert out.proposal["match"] == "unmatched"
    assert "DM-1" in out.conflicts[0] and "DM-8" in out.conflicts[0]


def test_receipt_matching_another_case_is_unmatched():
    cf = s.with_payment(12600000)
    cf.candidate_demands = [Demand(id="DM-8", case_id="C-2001", amount_minor=1, status="sent", sent_at="x")]
    assert run(cf, balance_minor=0).proposal["match"] == "unmatched"


def test_unsent_demand_does_not_count():
    draft = [Demand(id="DM-2", case_id="C-1042", amount_minor=12600000, status="draft")]
    assert run(s.with_payment(12600000, demands=draft), balance_minor=0).proposal["match"] == "unmatched"


def test_other_currency_is_unmatched():
    assert run(s.with_payment(12600000, currency="USD"), balance_minor=0).proposal["match"] == "unmatched"


def test_unreadable_receipt_is_blocked():
    assert run(s.with_payment(None), balance_minor=0).status == "blocked"
    assert run(s.with_payment(12600000, bank_reference=""), balance_minor=0).status == "blocked"


def test_blocked_without_balance_from_rules():
    out = run(s.with_payment(10000000), balance_minor=None)
    assert out.status == "blocked"
    assert out.proposal == {}


def test_no_model_is_used():
    assert run(s.with_payment(12600000), balance_minor=0).versions.model == "none"


def test_runs_through_the_orchestrator():
    data = s.agent_input("default", s.with_payment(12600000), s.rule_results(balance_minor=0))
    out = asyncio.run(Orchestrator(max_attempts=1).run(AgentName.payment, data))
    assert out.proposal["match"] == "full"
