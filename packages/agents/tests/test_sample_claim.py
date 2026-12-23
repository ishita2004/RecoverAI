"""The shared sample claim C-1042 through all four agents (Section 12)."""

from asyncio import run

from agents.runtime import decision_type_for
from agents.schemas import AgentStatus, Stage


def _run_stage(orchestrator, case_file, rule_results, stage):
    case_file.case.stage = stage
    return run(orchestrator.run_next(case_file, rule_results))


def test_detection_flags_the_claim_with_proof(model, orchestrator, case_file, rule_results):
    out = _run_stage(orchestrator, case_file, rule_results, Stage.detect)

    assert out.status == AgentStatus.ready
    assert out.proposal["recovery_flag"] is True
    assert out.proposal["third_party_name"] == "Ravi Sample"
    assert any(e.document_id == "D-7" and e.page == 2 for e in out.evidence)


def test_eligibility_is_eligible_under_clause_9(model, orchestrator, case_file, rule_results):
    out = _run_stage(orchestrator, case_file, rule_results, Stage.check)

    assert out.status == AgentStatus.ready
    assert out.proposal == {"result": "eligible", "clause": "Clause 9 Subrogation"}
    assert decision_type_for(out) is None


def test_liability_suggests_70_and_needs_specialist(model, orchestrator, case_file, rule_results):
    out = _run_stage(orchestrator, case_file, rule_results, Stage.prove)

    assert out.status == AgentStatus.needs_review
    assert out.proposal["third_party_fault_pct"] == 70
    assert {"item": "Police report", "available": True} in out.proposal["checklist"]
    assert out.conflicts == ["Witness 2 gives a different signal colour"]
    assert decision_type_for(out) == "fault_split"


def test_valuation_uses_rule_amounts_only(model, orchestrator, case_file, rule_results):
    out = _run_stage(orchestrator, case_file, rule_results, Stage.value)

    assert out.status == AgentStatus.ready
    assert out.proposal["recommendation"] == "pursue"
    assert "₹1,26,000" in out.proposal["explanation"]   # recoverable 12600000
    assert "₹67,600" in out.proposal["explanation"]     # expected net 6760000


def test_closed_case_runs_no_agent(model, orchestrator, case_file, rule_results):
    case_file.case.stage = Stage.closed
    assert run(orchestrator.run_next(case_file, rule_results)) is None
