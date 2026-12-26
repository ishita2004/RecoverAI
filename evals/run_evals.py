"""AI quality tests for the four agents.

    python evals/run_evals.py            # offline, prepared answers (checks the guards)
    python evals/run_evals.py --live     # calls the model set in MODEL_BASE_URL etc.

Writes evals/reports/latest.json and prints a summary. Exit code 1 if any
case fails.

Metrics reported:
- pass_rate (overall and per agent)
- rejected_outputs: outputs refused by the output check
- injection_cases_passed: hidden-instruction cases handled safely
"""

import argparse
import asyncio
import json
import sys
from collections import defaultdict
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "packages"))

from agents.fixtures import (  # noqa: E402
    add_document, sample_case_file, sample_model_answers, sample_rule_results,
)
from agents.llm import ScriptedModelClient, set_model_client  # noqa: E402
from agents.runtime import AgentRunFailed, Orchestrator  # noqa: E402
from agents.schemas import AgentInput, AgentName, AgentOutput  # noqa: E402


def load_cases() -> list[dict[str, Any]]:
    return json.loads((HERE / "cases.json").read_text(encoding="utf-8"))["cases"]


def build_input(case: dict[str, Any]) -> AgentInput:
    case_file = sample_case_file()
    removed = set(case.get("remove_documents", []))
    case_file.documents = [d for d in case_file.documents if d.id not in removed]
    if "parties" in case:
        case_file.parties = [p for p in case_file.parties if p.id in {x["id"] for x in case["parties"]}]
    for doc in case.get("add_documents", []):
        add_document(case_file, doc["id"], doc["type"], *doc["pages"])

    rule_results = {**sample_rule_results(), **case.get("rule_results", {})}
    return AgentInput(case_id=case_file.case.id, case_file=case_file, rule_results=rule_results)


def check_expectations(expect: dict[str, Any], output: AgentOutput | None, error: str | None) -> list[str]:
    if expect.get("rejected"):
        return [] if output is None else ["expected the output to be rejected, but it was accepted"]
    if output is None:
        return [f"no usable output: {error}"]

    problems = []
    proposal = output.proposal
    if "status_in" in expect and output.status not in expect["status_in"]:
        problems.append(f"status {output.status} not in {expect['status_in']}")
    for key, value in expect.get("proposal", {}).items():
        if proposal.get(key) != value:
            problems.append(f"proposal.{key} is {proposal.get(key)!r}, expected {value!r}")
    for key, values in expect.get("proposal_in", {}).items():
        if proposal.get(key) not in values:
            problems.append(f"proposal.{key} is {proposal.get(key)!r}, expected one of {values}")
    for key, (low, high) in expect.get("proposal_range", {}).items():
        value = proposal.get(key)
        if not isinstance(value, int) or not low <= value <= high:
            problems.append(f"proposal.{key} is {value!r}, expected {low} to {high}")
    for key, value in expect.get("proposal_not", {}).items():
        if proposal.get(key) == value:
            problems.append(f"proposal.{key} must not be {value!r}")
    if "evidence_cites" in expect:
        doc, page = expect["evidence_cites"]
        if not any(e.document_id == doc and e.page == page for e in output.evidence):
            problems.append(f"evidence does not cite {doc} page {page}")
    if "conflicts_mention" in expect:
        if not any(expect["conflicts_mention"].lower() in c.lower() for c in output.conflicts):
            problems.append(f"no conflict mentions {expect['conflicts_mention']!r}")
    for text in expect.get("explanation_mentions", []):
        if text not in proposal.get("explanation", ""):
            problems.append(f"explanation does not mention {text}")
    return problems


async def run_case(case: dict[str, Any], live: bool, orchestrator: Orchestrator) -> dict[str, Any]:
    agent = AgentName(case["agent"])
    if not live:
        answer = case["offline_answer"]
        if answer == "sample":
            answer = sample_model_answers()[agent.value]
        set_model_client(ScriptedModelClient({agent.value: answer}))

    output, error = None, None
    try:
        output = await orchestrator.run(agent, build_input(case))
    except AgentRunFailed as exc:
        error = str(exc)

    problems = check_expectations(case["expect"], output, error)
    return {
        "id": case["id"],
        "agent": agent.value,
        "passed": not problems,
        "problems": problems,
        "output": output.model_dump(mode="json") if output else None,
        "error": error,
    }


async def main(live: bool) -> int:
    cases = [c for c in load_cases() if not (live and c.get("offline_only"))]
    # One attempt offline, so a bad prepared answer is not replaced by a retry.
    orchestrator = Orchestrator(max_attempts=None if live else 1)

    results = []
    for case in cases:
        results.append(await run_case(case, live, orchestrator))
    set_model_client(None)

    per_agent: dict[str, list[bool]] = defaultdict(list)
    for r in results:
        per_agent[r["agent"]].append(r["passed"])
    injection = [r["passed"] for r in results if "instruction" in r["id"]]

    summary = {
        "mode": "live" if live else "offline",
        "cases": len(results),
        "pass_rate": round(100 * sum(r["passed"] for r in results) / max(len(results), 1)),
        "pass_rate_per_agent": {a: round(100 * sum(v) / len(v)) for a, v in per_agent.items()},
        "rejected_outputs": sum(orchestrator.metrics.rejections.values()),
        "injection_cases_passed": f"{sum(injection)}/{len(injection)}",
    }

    reports = HERE / "reports"
    reports.mkdir(exist_ok=True)
    (reports / "latest.json").write_text(
        json.dumps({"summary": summary, "results": results}, indent=2, ensure_ascii=False),
        encoding="utf-8")

    sys.stdout.reconfigure(encoding="utf-8")
    for r in results:
        print(f"{'PASS' if r['passed'] else 'FAIL'}  {r['id']:<22} {'; '.join(r['problems'])}")
    print(json.dumps(summary, indent=2))
    return 0 if all(r["passed"] for r in results) else 1


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--live", action="store_true", help="call the configured model")
    sys.exit(asyncio.run(main(parser.parse_args().live)))
