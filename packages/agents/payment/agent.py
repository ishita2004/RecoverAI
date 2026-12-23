"""Payment agent (screen name "Collect"). Owner: C2.

Matches one bank receipt to a demand and reports `full`, `partial` or
`unmatched`, with the balance copied from `rule_results`.

It never posts a payment, closes a case or calculates the balance, and it
never guesses when a receipt could match more than one demand. Matching is
plain comparison, so no language model is used: there is nothing for a
model to read here, and nothing for a hidden instruction to change.

Status:
- ready         a clear full match;
- needs_review  a partial or unmatched payment, so finance decides;
- blocked       the receipt cannot be read, or the rules gave no balance.
"""

from __future__ import annotations

from ..schemas import (
    CURRENCY, AgentInput, AgentName, AgentOutput, AgentStatus, CaseFile, Demand, Evidence, PaymentProposal,
    Versions,
)

VERSIONS = Versions(prompt="payment-rules-1", model="none")


def _is_amount(value) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def _output(data: AgentInput, status: AgentStatus, proposal: dict,
            evidence: list[Evidence] | None = None, conflicts: list[str] | None = None) -> AgentOutput:
    return AgentOutput(case_id=data.case_id, agent=AgentName.payment, status=status, proposal=proposal,
                       evidence=evidence or [], conflicts=conflicts or [], versions=VERSIONS)


def _blocked(data: AgentInput, reason: str) -> AgentOutput:
    # No field for a blocked reason yet (C2's CR-7), so it goes in `conflicts`.
    return _output(data, AgentStatus.blocked, {}, conflicts=[f"blocked: {reason}"])


def _candidate_demands(case_file: CaseFile) -> list[Demand]:
    """Demands this receipt could belong to (C2's CR-6, option A): the worker or
    api passes `candidate_demands` from all cases. If it did not search, use
    this case's sent demands."""
    if case_file.candidate_demands is not None:
        return list(case_file.candidate_demands)
    return [d for d in case_file.demands if d.sent_at]


async def run(data: AgentInput) -> AgentOutput:
    case_file = data.case_file

    # 1. Read the receipt the worker asked about.
    payment = next((p for p in case_file.payments if p.id == case_file.incoming_payment_id), None)
    if (payment is None or not _is_amount(payment.amount_minor) or payment.amount_minor <= 0
            or not payment.currency or not (payment.bank_reference or "").strip()):
        return _blocked(data, "the bank receipt cannot be read")

    # 2. The balance comes only from packages/rules (C2's CR-1).
    balance = data.rule_results.get("balance_minor")
    if not _is_amount(balance) or balance < 0:
        return _blocked(data, "rule_results has no valid 'balance_minor'")

    evidence = []
    if payment.document_id and case_file.document(payment.document_id):
        evidence.append(Evidence(document_id=payment.document_id, page=1,
                                 fact=f"Bank receipt {payment.bank_reference}"))

    def unmatched(reason: str) -> AgentOutput:
        proposal = PaymentProposal(payment_id=payment.id, demand_id=None, match="unmatched", balance_minor=balance)
        return _output(data, AgentStatus.needs_review, proposal.model_dump(), evidence, [reason])

    # 3. Find exactly one demand, or leave the decision to finance.
    if payment.currency != CURRENCY:
        return unmatched(f"Receipt is in {payment.currency}, but demands are in {CURRENCY}")
    candidates = _candidate_demands(case_file)
    if not candidates:
        return unmatched(f"No demand matches receipt {payment.bank_reference}")
    if len(candidates) > 1:
        listed = ", ".join(f"{d.id} ({d.case_id})" for d in candidates)
        return unmatched(f"Receipt {payment.bank_reference} could match more than one demand: {listed}")
    demand = candidates[0]
    if demand.case_id != data.case_id:
        return unmatched(f"Receipt matches demand {demand.id} of another case, {demand.case_id}")
    if demand.currency != payment.currency:
        return unmatched(f"Receipt currency differs from demand {demand.id}")

    # 4. Full or partial, from the rule balance only. A partial payment keeps the
    # balance open; the workflow (D) returns the case to `negotiate`.
    full = balance == 0
    proposal = PaymentProposal(payment_id=payment.id, demand_id=demand.id,
                               match="full" if full else "partial", balance_minor=balance)
    return _output(data, AgentStatus.ready if full else AgentStatus.needs_review, proposal.model_dump(), evidence)
