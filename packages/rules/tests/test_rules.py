"""Tests for the fixed rules, including the shared sample claim (Section 12)."""

import ast
from datetime import date
from pathlib import Path

import pytest

from packages.rules import expected_net, limitation_date, limitation_passed, may_approve, percent_of, recoverable


# --- Sample claim C-1042 ----------------------------------------------------


def test_sample_claim_recoverable():
    assert recoverable(19000000, 1000000, 2000000, 70, 0) == 12600000


def test_sample_claim_expected_net():
    assert expected_net(12600000, 60, 800000) == 6760000


def test_sample_claim_balance_after_partial_payment_via_recovered():
    # Shows CR-1 option B: recoverable with the amount already recovered.
    assert recoverable(19000000, 1000000, 2000000, 70, 10000000) == 2600000


def test_demo_limitation_is_1095_days():
    assert limitation_date("DEMO", "motor_damage", date(2026, 3, 14)) == date(2029, 3, 13)


def test_unknown_jurisdiction_has_no_date_so_case_is_urgent():
    assert limitation_date("XX", "motor_damage", date(2026, 3, 14)) is None


def test_limitation_passed():
    limit = date(2029, 3, 13)
    assert limitation_passed(limit, date(2029, 3, 13)) is False   # last day still allowed
    assert limitation_passed(limit, date(2029, 3, 14)) is True
    assert limitation_passed(None, date(2029, 3, 14)) is False


# --- Rounding and input checks ----------------------------------------------


@pytest.mark.parametrize("amount, pct, expected", [
    (101, 50, 51),     # 50.5 -> 51 (half up)
    (99, 50, 50),      # 49.5 -> 50
    (3, 33, 1),        # 0.99 -> 1
    (1, 49, 0),        # 0.49 -> 0
    (0, 70, 0),
    (12345, 100, 12345),
])
def test_percent_of_rounds_half_up(amount, pct, expected):
    assert percent_of(amount, pct) == expected


@pytest.mark.parametrize("bad", [1.5, "100", True, None])
def test_money_must_be_integer(bad):
    with pytest.raises(TypeError):
        recoverable(bad, 0, 0, 70, 0)


def test_fault_pct_out_of_range():
    with pytest.raises(ValueError):
        recoverable(100, 0, 0, 101, 0)


def test_negative_money_refused():
    with pytest.raises(ValueError):
        recoverable(100, -1, 0, 70, 0)


def test_salvage_larger_than_loss_refused():
    with pytest.raises(ValueError):
        recoverable(100, 0, 200, 70, 0)


# --- Authority ---------------------------------------------------------------


@pytest.mark.parametrize("role, decision_type, allowed", [
    ("legal", "eligibility_unclear", True),
    ("specialist", "eligibility_unclear", False),
    ("specialist", "fault_split", True),
    ("specialist", "write_off", True),
    ("specialist", "demand_issue", True),
    ("specialist", "reply_issue", True),
    ("manager", "fault_split", False),
    ("legal", "legal_action", True),
    ("manager", "legal_action", True),
    ("specialist", "legal_action", False),
    ("finance", "payment_mismatch", True),
    ("specialist", "payment_mismatch", False),
    ("admin", "fault_split", False),
])
def test_may_approve_by_role(role, decision_type, allowed):
    assert may_approve(role, 0, decision_type, 0) is allowed


def test_settlement_needs_enough_authority():
    assert may_approve("manager", 12600000, "settlement", 12600000) is True
    assert may_approve("manager", 12599999, "settlement", 12600000) is False


def test_unknown_role_or_decision_is_refused():
    assert may_approve("intern", 10**9, "settlement", 1) is False
    assert may_approve("specialist", 0, "close_case", 0) is False


# --- Rule 8 -----------------------------------------------------------------


def test_rules_never_import_agents():
    rules_dir = Path(__file__).resolve().parents[1]
    for path in rules_dir.rglob("*.py"):
        tree = ast.parse(path.read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            names = []
            if isinstance(node, ast.Import):
                names = [a.name for a in node.names]
            elif isinstance(node, ast.ImportFrom) and node.module:
                names = [node.module]
            for name in names:
                assert not name.startswith("packages.agents"), f"{path.name} imports {name}"
