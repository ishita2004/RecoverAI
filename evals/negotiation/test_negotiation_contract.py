"""Contract test: negotiation output matches Section 10, using C1's shared
check (`check_output`) and the JSON schema mock of contracts/ (B's copy once it exists)."""

import asyncio
import json
from pathlib import Path

import pytest
import sample_case as s

from agents.llm import ScriptedModelClient, set_model_client
from agents.negotiation import agent
from agents.runtime import check_output
from agents.schemas import AgentName

SCHEMA = Path(__file__).resolve().parents[2] / "packages" / "agents" / "contract_mock" / "agent_output.schema.json"


@pytest.fixture(autouse=True)
def model():
    set_model_client(ScriptedModelClient({"negotiation": [s.DEMAND_ANSWER]}))
    yield
    set_model_client(None)


def _inputs():
    return [
        ("demand", s.agent_input("demand"), s.DEMAND_ANSWER),
        ("reply", s.agent_input("reply", s.with_reply(s.REPLY_DISPUTES_FAULT)), s.REPLY_ANSWER),
        ("settlement", s.agent_input("settlement", rr=s.rule_results(settlement_minor=11000000)),
         s.SETTLEMENT_ANSWER),
        ("blocked", s.agent_input("demand", rr={}), s.DEMAND_ANSWER),
    ]


@pytest.mark.parametrize("name, data, answer", _inputs(), ids=lambda v: v if isinstance(v, str) else "")
def test_every_task_passes_the_shared_output_check(name, data, answer):
    set_model_client(ScriptedModelClient({"negotiation": [answer]}))
    out = asyncio.run(agent.run(data))
    result = check_output(out, data, AgentName.negotiation)
    assert result.ok, result.errors


def test_output_matches_the_contract_schema():
    jsonschema = pytest.importorskip("jsonschema")
    out = asyncio.run(agent.run(s.agent_input("demand")))
    jsonschema.validate(out.model_dump(mode="json"), json.loads(SCHEMA.read_text(encoding="utf-8")))


def test_amount_is_copied_from_rule_results_unchanged():
    out = asyncio.run(agent.run(s.agent_input("demand")))
    assert out.proposal["amount_minor"] == s.rule_results()["recoverable_minor"]
