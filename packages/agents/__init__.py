"""RecoverAI agents (Role C).

Built here: detection, eligibility, liability, valuation, and the runtime
(orchestrator, output check, model connection).
Built by a teammate: negotiation and payment. When they add
`agents/negotiation/agent.py` and `agents/payment/agent.py`, the orchestrator
picks them up with no change.
"""

from .schemas import AgentInput, AgentName, AgentOutput, AgentStatus, CaseFile

__all__ = ["AgentInput", "AgentName", "AgentOutput", "AgentStatus", "CaseFile"]
