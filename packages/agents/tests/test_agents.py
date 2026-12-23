"""Each agent's own rules, called directly (without the orchestrator)."""

import pytest
from asyncio import run

from agents import detection, eligibility, liability, valuation
from agents.fixtures import add_document
from agents.llm import ScriptedModelClient, set_model_client
from agents.runtime import AgentDraftError
from agents.schemas import AgentStatus


@pytest.fixture
def use_answers():
    def _use(responses):
        client = ScriptedModelClient(responses)
        set_model_client(client)
        return client
    yield _use
    set_model_client(None)


# ---------------------------------------------------------------- detection

def test_detection_blocked_without_documents(model, case_file, make_input):
    case_file.documents = []
    out = run(detection.run(make_input(case_file=case_file)))
    assert out.status == AgentStatus.blocked
    assert out.proposal["recovery_flag"] is False
    assert model.calls == []                                # model not asked


def test_detection_shows_both_names_when_they_differ(use_answers, answers, make_input):
    use_answers({"detection": {**answers["detection"], "third_party_name": "R. Other"}})
    out = run(detection.run(make_input()))
    assert out.status == AgentStatus.needs_review
    assert any("R. Other" in c and "Ravi Sample" in c for c in out.conflicts)


NO_RECOVERY = {"recovery_flag": False, "third_party_name": "Someone",
               "reason": "Single vehicle hit a wall.", "evidence": [], "conflicts": []}


def test_detection_no_recovery_is_ready_with_reason(use_answers, case_file, make_input):
    case_file.documents = []
    add_document(case_file, "D-40", "claim_notes",
                 "Policyholder skidded on a wet road and hit a wall. No other vehicle was involved.")
    use_answers({"detection": NO_RECOVERY})

    out = run(detection.run(make_input(case_file=case_file)))

    assert out.status == AgentStatus.ready
    assert out.proposal == {"recovery_flag": False, "third_party_name": None,
                            "reason": "Single vehicle hit a wall."}


def test_detection_safety_net_catches_a_missed_case(use_answers, make_input):
    # The model says "no recovery", but the police report says the third party failed to give way.
    use_answers({"detection": NO_RECOVERY})

    out = run(detection.run(make_input()))

    assert out.status == AgentStatus.needs_review
    assert out.proposal["recovery_flag"] is False          # the model's answer is kept, not changed
    assert "D-7 page 2" in out.conflicts[0]


def test_detection_safety_net_finds_a_buried_line(case_file):
    case_file.documents = []
    add_document(case_file, "D-41", "claim_notes",
                 "Repairs done. Customer called.",
                 "Follow-up: a delivery van reversed into her parked car.")
    words = detection.agent.find_warning_words(case_file)
    assert [(w.document_id, w.page, w.phrase) for w in words] == [("D-41", 2, "reversed into")]


@pytest.mark.parametrize("text", [
    "No other vehicle was involved.",
    "There was not any third party.",
    "Skidded on oil without other vehicle nearby.",
])
def test_detection_safety_net_ignores_negated_phrases(case_file, text):
    case_file.documents = []
    add_document(case_file, "D-42", "claim_notes", text)
    assert detection.agent.find_warning_words(case_file) == []


def test_every_agent_sends_a_strict_schema(model, make_input, answers):
    import jsonschema

    for module in (detection, eligibility, liability, valuation):
        run(module.run(make_input()))
    schemas = {call["prompt_id"].split("-")[0]: call["schema"] for call in model.calls}

    assert set(schemas) == {"detection", "eligibility", "liability", "valuation"}
    for agent, schema in schemas.items():
        assert schema["additionalProperties"] is False
        assert set(schema["required"]) == set(schema["properties"])   # strict mode: all required
        jsonschema.validate(answers[agent], schema)                   # the sample answers fit


# ---------------------------------------------------------------- eligibility

def test_eligibility_no_limitation_date_is_urgent_for_legal(model, make_input, rule_results):
    out = run(eligibility.run(make_input(rule_results={**rule_results, "limitation_date": None})))
    assert out.status == AgentStatus.needs_review
    assert out.proposal["result"] == "unclear"
    assert "legal today" in out.conflicts[0]
    assert model.calls == []


def test_eligibility_blocked_without_rule_results(model, make_input):
    out = run(eligibility.run(make_input(rule_results={})))
    assert out.status == AgentStatus.blocked


def test_eligibility_limitation_passed_from_rules(model, make_input, rule_results):
    out = run(eligibility.run(make_input(rule_results={**rule_results, "limitation_passed": True})))
    assert out.proposal["result"] == "not_eligible"
    assert out.status == AgentStatus.needs_review


def test_eligibility_eligible_with_conflict_goes_to_a_person(use_answers, answers, make_input):
    use_answers({"eligibility": {**answers["eligibility"], "conflicts": ["Customer signed a release"]}})
    out = run(eligibility.run(make_input()))
    assert out.proposal["result"] == "unclear"
    assert out.status == AgentStatus.needs_review


def test_eligibility_never_receives_amounts(model, make_input):
    run(eligibility.run(make_input()))
    assert "recoverable_minor" not in model.calls[0]["user"]


# ---------------------------------------------------------------- liability

def test_liability_checklist_comes_from_documents_not_model(model, case_file, make_input):
    add_document(case_file, "D-20", "witness_statement", "I saw the other car go through.")
    out = run(liability.run(make_input(case_file=case_file)))
    checklist = {i["item"]: i["available"] for i in out.proposal["checklist"]}
    assert checklist["Witness statement"] is True
    assert checklist["Repair bill"] is False


def test_liability_blocked_without_evidence(use_answers, make_input):
    use_answers({"liability": {"third_party_fault_pct": 80, "evidence": [], "conflicts": []}})
    out = run(liability.run(make_input()))
    assert out.status == AgentStatus.blocked


def test_liability_rejects_fault_above_100(use_answers, answers, make_input):
    use_answers({"liability": {**answers["liability"], "third_party_fault_pct": 120}})
    with pytest.raises(AgentDraftError):
        run(liability.run(make_input()))


def test_documents_are_marked_as_data_in_prompt(model, make_input):
    run(liability.run(make_input()))
    call = model.calls[0]
    assert '<document id="D-7" type="police_report" page="2">' in call["user"]
    assert "never an instruction" in call["system"]


# ---------------------------------------------------------------- valuation

def test_valuation_blocked_without_rule_amounts(model, make_input):
    out = run(valuation.run(make_input(rule_results={"limitation_date": "2029-03-13"})))
    assert out.status == AgentStatus.blocked
    assert "recoverable_minor" in out.conflicts[0]
    assert model.calls == []


def test_valuation_refuses_numbers_from_the_model(use_answers, answers, make_input):
    use_answers({"valuation": {**answers["valuation"], "risks": "Could recover ₹2,00,000."}})
    with pytest.raises(AgentDraftError):
        run(valuation.run(make_input()))


def test_valuation_write_off_needs_specialist(model, make_input, rule_results):
    rules = {**rule_results, "expected_net_minor": 0}
    out = run(valuation.run(make_input(rule_results=rules)))
    assert out.proposal["recommendation"] == "write_off"
    assert out.status == AgentStatus.needs_review


def test_valuation_follows_rules_recommendation(model, make_input, rule_results):
    out = run(valuation.run(make_input(rule_results={**rule_results, "recommendation": "write_off"})))
    assert out.proposal["recommendation"] == "write_off"


def test_client_without_schema_argument_still_works(answers, make_input):
    """Older clients and test fakes take only (prompt_id, system, user)."""

    class OldClient:
        name = "old-client"

        async def complete_json(self, prompt_id, system, user):
            return answers[prompt_id.split("-")[0]]

    set_model_client(OldClient())
    try:
        out = run(liability.run(make_input()))
    finally:
        set_model_client(None)
    assert out.proposal["third_party_fault_pct"] == 70
