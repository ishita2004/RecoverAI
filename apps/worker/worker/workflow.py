"""RecoveryCaseWorkflow (Section 11). Owner: D.

Workflow ID `case-<case_id>`, task queue `recovery`. The api starts it and
sends three signals:
  decision_recorded {proposal_id, approval_id, decision}
  reply_received    {document_id}
  payment_received  {payment_id}

The workflow only decides the order of steps (using stages.py); every read,
write and outside call happens in an activity, so Temporal can replay it
safely after a restart.
"""

from __future__ import annotations

import asyncio
from datetime import timedelta
from typing import Any

from temporalio import workflow
from temporalio.common import RetryPolicy

with workflow.unsafe.imports_passed_through():
    from worker import settings, stages
    from worker.activities import run_agent_step, send_action, set_stage

ACTIVITY_OPTIONS = {
    "start_to_close_timeout": timedelta(minutes=5),
    "retry_policy": RetryPolicy(maximum_attempts=5),
}


@workflow.defn(name=settings.WORKFLOW_NAME)
class RecoveryCaseWorkflow:
    def __init__(self) -> None:
        self.stage = "detect"
        self._decisions: list[dict[str, Any]] = []
        self._replies: list[str] = []
        self._payments: list[str] = []
        self._signal_count = 0
        self._demand_approval_id: str | None = None
        self._demand_proposal_id: str | None = None
        self._reminders_sent = 0

    # --- signals and queries -------------------------------------------------

    @workflow.signal
    def decision_recorded(self, data: dict[str, Any]) -> None:
        self._decisions.append(data)
        self._signal_count += 1

    @workflow.signal
    def reply_received(self, data: dict[str, Any]) -> None:
        self._replies.append(data["document_id"])
        self._signal_count += 1

    @workflow.signal
    def payment_received(self, data: dict[str, Any]) -> None:
        self._payments.append(data["payment_id"])
        self._signal_count += 1

    @workflow.query
    def current_stage(self) -> str:
        return self.stage

    # --- main loop ------------------------------------------------------------

    @workflow.run
    async def run(self, case_id: str) -> str:
        while self.stage not in ("closed", "stopped"):
            task, extra = "default", {}
            if self.stage == "demand":
                task = "demand"
            elif self.stage == "negotiate":
                got = await self._wait_in_negotiate(case_id)
                if got != "reply":
                    continue
                task, extra = "reply", {"reply_document_id": self._replies.pop(0)}
            elif self.stage == "payment":
                extra = {"incoming_payment_id": self._payments.pop(0)}

            result = await workflow.execute_activity(
                run_agent_step, args=[case_id, self.stage, task, extra], **ACTIVITY_OPTIONS)
            step = stages.after_agent(self.stage, result["output"])
            await self._apply(case_id, step, result)
        return self.stage

    async def _apply(self, case_id: str, step: stages.Step, result: dict[str, Any]) -> None:
        if step.kind == "wait":
            decision = await self._wait_for_decision(result["proposal_id"])
            step = stages.after_decision(self.stage, step.decision_type, decision["decision"],
                                         result["output"]["proposal"])
            if step.kind == "send":
                sent = await self._send(case_id, decision["approval_id"], result["proposal_id"], step.action_type)
                if not sent:
                    step = stages.Step("hold", reason=f"{step.action_type} was refused")
                elif step.action_type == "send_demand":
                    self._demand_approval_id = decision["approval_id"]
                    self._reminders_sent = 0

        if step.kind in ("advance", "send"):
            await self._move(case_id, step.stage, None)
        elif step.kind == "stop":
            await self._move(case_id, "stopped", step.reason)
        elif step.kind == "close":
            await self._move(case_id, "closed", None)
        elif step.kind == "hold":
            seen = self._signal_count
            await workflow.wait_condition(lambda: self._signal_count > seen)

    async def _move(self, case_id: str, stage: str, reason: str | None) -> None:
        if stage != self.stage or stage in ("closed", "stopped"):
            await workflow.execute_activity(set_stage, args=[case_id, stage, reason], **ACTIVITY_OPTIONS)
        self.stage = stage

    async def _wait_for_decision(self, proposal_id: str) -> dict[str, Any]:
        def arrived() -> bool:
            return any(d["proposal_id"] == proposal_id for d in self._decisions)

        await workflow.wait_condition(arrived)
        decision = next(d for d in self._decisions if d["proposal_id"] == proposal_id)
        self._decisions.remove(decision)
        return decision

    async def _wait_in_negotiate(self, case_id: str) -> str:
        """Wait for a reply or payment; send a reminder if nothing comes in time."""
        if self._payments:
            await self._move(case_id, "payment", None)
            return "payment"
        if self._replies:
            return "reply"
        try:
            await workflow.wait_condition(lambda: bool(self._replies or self._payments),
                                          timeout=timedelta(days=settings.REPLY_WAIT_DAYS))
            return "signal"
        except asyncio.TimeoutError:
            pass
        if self._demand_approval_id and self._reminders_sent < settings.MAX_REMINDERS:
            self._reminders_sent += 1
            # A reminder uses the approval of the original demand (Section 11).
            key = f"send_reminder:{self._demand_approval_id}:{self._reminders_sent}"
            await workflow.execute_activity(
                send_action, args=[case_id, self._demand_approval_id, self._demand_proposal_id,
                                   "send_reminder", key], **ACTIVITY_OPTIONS)
        else:
            # OPEN: what happens after the last reminder (legal action?). Wait for any signal.
            seen = self._signal_count
            await workflow.wait_condition(lambda: self._signal_count > seen)
        return "timeout"

    async def _send(self, case_id: str, approval_id: str, proposal_id: str, action_type: str) -> bool:
        key = f"{action_type}:{approval_id}"
        result = await workflow.execute_activity(
            send_action, args=[case_id, approval_id, proposal_id, action_type, key], **ACTIVITY_OPTIONS)
        if action_type == "send_demand":
            self._demand_proposal_id = proposal_id
        return result["status"] == "sent"
