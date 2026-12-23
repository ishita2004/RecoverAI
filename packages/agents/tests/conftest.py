import sys
from pathlib import Path

import pytest

# Make `agents` and `documents` importable without installing them.
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from agents.fixtures import sample_case_file, sample_model_answers, sample_rule_results  # noqa: E402
from agents.llm import ScriptedModelClient, set_model_client  # noqa: E402
from agents.runtime import Orchestrator  # noqa: E402
from agents.schemas import AgentInput  # noqa: E402



@pytest.fixture
def case_file():
    return sample_case_file()


@pytest.fixture
def rule_results():
    return sample_rule_results()


@pytest.fixture
def answers():
    return sample_model_answers()


@pytest.fixture
def model(answers):
    client = ScriptedModelClient(answers)
    set_model_client(client)
    yield client
    set_model_client(None)


@pytest.fixture
def orchestrator():
    return Orchestrator(max_attempts=2)


@pytest.fixture
def make_input(case_file, rule_results):
    def _make(task="default", **changes):
        return AgentInput(case_id=case_file.case.id, task=task,
                          case_file=changes.get("case_file", case_file),
                          rule_results=changes.get("rule_results", rule_results))
    return _make
