"""Contract test: agent inputs and outputs match the shared format (Section 10).

Uses contracts/agent_output.schema.json when Role B has added it, otherwise
our mock copy in packages/agents/contract_mock/.
"""

import json
from pathlib import Path

import jsonschema
import pytest
from asyncio import run

from agents.schemas import AgentInput, AgentName, AgentOutput, Stage

REPO = Path(__file__).resolve().parents[3]
SHARED = REPO / "contracts" / "agent_output.schema.json"
MOCK = REPO / "packages" / "agents" / "contract_mock" / "agent_output.schema.json"

SECTION_10_EXAMPLE = {
    "case_id": "C-1042",
    "agent": "liability",
    "status": "needs_review",
    "proposal": {"third_party_fault_pct": 70, "checklist": []},
    "evidence": [{"document_id": "D-7", "page": 2, "fact": "Third party failed to give way"}],
    "conflicts": ["Witness 2 gives a different signal colour"],
    "versions": {"prompt": "liability-3", "model": "configured-model"},
}


@pytest.fixture(scope="module")
def schema():
    path = SHARED if SHARED.exists() else MOCK
    return json.loads(path.read_text(encoding="utf-8"))


def test_section_10_example_matches_schema_and_model(schema):
    jsonschema.validate(SECTION_10_EXAMPLE, schema)
    AgentOutput.model_validate(SECTION_10_EXAMPLE)


def test_extra_fields_are_refused(schema):
    bad = {**SECTION_10_EXAMPLE, "score": 1}
    with pytest.raises(jsonschema.ValidationError):
        jsonschema.validate(bad, schema)


@pytest.mark.parametrize("stage", [Stage.detect, Stage.check, Stage.prove, Stage.value])
def test_every_agent_output_matches_schema(schema, model, orchestrator, case_file, rule_results, stage):
    case_file.case.stage = stage
    out = run(orchestrator.run_next(case_file, rule_results))
    jsonschema.validate(out.model_dump(mode="json"), schema)


def test_agent_input_shape(case_file, rule_results):
    data = AgentInput(case_id="C-1042", task="default", case_file=case_file, rule_results=rule_results)
    assert set(AgentInput.model_fields) == {"case_id", "task", "case_file", "rule_results"}
    assert data.task == "default"


def test_each_built_agent_exposes_async_run():
    import inspect

    from agents.runtime import load_agent

    for agent in (AgentName.detection, AgentName.eligibility, AgentName.liability, AgentName.valuation):
        assert inspect.iscoroutinefunction(load_agent(agent))
