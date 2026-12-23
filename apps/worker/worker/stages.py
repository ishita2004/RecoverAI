"""Case stages: what happens after an agent suggests something, and after a
person decides. Plain functions with no Temporal code, so they are easy to
test and explain. Owner: D.

Steps:
  advance  -> move to `stage`
  stop     -> stop the case with `reason` (only at detect, check or value)
  close    -> close the case
  wait     -> wait for a person's decision of `decision_type`
  send     -> ask connectors to do `action_type`, then move to `stage`
  hold     -> wait for new input (a signal), then run the stage's agent again

Points marked OPEN are not decided by the business; see the D change requests.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

STAGES = ("detect", "check", "prove", "value", "demand", "negotiate", "payment", "closed", "stopped")

STAGE_AGENT = {
    "detect": "detection",
    "check": "eligibility",
    "prove": "liability",
    "value": "valuation",
    "demand": "negotiation",
    "negotiate": "negotiation",
    "payment": "payment",
}


@dataclass(frozen=True)
class Step:
    kind: str                       # advance | stop | close | wait | send | hold
    stage: str | None = None
    reason: str | None = None
    decision_type: str | None = None
    action_type: str | None = None


def after_agent(stage: str, output: dict[str, Any]) -> Step:
    """The next step after the stage's agent returned `output` (already checked)."""
    if output["status"] == "blocked":
        return Step("hold", reason="the agent is blocked; a person must look at the case")
    p = output["proposal"]

    if stage == "detect":
        if p["recovery_flag"]:
            return Step("advance", stage="check")
        return Step("stop", reason=f"No recovery opportunity: {p['reason']}")

    if stage == "check":
        if p["result"] == "eligible":
            return Step("advance", stage="prove")
        if p["result"] == "not_eligible":
            # OPEN: should a person confirm a not_eligible stop? Section 7 lists no approver.
            return Step("stop", reason=f"Not eligible under clause {p['clause']}")
        return Step("wait", decision_type="eligibility_unclear")

    if stage == "prove":
        return Step("wait", decision_type="fault_split")

    if stage == "value":
        if p["recommendation"] == "write_off":
            return Step("wait", decision_type="write_off")
        return Step("advance", stage="demand")

    if stage == "demand":
        return Step("wait", decision_type="demand_issue")

    if stage == "negotiate":
        return Step("wait", decision_type="settlement" if p["kind"] == "settlement" else "reply_issue")

    if stage == "payment":
        if p["match"] == "full" and output["status"] == "ready":
            # OPEN: who approves `post_payment` for a clear full match? Not sent yet.
            return Step("close")
        return Step("wait", decision_type="payment_mismatch")

    raise ValueError(f"no agent runs at stage {stage}")


def after_decision(stage: str, decision_type: str, decision: str, proposal: dict[str, Any]) -> Step:
    """The next step after a person approved, changed or rejected a proposal."""
    approved = decision in ("approve", "change")

    if decision_type == "eligibility_unclear":
        return Step("advance", stage="prove") if approved else Step("stop", reason="Not eligible (legal decision)")
    if decision_type == "fault_split":
        return Step("advance", stage="value") if approved else Step("hold", reason="fault split rejected")
    if decision_type == "write_off":
        return Step("stop", reason="Written off (approved)") if approved else Step("advance", stage="demand")
    if decision_type == "demand_issue":
        if approved:
            return Step("send", action_type="send_demand", stage="negotiate")
        return Step("hold", reason="demand rejected")
    if decision_type in ("reply_issue", "settlement"):
        if approved:
            return Step("send", action_type="send_reply", stage="negotiate")
        return Step("hold", reason=f"{decision_type} rejected")
    if decision_type == "payment_mismatch":
        if approved and proposal.get("match") == "partial":
            return Step("advance", stage="negotiate")  # balance stays open (Section 7)
        # OPEN: what finance's approval of an unmatched payment should do.
        return Step("hold", reason="payment needs finance follow-up")
    # OPEN: legal_action is not yet triggered by any stage.
    return Step("hold", reason=f"no rule yet for {decision_type}")


def decision_type_for(stage: str, output: dict[str, Any]) -> str | None:
    """The decision a person must make on this output, or None if none is needed."""
    step = after_agent(stage, output)
    return step.decision_type if step.kind == "wait" else None
