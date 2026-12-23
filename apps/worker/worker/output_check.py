"""Check every agent output before it is used (Section 10).

The worker rejects output that has the wrong structure, cites a missing
document or changes a rule amount. Owner: D.
"""

from __future__ import annotations

from typing import Any

OUTPUT_FIELDS = {"case_id", "agent", "status", "proposal", "evidence", "conflicts", "versions"}
EVIDENCE_FIELDS = {"document_id", "page", "fact"}
VERSION_FIELDS = {"prompt", "model"}
STATUSES = {"ready", "needs_review", "blocked"}

PROPOSAL_FIELDS = {
    "detection": {"recovery_flag", "third_party_name", "reason"},
    "eligibility": {"result", "clause"},
    "liability": {"third_party_fault_pct", "checklist"},
    "valuation": {"explanation", "recommendation"},
    "negotiation": {"kind", "recipient", "amount_minor", "currency", "letter_text", "attachment_ids"},
    "payment": {"payment_id", "demand_id", "match", "balance_minor"},
}

ALLOWED_VALUES = {
    ("eligibility", "result"): {"eligible", "not_eligible", "unclear"},
    ("valuation", "recommendation"): {"pursue", "write_off"},
    ("negotiation", "kind"): {"demand", "reply", "settlement"},
    ("negotiation", "currency"): {"INR"},
    ("payment", "match"): {"full", "partial", "unmatched"},
}


def _is_int(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def check_output(
    output: Any,
    expected_agent: str,
    case_id: str,
    case_file: dict[str, Any],
    rule_results: dict[str, Any],
) -> list[str]:
    """Return a list of problems. An empty list means the output may be used."""
    if not isinstance(output, dict):
        return ["output is not an object"]
    if set(output) != OUTPUT_FIELDS:
        return [f"output fields are {sorted(output)}, expected {sorted(OUTPUT_FIELDS)}"]

    problems: list[str] = []
    if output["case_id"] != case_id:
        problems.append("output is for a different case")
    if output["agent"] != expected_agent:
        problems.append(f"output says agent {output['agent']}, expected {expected_agent}")
    if output["status"] not in STATUSES:
        problems.append(f"unknown status {output['status']}")
    if not isinstance(output["conflicts"], list) or not all(isinstance(c, str) for c in output["conflicts"]):
        problems.append("conflicts must be a list of text")
    if not isinstance(output["versions"], dict) or set(output["versions"]) != VERSION_FIELDS:
        problems.append("versions must have prompt and model")

    documents = {d.get("id") for d in case_file.get("documents", [])}
    evidence = output["evidence"] if isinstance(output["evidence"], list) else None
    if evidence is None:
        problems.append("evidence must be a list")
    else:
        for item in evidence:
            if not isinstance(item, dict) or set(item) != EVIDENCE_FIELDS:
                problems.append("an evidence item has the wrong fields")
                continue
            if item["document_id"] not in documents:
                problems.append(f"evidence cites missing document {item['document_id']}")
            if not _is_int(item["page"]) or item["page"] < 1:
                problems.append(f"evidence for {item['document_id']} has no valid page")

    proposal = output["proposal"]
    if not isinstance(proposal, dict):
        return problems + ["proposal must be an object"]
    if output["status"] == "blocked" and proposal == {}:
        return problems  # a blocked agent may return no proposal

    expected_fields = PROPOSAL_FIELDS.get(expected_agent, set())
    if set(proposal) != expected_fields:
        return problems + [f"proposal fields are {sorted(proposal)}, expected {sorted(expected_fields)}"]

    for (agent, field), allowed in ALLOWED_VALUES.items():
        if agent == expected_agent and proposal[field] not in allowed:
            problems.append(f"{field} has unknown value {proposal[field]!r}")

    for doc_id in proposal.get("attachment_ids", []):
        if doc_id not in documents:
            problems.append(f"attachment cites missing document {doc_id}")

    # Every amount must be copied unchanged from rule_results.
    rule_amounts = {v for k, v in rule_results.items() if k.endswith("_minor") and _is_int(v)}
    for key, value in proposal.items():
        if key.endswith("_minor") and (not _is_int(value) or value not in rule_amounts):
            problems.append(f"{key}={value!r} is not an amount from rule_results")

    if expected_agent == "liability":
        pct = proposal["third_party_fault_pct"]
        if not _is_int(pct) or not 0 <= pct <= 100:
            problems.append("third_party_fault_pct must be an integer from 0 to 100")

    return problems


def blocked_output(case_id: str, agent: str, problems: list[str], versions: dict | None = None) -> dict[str, Any]:
    """What the workflow uses instead of an output that failed the check."""
    return {
        "case_id": case_id,
        "agent": agent,
        "status": "blocked",
        "proposal": {},
        "evidence": [],
        "conflicts": [f"blocked: worker rejected output: {p}" for p in problems],
        "versions": versions if isinstance(versions, dict) and set(versions) == VERSION_FIELDS
        else {"prompt": "unknown", "model": "unknown"},
    }
