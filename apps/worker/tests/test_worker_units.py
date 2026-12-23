"""Unit tests for the worker: stages, output checks, rule inputs and stub agents."""

import asyncio
import copy
from datetime import date

import pytest

from worker import agent_calls as agents, output_check, rule_inputs, stages
from worker.case_store import SAMPLE_CASE_ID, CaseStore


@pytest.fixture
def store():
    return CaseStore()


def approve_fault(store, pct=70):
    out = {"proposal": {"third_party_fault_pct": pct, "checklist": []}, "versions": {"prompt": "x", "model": "x"},
           "evidence": [{"document_id": "D-7", "page": 2, "fact": "Third party failed to give way at the junction"}]}
    pid = store.save_proposal(SAMPLE_CASE_ID, "liability", "fault_split", out)
    store.record_decision(pid, "approve")
    return pid


def agent_input(store, agent_task="default", extra=None):
    cf = store.case_file(SAMPLE_CASE_ID)
    cf.update(extra or {})
    rr = rule_inputs.compute(cf, (extra or {}).get("incoming_payment_id"))
    return {"case_id": SAMPLE_CASE_ID, "task": agent_task, "case_file": cf, "rule_results": rr}


# --- Rule inputs with the sample claim ------------------------------------------


def test_rule_results_before_fault_is_confirmed(store):
    rr = rule_inputs.compute(store.case_file(SAMPLE_CASE_ID), today=date(2026, 12, 23))
    assert rr == {"limitation_date": "2029-03-13", "limitation_passed": False, "currency": "INR",
                  "probability_pct": 60, "remaining_cost_minor": 800000}


def test_limitation_passed_after_the_date(store):
    assert rule_inputs.compute(store.case_file(SAMPLE_CASE_ID), today=date(2029, 3, 14))["limitation_passed"]


def test_approved_evidence_becomes_a_fact(store):
    approve_fault(store)
    facts = store.case_file(SAMPLE_CASE_ID)["facts"]
    assert [(f["document_id"], f["page"]) for f in facts] == [("D-7", 2)]


def test_rule_results_after_fault_is_confirmed(store):
    approve_fault(store)
    rr = rule_inputs.compute(store.case_file(SAMPLE_CASE_ID))
    assert rr["recoverable_minor"] == 12600000
    assert rr["expected_net_minor"] == 6760000


def test_changed_fault_split_is_used(store):
    out = {"proposal": {"third_party_fault_pct": 70, "checklist": []}, "versions": {"prompt": "x", "model": "x"},
           "evidence": []}
    pid = store.save_proposal(SAMPLE_CASE_ID, "liability", "fault_split", out)
    store.record_decision(pid, "change", {"third_party_fault_pct": 50, "checklist": []})
    assert rule_inputs.compute(store.case_file(SAMPLE_CASE_ID))["recoverable_minor"] == 9000000


def test_balance_after_partial_payment(store):
    approve_fault(store)
    store.add_payment(SAMPLE_CASE_ID, {"id": "PY-1", "case_id": SAMPLE_CASE_ID, "bank_reference": "UTR-1",
                                       "amount_minor": 10000000, "currency": "INR", "match_status": None})
    rr = rule_inputs.compute(store.case_file(SAMPLE_CASE_ID), "PY-1")
    assert rr["balance_minor"] == 2600000


# --- Stub agents pass the worker's own output check ------------------------------


@pytest.mark.parametrize("stage", ["detect", "check", "prove", "value", "demand"])
def test_stub_outputs_pass_the_check(store, stage):
    approve_fault(store)
    agent = stages.STAGE_AGENT[stage]
    data = agent_input(store, "demand" if stage == "demand" else "default")
    out = asyncio.run(agents.run_agent(agent, data))
    assert output_check.check_output(out, agent, SAMPLE_CASE_ID, data["case_file"], data["rule_results"]) == []


# --- The output check rejects bad output (Section 10) ----------------------------


def demand_output(store):
    approve_fault(store)
    data = agent_input(store, "demand")
    return asyncio.run(agents.run_agent("negotiation", data)), data


def check(out, data, agent="negotiation"):
    return output_check.check_output(out, agent, SAMPLE_CASE_ID, data["case_file"], data["rule_results"])


def test_changed_rule_amount_is_rejected(store):
    out, data = demand_output(store)
    out["proposal"]["amount_minor"] = 1000000
    assert any("not an amount from rule_results" in p for p in check(out, data))


def test_missing_document_is_rejected(store):
    out, data = demand_output(store)
    out["evidence"].append({"document_id": "D-404", "page": 1, "fact": "invented"})
    assert any("missing document D-404" in p for p in check(out, data))


def test_extra_or_missing_fields_are_rejected(store):
    out, data = demand_output(store)
    bad = copy.deepcopy(out)
    bad["proposal"]["accepted"] = True
    assert check(bad, data)
    bad = copy.deepcopy(out)
    del bad["versions"]
    assert check(bad, data)


def test_wrong_agent_or_case_is_rejected(store):
    out, data = demand_output(store)
    assert check(out, data, agent="payment")
    out["case_id"] = "C-9999"
    assert any("different case" in p for p in check(out, data))


def test_float_money_is_rejected(store):
    out, data = demand_output(store)
    out["proposal"]["amount_minor"] = 12600000.0
    assert check(out, data)


def test_blocked_output_shape_is_valid(store):
    blocked = output_check.blocked_output(SAMPLE_CASE_ID, "negotiation", ["x"])
    assert output_check.check_output(blocked, "negotiation", SAMPLE_CASE_ID, {}, {}) == []


# --- C2's real agents pass the worker check (early C2 <-> D integration) ------------


def test_real_negotiation_agent_output_passes(store, monkeypatch):
    from agents.llm import ScriptedModelClient, set_model_client

    monkeypatch.setattr(agents.settings, "REAL_AGENTS", {"negotiation"})
    approve_fault(store)
    data = agent_input(store, "demand")
    fact = data["case_file"]["facts"][0]
    set_model_client(ScriptedModelClient({"negotiation": {
        "letter_body": f"{fact['value']} ({fact['document_id']}, page {fact['page']}). Please pay {{{{amount}}}}.",
        "fact_ids": [fact["id"]]}}))
    try:
        out = asyncio.run(agents.run_agent("negotiation", data))
    finally:
        set_model_client(None)
    assert out["status"] == "needs_review"
    assert out["proposal"]["amount_minor"] == 12600000
    assert check(out, data) == []


def test_real_payment_agent_output_passes(store, monkeypatch):
    monkeypatch.setattr(agents.settings, "REAL_AGENTS", {"payment"})
    approve_fault(store)
    store.add_demand(SAMPLE_CASE_ID, {"case_id": SAMPLE_CASE_ID, "amount_minor": 12600000, "currency": "INR",
                                      "status": "sent", "sent_at": "2026-11-02T10:00:00+00:00"})
    store.add_payment(SAMPLE_CASE_ID, {"id": "PY-1", "case_id": SAMPLE_CASE_ID, "bank_reference": "UTR-1",
                                       "amount_minor": 12600000, "currency": "INR", "match_status": None})
    data = agent_input(store, extra={"incoming_payment_id": "PY-1"})
    out = asyncio.run(agents.run_agent("payment", data))
    assert out["proposal"]["match"] == "full"
    assert check(out, data, agent="payment") == []


# --- Stage transitions -------------------------------------------------------------


def out(status="ready", **proposal):
    return {"status": status, "proposal": proposal}


@pytest.mark.parametrize("stage, output, kind, target", [
    ("detect", out(recovery_flag=True), "advance", "check"),
    ("detect", out(recovery_flag=False, reason="no third party"), "stop", None),
    ("check", out(result="eligible"), "advance", "prove"),
    ("check", out(result="not_eligible", clause="7"), "stop", None),
    ("check", out(result="unclear"), "wait", None),
    ("prove", out("needs_review", third_party_fault_pct=70), "wait", None),
    ("value", out(recommendation="pursue"), "advance", "demand"),
    ("value", out(recommendation="write_off"), "wait", None),
    ("demand", out("needs_review", kind="demand"), "wait", None),
    ("payment", out("ready", match="full"), "close", None),
    ("payment", out("needs_review", match="partial"), "wait", None),
    ("demand", {"status": "blocked", "proposal": {}}, "hold", None),
])
def test_after_agent(stage, output, kind, target):
    step = stages.after_agent(stage, output)
    assert step.kind == kind
    assert step.stage == target


def test_stops_only_at_detect_check_or_value():
    for stage, output in [("detect", out(recovery_flag=False, reason="r")),
                          ("check", out(result="not_eligible", clause="c"))]:
        assert stages.after_agent(stage, output).kind == "stop"
    assert stages.after_decision("value", "write_off", "approve", {}).kind == "stop"


@pytest.mark.parametrize("decision_type, decision, proposal, kind, target", [
    ("fault_split", "approve", {}, "advance", "value"),
    ("fault_split", "change", {}, "advance", "value"),
    ("fault_split", "reject", {}, "hold", None),
    ("write_off", "reject", {}, "advance", "demand"),
    ("demand_issue", "approve", {}, "send", "negotiate"),
    ("reply_issue", "approve", {}, "send", "negotiate"),
    ("payment_mismatch", "approve", {"match": "partial"}, "advance", "negotiate"),
    ("eligibility_unclear", "reject", {}, "stop", None),
])
def test_after_decision(decision_type, decision, proposal, kind, target):
    step = stages.after_decision("any", decision_type, decision, proposal)
    assert step.kind == kind
    assert step.stage == target


def test_events_are_insert_only(store):
    store.add_event(SAMPLE_CASE_ID, "test", "a", {})
    assert not hasattr(store, "update_event") and not hasattr(store, "delete_event")
