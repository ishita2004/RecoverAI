"""The fixed rules (Section 11). Owner: D.

Only this package calculates dates, amounts and authority. It must never
import anything from packages/agents (Rule 8).

Money is an integer number of paise. Percentages are integers from 0 to 100.
Rounding is half up to a whole paisa.
"""

from __future__ import annotations

from datetime import date, timedelta

from packages.rules import settings

DECISION_TYPES = frozenset({
    "eligibility_unclear", "fault_split", "write_off", "demand_issue",
    "reply_issue", "settlement", "legal_action", "payment_mismatch",
})
ROLES = frozenset({"specialist", "manager", "legal", "finance", "compliance", "admin"})


def _check_minor(name: str, value: int) -> None:
    if not isinstance(value, int) or isinstance(value, bool):
        raise TypeError(f"{name} must be an integer number of paise")
    if value < 0:
        raise ValueError(f"{name} must not be negative")


def _check_pct(name: str, value: int) -> None:
    if not isinstance(value, int) or isinstance(value, bool):
        raise TypeError(f"{name} must be an integer percentage")
    if not 0 <= value <= 100:
        raise ValueError(f"{name} must be between 0 and 100")


def percent_of(amount_minor: int, pct: int) -> int:
    """amount x pct / 100, rounded half up to a whole paisa."""
    _check_minor("amount_minor", amount_minor)
    _check_pct("pct", pct)
    return (amount_minor * pct + 50) // 100


def limitation_date(jurisdiction: str, loss_type: str, loss_date: date) -> date | None:
    """The last day to start recovery, or None if no limit is configured.

    None means the case is urgent and goes to legal the same day.
    `loss_type` is part of the agreed signature; no configured limit
    depends on it yet.
    """
    days = settings.LIMITATION_DAYS.get(jurisdiction)
    if days is None:
        return None
    return loss_date + timedelta(days=days)


def limitation_passed(limitation: date | None, today: date) -> bool:
    """True when the time limit has passed. No date means no known limit: not passed,
    but the case is urgent for legal (see limitation_date)."""
    return limitation is not None and today > limitation


def recoverable(
    paid_minor: int,
    deductible_minor: int,
    salvage_minor: int,
    third_party_fault_pct: int,
    recovered_minor: int,
) -> int:
    """(paid + deductible - salvage) x third-party fault - already recovered.

    Open question for the team: what to return when more has been recovered
    than is owed. For now the plain result is returned, which can be negative.
    """
    for name, value in (("paid_minor", paid_minor), ("deductible_minor", deductible_minor),
                        ("salvage_minor", salvage_minor), ("recovered_minor", recovered_minor)):
        _check_minor(name, value)
    loss = paid_minor + deductible_minor - salvage_minor
    if loss < 0:
        raise ValueError("salvage is larger than paid plus deductible")
    return percent_of(loss, third_party_fault_pct) - recovered_minor


def expected_net(recoverable_minor: int, probability_pct: int, remaining_cost_minor: int) -> int:
    """recoverable x probability of recovery - cost still to spend. Can be negative,
    which means pursuing the case is expected to cost more than it brings back."""
    _check_minor("recoverable_minor", recoverable_minor)
    _check_minor("remaining_cost_minor", remaining_cost_minor)
    return percent_of(recoverable_minor, probability_pct) - remaining_cost_minor


def may_approve(role: str, authority_limit_minor: int, decision_type: str, amount_minor: int) -> bool:
    """True if a user with this role and authority limit may approve this decision."""
    if role not in ROLES or decision_type not in DECISION_TYPES:
        return False
    if not isinstance(authority_limit_minor, int) or isinstance(authority_limit_minor, bool):
        return False
    if not isinstance(amount_minor, int) or isinstance(amount_minor, bool) or amount_minor < 0:
        return False
    if decision_type == "settlement":
        # Section 7: "a user whose authority limit covers the amount".
        return authority_limit_minor >= amount_minor
    return role in settings.APPROVER_ROLES[decision_type]
