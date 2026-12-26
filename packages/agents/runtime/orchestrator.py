"""The orchestrator: runs one agent at a time against the shared case file.

What it does:
1. Picks the agent (and task) for the case's current stage.
2. Builds the AgentInput from the case file and the rule results.
3. Runs the agent, checks its output, and tries again if the output is
   unusable (up to AGENT_MAX_ATTEMPTS times), telling the model why its
   last answer was refused.
4. Adds a conflict and forces review when a document contains text that
   reads like an instruction.
5. Suggests the `decision_type` a person must approve.

What it does not do, on purpose:
- It does not use the language model. It is plain code.
- It does not move the case to the next stage, store proposals or send
  anything. Temporal and the worker (Role D) do that after a person approves.
- Agents never call each other. Each agent reads only the case file; the
  orchestrator only calls the one agent the stage asks for.

It is not one of the six `agent` values, so the shared enum is unchanged.

Usage by the worker (Role D):

    orchestrator = Orchestrator()
    step = orchestrator.next_step(case_file)          # e.g. Step("liability", "default")
    output = await orchestrator.run(step.agent, AgentInput(...))
    decision_type = decision_type_for(output)         # e.g. "fault_split"
"""

import importlib
import logging
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any

from ..llm import ModelError, ModelSettings
from ..schemas import AgentInput, AgentName, AgentOutput, AgentStatus, CaseFile, Stage, Task
from .base import AgentDraftError, retry_feedback
from .metrics import AgentMetrics
from .output_check import check_output
from .safety import find_instruction_like_text

log = logging.getLogger("recoverai.agents")

AgentFn = Callable[[AgentInput], Awaitable[AgentOutput]]


@dataclass(frozen=True)
class Step:
    agent: AgentName
    task: Task = Task.default


# Which agent works on each stage. `closed` and `stopped` have none.
STAGE_STEPS: dict[Stage, Step] = {
    Stage.detect: Step(AgentName.detection),
    Stage.check: Step(AgentName.eligibility),
    Stage.prove: Step(AgentName.liability),
    Stage.value: Step(AgentName.valuation),
    Stage.demand: Step(AgentName.negotiation, Task.demand),
    Stage.negotiate: Step(AgentName.negotiation, Task.reply),
    Stage.payment: Step(AgentName.payment),
}


class AgentNotAvailable(RuntimeError):
    """The agent's module does not exist yet (negotiation and payment are built by a teammate)."""


class AgentRunFailed(RuntimeError):
    """No usable output after all attempts. The worker should send the case to a person."""

    def __init__(self, agent: AgentName, errors: list[str]):
        self.agent = agent
        self.errors = errors
        super().__init__(f"{agent} gave no usable output: {'; '.join(errors)}")


def load_agent(agent: AgentName) -> AgentFn:
    """Import `agents.<agent>.agent` and return its `run` function."""
    module_name = f"{__package__.rsplit('.', 1)[0]}.{agent.value}.agent"
    try:
        module = importlib.import_module(module_name)
    except ModuleNotFoundError as exc:
        if exc.name and module_name.startswith(exc.name):
            raise AgentNotAvailable(f"The {agent} agent is not built yet") from None
        raise
    return module.run


def decision_type_for(output: AgentOutput) -> str | None:
    """The decision a person must make for this output, or None if none is needed.

    Negotiation and payment decisions were added by C2. Legal action is not
    suggested by any agent yet (open question).
    """
    proposal = output.proposal
    if output.status == AgentStatus.blocked:
        return None
    if output.agent == AgentName.eligibility and proposal.get("result") == "unclear":
        return "eligibility_unclear"
    if output.agent == AgentName.liability:
        return "fault_split"
    if output.agent == AgentName.valuation and proposal.get("recommendation") == "write_off":
        return "write_off"
    # Negotiation and payment (added by C2): every letter needs a person's approval.
    if output.agent == AgentName.negotiation:
        return {"demand": "demand_issue", "reply": "reply_issue",
                "settlement": "settlement"}.get(proposal.get("kind"))
    if output.agent == AgentName.payment and proposal.get("match") in ("partial", "unmatched"):
        return "payment_mismatch"
    return None


class Orchestrator:
    def __init__(self, max_attempts: int | None = None,
                 loader: Callable[[AgentName], AgentFn] = load_agent,
                 metrics: AgentMetrics | None = None):
        self.max_attempts = max_attempts or ModelSettings.from_env().max_attempts
        self.loader = loader
        self.metrics = metrics or AgentMetrics()

    @staticmethod
    def next_step(case_file: CaseFile) -> Step | None:
        return STAGE_STEPS.get(case_file.case.stage)

    async def run_next(self, case_file: CaseFile, rule_results: dict[str, Any]) -> AgentOutput | None:
        """Run the agent for the case's current stage. None when the case is closed or stopped."""
        step = self.next_step(case_file)
        if step is None:
            return None
        data = AgentInput(case_id=case_file.case.id, task=step.task,
                          case_file=case_file, rule_results=rule_results)
        return await self.run(step.agent, data)

    async def run(self, agent: AgentName | str, data: AgentInput) -> AgentOutput:
        agent = AgentName(agent)
        run_agent = self.loader(agent)
        errors: list[str] = []
        feedback: list[str] = []   # why the model's last answer was refused, told to it on the next try
        started = time.monotonic()

        for attempt in range(1, self.max_attempts + 1):
            try:
                with retry_feedback(feedback):
                    raw = await run_agent(data)
            except AgentDraftError as exc:
                errors.append(f"attempt {attempt}: {exc}")
                feedback = [str(exc)]
                log.warning("agent %s attempt %d failed: %s", agent, attempt, exc)
                continue
            except ModelError as exc:
                errors.append(f"attempt {attempt}: {exc}")
                feedback = []  # not the model's fault: nothing to correct
                log.warning("agent %s attempt %d failed: %s", agent, attempt, exc)
                continue

            result = check_output(raw, data, agent)
            if not result.ok:
                self.metrics.record_rejection(agent)
                errors += [f"attempt {attempt}: {e}" for e in result.errors]
                feedback = list(result.errors)
                log.warning("agent %s attempt %d rejected: %s", agent, attempt, result.errors)
                continue

            output = self._add_warnings(result.output, result.warnings, data)
            self.metrics.record_run(agent, output.status, time.monotonic() - started)
            return output

        self.metrics.record_failure(agent)
        raise AgentRunFailed(agent, errors)

    @staticmethod
    def _add_warnings(output: AgentOutput, warnings: list[str], data: AgentInput) -> AgentOutput:
        """Turn check warnings and suspicious document text into conflicts for a person."""
        conflicts = list(output.conflicts)
        for item in find_instruction_like_text(data.case_file):
            message = item.as_conflict()
            if message not in conflicts:
                conflicts.append(message)
        conflicts += [w for w in warnings if w not in conflicts]

        status = output.status
        if conflicts != output.conflicts and status == AgentStatus.ready:
            status = AgentStatus.needs_review
        return output.model_copy(update={"conflicts": conflicts, "status": status})
