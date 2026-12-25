"""Small fixes to teammates' code, for the local run only. Their files are not changed.
Proposed to their owners in handoffs/a-phase-1.md. Delete each one when its owner has fixed it.

Role D, worker/stages.py. Without these a case gets stuck at `payment`:
  1. a full payment that a person had to approve never closes the case;
  2. after a rejected, unmatched or unreadable payment, the workflow stays at `payment` and
     fails on the next reply, because it looks for a payment that is not there;
  3. a payment that arrives while a reply waits for approval is forgotten if the reply is rejected.

Role C, agents/runtime/output_check.py:
  4. "-₹4,400" is read as "₹4,400", so the check rejects every case with a negative expected
     net, and the Value agent can never suggest writing it off.

Role C, agents/liability/agent.py:
  5. The answer example has `"third_party_fault_pct": 0`, and a real model copies it. With
     gpt-5.4-mini the sample claim got 0% in 10 of 10 tries; with a description, 80 to 100%.

Role C, agents/detection/agent.py:
  6. The answer example has `"recovery_flag": true`. When our own customer ran a red light, the
     agent still flagged a recovery 8 of 8 times. With the wording below, 30 of 30 were right.

Role C, the detection, eligibility and liability agents:
  7. The model lists harmless remarks as conflicts, and the Check agent then turns "eligible" into
     "unclear". With the wording below, 7 of 7 were right, and real contradictions were still found.
"""

import re

from agents.detection import agent as detection
from agents.eligibility import agent as eligibility
from agents.liability import agent as liability
from agents.runtime import output_check
from worker import stages

_rupee_amounts_in = output_check.rupee_amounts_in

_after_agent, _after_decision = stages.after_agent, stages.after_decision


def after_agent(stage, output):
    step = _after_agent(stage, output)
    if stage == "payment" and step.kind == "hold":
        return stages.Step("advance", stage="negotiate")
    return step


def after_decision(stage, decision_type, decision, proposal):
    step = _after_decision(stage, decision_type, decision, proposal)
    if decision_type == "payment_mismatch" and step.kind == "hold":
        if decision != "reject" and proposal.get("match") == "full":
            return stages.Step("close")
        return stages.Step("advance", stage="negotiate")  # wait for the next reply or payment
    if decision_type in ("reply_issue", "settlement") and step.kind == "hold":
        return stages.Step("advance", stage="negotiate")  # looks first for payments and replies that already arrived
    return step


def rupee_amounts_in(text):
    negative = re.compile(r"-(?=₹\d)")
    parts = negative.split(text)
    amounts = _rupee_amounts_in(parts[0])
    for part in parts[1:]:  # each part starts with an amount that had a minus sign
        first, *rest = _rupee_amounts_in(part)
        amounts += [-first, *rest]
    return amounts


CONFLICTS = ["only where two documents say different things about the same fact: give both versions with their documents. "
             "Leave the list empty if there are none. A missing paper, a remark or something that agrees does not belong here"]


def apply():
    liability.ANSWER_FORMAT["third_party_fault_pct"] = (
        "whole number from 0 to 100: the share of fault of the third party, not of our policyholder")
    liability.PROMPT_VERSION = "liability-1-local-fix"
    old = detection.ANSWER_FORMAT
    detection.ANSWER_FORMAT = {  # the reason comes first, so the model decides who caused the loss before it answers
        "reason": "one or two sentences. Say first who caused the loss: our policyholder, the third party, or both",
        "recovery_flag": "true or false: true if the third party was fully or partly at fault, false if only our policyholder was",
        **{k: old[k] for k in ("third_party_name", "evidence", "conflicts")},
    }
    detection.PROMPT_VERSION = "detection-1-local-fix"
    for agent in (detection, eligibility, liability):
        agent.ANSWER_FORMAT["conflicts"] = CONFLICTS
    eligibility.PROMPT_VERSION = "eligibility-1-local-fix"
    output_check.rupee_amounts_in = rupee_amounts_in
    stages.after_agent, stages.after_decision = after_agent, after_decision
