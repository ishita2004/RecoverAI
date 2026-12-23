"""The output check rejects bad structure, missing sources and changed amounts."""

import copy

import pytest

from agents.runtime import check_output
from agents.schemas import AgentName

GOOD = {
    "case_id": "C-1042",
    "agent": "liability",
    "status": "needs_review",
    "proposal": {"third_party_fault_pct": 70, "checklist": []},
    "evidence": [{"document_id": "D-7", "page": 2, "fact": "Third party failed to give way"}],
    "conflicts": [],
    "versions": {"prompt": "liability-1", "model": "m"},
}

VALUATION = {
    **GOOD,
    "agent": "valuation",
    "status": "ready",
    "proposal": {"explanation": "Recoverable ₹1,26,000.", "recommendation": "pursue"},
}


def _changed(base, **fields):
    out = copy.deepcopy(base)
    out.update(fields)
    return out


def test_good_output_passes(make_input):
    assert check_output(GOOD, make_input(), AgentName.liability).ok


@pytest.mark.parametrize("bad, message", [
    (_changed(GOOD, extra="x"), "Wrong structure"),
    (_changed(GOOD, status="done"), "Wrong structure"),
    (_changed(GOOD, case_id="C-9"), "expected C-1042"),
    (_changed(GOOD, proposal={"third_party_fault_pct": 170, "checklist": []}), "Wrong proposal"),
    (_changed(GOOD, proposal={"fault": 70}), "Wrong proposal"),
    (_changed(GOOD, evidence=[{"document_id": "D-99", "page": 1, "fact": "x"}]), "missing document D-99"),
    (_changed(GOOD, evidence=[{"document_id": "D-7", "page": 9, "fact": "x"}]), "missing page 9"),
    (_changed(GOOD, status="ready", evidence=[]), "no evidence"),
])
def test_bad_output_is_rejected(make_input, bad, message):
    result = check_output(bad, make_input(), AgentName.liability)
    assert not result.ok
    assert any(message in e for e in result.errors), result.errors


def test_wrong_agent_is_rejected(make_input):
    result = check_output(GOOD, make_input(), AgentName.detection)
    assert any("expected detection" in e for e in result.errors)


def test_rupee_amount_from_rules_passes(make_input):
    assert check_output(VALUATION, make_input(), AgentName.valuation).ok


def test_changed_rupee_amount_is_rejected(make_input):
    bad = _changed(VALUATION, proposal={"explanation": "Recoverable ₹1,33,000.", "recommendation": "pursue"})
    result = check_output(bad, make_input(), AgentName.valuation)
    assert any("₹1,33,000" in e for e in result.errors)


def test_minor_field_must_equal_rule_result(make_input):
    # Use the negotiation proposal format to test *_minor fields directly.
    out = _changed(GOOD, agent="negotiation", proposal={
        "kind": "demand", "recipient": "Example General Insurance", "amount_minor": 12600001,
        "currency": "INR", "letter_text": "Please pay.", "attachment_ids": ["D-7"],
    })
    result = check_output(out, make_input(), AgentName.negotiation)
    assert any("not an amount from the rules" in e for e in result.errors)


def test_unsupported_fact_is_a_warning(make_input):
    out = _changed(GOOD, evidence=[{"document_id": "D-7", "page": 2, "fact": "Driver was drunk and speeding"}])
    result = check_output(out, make_input(), AgentName.liability)
    assert result.ok
    assert result.warnings


@pytest.mark.parametrize("fact, on_page", [
    ("Third party failed to give way at the junction", True),
    ("THIRD PARTY failed to give way, at the junction.", True),        # case and punctuation ignored
    ("from the side road. Third party failed", True),                  # across a line break
    ("Vehicle 2 entered ... failed to give way", True),                # cut with "..."
    ("The third party did not give way", False),                       # paraphrase
    ("failed to give way ... Vehicle 2 entered", False),               # parts out of order
    ("give way at the junction quickly", False),                       # extra words
])
def test_facts_must_be_exact_quotes(make_input, fact, on_page):
    out = _changed(GOOD, evidence=[{"document_id": "D-7", "page": 2, "fact": fact}])
    result = check_output(out, make_input(), AgentName.liability)
    assert result.ok
    assert (not result.warnings) == on_page, result.warnings


def test_low_ocr_confidence_is_a_warning(case_file, make_input):
    page = case_file.document("D-7").pages[1]
    case_file.document("D-7").pages[1] = page.model_copy(update={"ocr_confidence_pct": 41})

    result = check_output(GOOD, make_input(case_file=case_file), AgentName.liability)

    assert result.ok
    assert any("low confidence (41%)" in w for w in result.warnings)
