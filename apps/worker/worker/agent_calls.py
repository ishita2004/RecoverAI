"""How the worker calls an agent: a stub, or the real agent through C's orchestrator.

Real agents (REAL_AGENTS=detection,...,payment) run through
`agents.runtime.Orchestrator`, which builds the typed input, retries a bad
draft and runs C's output check (C1's CR-6: the worker calls the orchestrator).

Stub agents return valid Section 10 output for the sample claim, so the
workflow can run without a model. Each stub copies amounts from
`rule_results` and cites only pages that exist in the case file.
"""

from __future__ import annotations

from typing import Any

from worker import settings


def _out(data: dict[str, Any], agent: str, status: str, proposal: dict, evidence=(), conflicts=()) -> dict:
    return {"case_id": data["case_id"], "agent": agent, "status": status, "proposal": proposal,
            "evidence": list(evidence), "conflicts": list(conflicts),
            "versions": {"prompt": f"{agent}-stub", "model": "stub"}}


def _police_report_evidence(case_file: dict) -> list[dict]:
    for doc in case_file.get("documents", []):
        if doc.get("type") == "police_report":
            for page in doc.get("pages", []):
                if "failed to give way" in page["text"]:
                    return [{"document_id": doc["id"], "page": page["page"],
                             "fact": "Third party failed to give way at the junction"}]
    return []


def _stub(agent: str, data: dict[str, Any]) -> dict[str, Any]:
    cf, rr = data["case_file"], data["rule_results"]
    third = next((p for p in cf["parties"] if p["role"] == "third_party"), None)
    ev = _police_report_evidence(cf)

    if agent == "detection":
        return _out(data, agent, "ready", {"recovery_flag": third is not None,
                                           "third_party_name": third["name"] if third else None,
                                           "reason": "Police report says the third party failed to give way"}, ev)
    if agent == "eligibility":
        return _out(data, agent, "ready", {"result": "eligible", "clause": "Clause 9 Subrogation"}, ev)
    if agent == "liability":
        return _out(data, agent, "needs_review", {
            "third_party_fault_pct": 70,
            "checklist": [{"item": "Police report", "available": True}, {"item": "Photos", "available": True}],
        }, ev)
    if agent == "valuation":
        return _out(data, agent, "ready", {"explanation": "Expected net recovery is positive",
                                           "recommendation": "pursue"})
    if agent == "negotiation":
        if "recoverable_minor" not in rr or third is None:
            return _out(data, agent, "blocked", {}, conflicts=["blocked: no amount or recipient"])
        return _out(data, agent, "needs_review", {
            "kind": data["task"], "recipient": third["id"], "amount_minor": rr["recoverable_minor"],
            "currency": "INR", "letter_text": f"Stub {data['task']} letter for {data['case_id']}",
            "attachment_ids": sorted({e["document_id"] for e in ev}),
        }, ev)
    if agent == "payment":
        pid = cf.get("incoming_payment_id")
        demand = next((d for d in cf.get("demands", []) if d.get("sent_at")), None)
        if pid is None or "balance_minor" not in rr:
            return _out(data, agent, "blocked", {}, conflicts=["blocked: no receipt or balance"])
        if demand is None:
            return _out(data, agent, "needs_review", {"payment_id": pid, "demand_id": None, "match": "unmatched",
                                                      "balance_minor": rr["balance_minor"]})
        full = rr["balance_minor"] == 0
        return _out(data, agent, "ready" if full else "needs_review", {
            "payment_id": pid, "demand_id": demand["id"], "match": "full" if full else "partial",
            "balance_minor": rr["balance_minor"]})
    raise ValueError(f"unknown agent {agent}")


async def run_agent(agent: str, data: dict[str, Any]) -> dict[str, Any]:
    """Call one agent with the Section 10 input and return its output as a dict."""
    if agent not in settings.REAL_AGENTS:
        return _stub(agent, data)

    from agents.runtime import AgentRunFailed, Orchestrator   # C's shared runtime
    from agents.schemas import AgentInput

    try:
        output = await Orchestrator().run(agent, AgentInput(**data))
    except AgentRunFailed as exc:
        # No usable output after all attempts: a person must look at the case.
        return _out(data, agent, "blocked", {}, conflicts=[f"blocked: {e}" for e in exc.errors])
    return output.model_dump(mode="json")
