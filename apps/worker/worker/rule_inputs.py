"""Fill `rule_results` for an agent from the case file, using packages/rules
only. The worker does this before every agent call (Section 10). Owner: D.
"""

from __future__ import annotations

from datetime import date
from typing import Any

from packages.rules import expected_net, limitation_date, limitation_passed, recoverable


def confirmed_fault_pct(case_file: dict[str, Any]) -> int | None:
    """The fault split a person approved (status approved or changed), else None."""
    for p in reversed(case_file.get("proposals", [])):
        if p.get("decision_type") == "fault_split" and p.get("status") in ("approved", "changed"):
            return p["output"]["third_party_fault_pct"]
    return None


def compute(case_file: dict[str, Any], incoming_payment_id: str | None = None,
            today: date | None = None) -> dict[str, Any]:
    """Rule result keys follow C1's CR-1 list, plus `balance_minor` (C2's CR-1)."""
    claim, case = case_file["claim"], case_file["case"]
    limit = limitation_date(claim["jurisdiction"], claim["loss_type"], date.fromisoformat(claim["loss_date"]))
    results: dict[str, Any] = {
        "limitation_date": limit.isoformat() if limit else None,
        "limitation_passed": limitation_passed(limit, today or date.today()),
        "currency": "INR",
    }
    # OPEN (D question 3): where these two valuation inputs come from.
    for key in ("probability_pct", "remaining_cost_minor"):
        if case.get(key) is not None:
            results[key] = case[key]

    fault = confirmed_fault_pct(case_file)
    if fault is None:
        return results
    results["third_party_fault_pct"] = fault

    recovered = case.get("recovered_minor") or 0
    amount = recoverable(claim["paid_minor"], claim["deductible_minor"], claim["salvage_minor"], fault, recovered)
    results["recoverable_minor"] = amount

    probability, remaining = case.get("probability_pct"), case.get("remaining_cost_minor")
    if probability is not None and remaining is not None and amount >= 0:
        results["expected_net_minor"] = expected_net(amount, probability, remaining)

    if incoming_payment_id:
        payment = next((p for p in case_file.get("payments", []) if p.get("id") == incoming_payment_id), None)
        if payment and isinstance(payment.get("amount_minor"), int):
            # PROVISIONAL, CR-1 option B: balance = recoverable with this payment counted
            # as recovered. Replace when the team agrees the balance rule.
            results["balance_minor"] = recoverable(
                claim["paid_minor"], claim["deductible_minor"], claim["salvage_minor"],
                fault, recovered + payment["amount_minor"],
            )
    return results
