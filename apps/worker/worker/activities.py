"""Temporal activities: the steps that touch data, agents or other services.
The workflow decides what to do; these functions do it. Owner: D.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

import httpx
from prometheus_client import Counter
from temporalio import activity

from worker import agent_calls, output_check, rule_inputs, settings, stages
from worker.case_store import STORE

AGENT_RUNS = Counter("worker_agent_runs_total", "Agent runs by agent and status", ["agent", "status"])
OUTPUTS_REJECTED = Counter("worker_outputs_rejected_total", "Agent outputs rejected by the worker", ["agent"])
ACTIONS = Counter("worker_actions_total", "Actions sent to connectors by result", ["action_type", "status"])

# Tests plug the connectors app in here instead of a network call.
CONNECTORS_TRANSPORT: httpx.AsyncBaseTransport | None = None


@activity.defn
async def run_agent_step(case_id: str, stage: str, task: str, extra: dict[str, Any]) -> dict[str, Any]:
    """Fill rule_results, run the stage's agent, check its output and save the proposal."""
    agent = stages.STAGE_AGENT[stage]
    case_file = STORE.case_file(case_id)
    case_file.update(extra)  # e.g. reply_document_id, incoming_payment_id (C2's CR-7)

    rule_results = rule_inputs.compute(case_file, extra.get("incoming_payment_id"))
    if rule_results["limitation_date"] is None:
        # Section 11: no time limit known -> urgent, legal must see it today.
        STORE.add_event(case_id, "worker", "urgent_for_legal", {"reason": "no limitation date"})
    STORE.update_case(case_id, limitation_date=rule_results["limitation_date"],
                      recoverable_minor=rule_results.get("recoverable_minor"),
                      expected_net_minor=rule_results.get("expected_net_minor"))

    data = {"case_id": case_id, "task": task, "case_file": case_file, "rule_results": rule_results}
    try:
        output = await agent_calls.run_agent(agent, data)
        problems = output_check.check_output(output, agent, case_id, case_file, rule_results)
    except Exception as exc:  # a broken agent must not break the case
        output, problems = None, [f"agent failed: {type(exc).__name__}"]
    if problems:
        OUTPUTS_REJECTED.labels(agent=agent).inc()
        versions = output.get("versions") if isinstance(output, dict) else None
        output = output_check.blocked_output(case_id, agent, problems, versions)

    AGENT_RUNS.labels(agent=agent, status=output["status"]).inc()
    decision_type = stages.decision_type_for(stage, output)
    proposal_id = STORE.save_proposal(case_id, agent, decision_type, output)
    STORE.add_event(case_id, f"agent:{agent}", "proposal_saved",
                    {"proposal_id": proposal_id, "status": output["status"], "decision_type": decision_type})
    return {"proposal_id": proposal_id, "output": output}


@activity.defn
async def set_stage(case_id: str, stage: str, reason: str | None) -> None:
    fields: dict[str, Any] = {"stage": stage}
    if stage == "stopped":
        fields["stop_reason"] = reason
    STORE.update_case(case_id, **fields)
    STORE.add_event(case_id, "worker", "stage_changed", {"stage": stage, "reason": reason})


@activity.defn
async def send_action(case_id: str, approval_id: str, proposal_id: str, action_type: str, unique_key: str) -> dict:
    """Ask connectors to act. The payload is the approved proposal, unchanged."""
    payload = STORE.proposal(proposal_id)["output"]
    body = {"approval_id": approval_id, "action_type": action_type, "unique_key": unique_key, "payload": payload}
    async with httpx.AsyncClient(base_url=settings.CONNECTORS_URL, timeout=30,
                                 transport=CONNECTORS_TRANSPORT) as client:
        response = await client.post("/actions", json=body)
    if response.status_code >= 500:
        # Let Temporal retry; the same unique_key is never sent twice.
        response.raise_for_status()
    result = response.json()
    ACTIONS.labels(action_type=action_type, status=result["status"]).inc()
    STORE.add_event(case_id, "worker", "action_result",
                    {"action_type": action_type, "unique_key": unique_key, **result})
    if action_type == "send_demand" and result["status"] == "sent":
        STORE.add_demand(case_id, {"case_id": case_id, "amount_minor": payload["amount_minor"],
                                   "currency": payload["currency"], "status": "sent",
                                   "sent_at": datetime.now(UTC).isoformat()})
    return result


ALL = [run_agent_step, set_stage, send_action]
