"""Contract test: agent inputs and outputs match contracts/ (contract 1.0, Role B).

Uses B's schemas in contracts/agents/ with their $refs to common.schema.json
and enums.json. If contracts/ is missing (running this package on its own),
falls back to our mock copy in packages/agents/contract_mock/.
"""

import json
from asyncio import run
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator, FormatChecker
from pydantic import ValidationError

from agents.schemas import PROPOSAL_MODELS, AgentInput, AgentName, AgentOutput, Stage

REPO = Path(__file__).resolve().parents[3]
CONTRACTS = REPO / "contracts"
EXAMPLES = CONTRACTS / "examples"
MOCK = REPO / "packages" / "agents" / "contract_mock" / "agent_output.schema.json"
BASE = "https://contracts.recoverai.invalid/"
HAVE_CONTRACTS = (CONTRACTS / "agents" / "agent_output.schema.json").exists()

SECTION_10_EXAMPLE = {
    "case_id": "C-1042",
    "agent": "liability",
    "status": "needs_review",
    "proposal": {"third_party_fault_pct": 70, "checklist": []},
    "evidence": [{"document_id": "D-7", "page": 2, "fact": "Third party failed to give way"}],
    "conflicts": ["Witness 2 gives a different signal colour"],
    "versions": {"prompt": "liability-3", "model": "configured-model"},
}


def _validator(name: str) -> Draft202012Validator:
    """B's schema `agents/<name>.schema.json`, with all its references resolved."""
    if not HAVE_CONTRACTS:
        return Draft202012Validator(json.loads(MOCK.read_text(encoding="utf-8")))

    from referencing import Registry, Resource

    resources = []
    for path in CONTRACTS.rglob("*.json"):
        doc = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(doc, dict) and "$id" in doc:
            resources.append((doc["$id"], Resource.from_contents(doc)))
    return Draft202012Validator({"$ref": f"{BASE}agents/{name}.schema.json"},
                                registry=Registry().with_resources(resources),
                                format_checker=FormatChecker())


@pytest.fixture(scope="module")
def output_schema():
    return _validator("agent_output")


def _errors(validator, data):
    return [e.message for e in validator.iter_errors(data)]


def test_uses_b_contracts_when_present():
    # Tells the reader which schema this run checked against.
    assert HAVE_CONTRACTS or MOCK.exists()


def test_section_10_example_matches_schema_and_model(output_schema):
    assert _errors(output_schema, SECTION_10_EXAMPLE) == []
    AgentOutput.model_validate(SECTION_10_EXAMPLE)


def test_extra_fields_are_refused(output_schema):
    assert _errors(output_schema, {**SECTION_10_EXAMPLE, "score": 1})


@pytest.mark.parametrize("stage", [Stage.detect, Stage.check, Stage.prove, Stage.value])
def test_every_agent_output_matches_schema(output_schema, model, orchestrator, case_file, rule_results, stage):
    case_file.case.stage = stage
    out = run(orchestrator.run_next(case_file, rule_results))
    assert _errors(output_schema, out.model_dump(mode="json")) == []


def test_agent_input_matches_schema(case_file, rule_results):
    data = AgentInput(case_id="C-1042", task="default", case_file=case_file, rule_results=rule_results)
    assert set(AgentInput.model_fields) == {"case_id", "task", "case_file", "rule_results"}
    if HAVE_CONTRACTS:
        assert _errors(_validator("agent_input"), data.model_dump(mode="json")) == []


def test_each_agent_exposes_async_run():
    import inspect

    from agents.runtime import load_agent

    for agent in AgentName:
        assert inspect.iscoroutinefunction(load_agent(agent))


# ---------------------------------------------------------------- B's examples

def _example(name: str) -> dict:
    return json.loads((EXAMPLES / name).read_text(encoding="utf-8"))


def _pydantic_accepts(data: dict) -> bool:
    try:
        output = AgentOutput.model_validate(data)
        PROPOSAL_MODELS[output.agent].model_validate(output.proposal)
        return True
    except ValidationError:
        return False


@pytest.mark.skipif(not HAVE_CONTRACTS, reason="contracts/ not present")
@pytest.mark.parametrize("name", sorted(p.name for p in EXAMPLES.glob("agent_output*.json"))
                         if EXAMPLES.exists() else [])
def test_our_models_agree_with_b_examples(output_schema, name):
    """Valid examples pass both B's schema and our models; invalid ones fail both."""
    data = _example(name)
    expect_valid = ".valid." in name or name.endswith(".valid.json")
    assert (not _errors(output_schema, data)) == expect_valid, name
    assert _pydantic_accepts(data) == expect_valid, name


@pytest.mark.skipif(not HAVE_CONTRACTS, reason="contracts/ not present")
def test_fixture_matches_b_sample_claim(case_file, rule_results):
    sample = _example("sample_claim.json")
    assert case_file.claim.model_dump(mode="json", exclude={"currency"}).items() <= {
        k: v for k, v in sample["claim"].items() if k not in ("created_at", "currency")}.items()
    assert case_file.case.id == sample["case_id"]
    for key, value in sample["expected"].items():
        assert rule_results[key] == value, key
    for key in ("third_party_fault_pct", "probability_pct", "remaining_cost_minor"):
        assert rule_results[key] == sample["inputs"][key], key
    d7 = next(d for d in sample["key_documents"] if d["document_id"] == "D-7")
    assert d7["fact"] in case_file.page_text("D-7", d7["page"])
