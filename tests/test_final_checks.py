"""End-to-end final checks (Section 13). D leads; run after integration.

These need the whole system (api from B, web from A, real agents from C).
Run with the stack up:   RECOVERAI_E2E=1 python -m pytest tests

What is already proven before integration, at service level:
  - full claim run through Temporal ........ apps/worker/tests/test_workflow.py
  - refused send without approval ......... apps/connectors/tests (test_refused_send_without_approval)
  - refused send after an edited letter ... apps/connectors/tests (test_refused_send_after_edited_letter)
  - no duplicate send ...................... apps/connectors/tests (test_no_duplicate_send)
  - hidden instructions ignored ............ evals/negotiation (test_3_*)
"""

import os

import pytest

pytestmark = pytest.mark.skipif(os.environ.get("RECOVERAI_E2E") != "1",
                                reason="needs the integrated stack (set RECOVERAI_E2E=1)")

API = os.environ.get("VITE_API_URL", "http://localhost:8000")


@pytest.mark.parametrize("check", [
    "full claim run: import CL-1042 via POST /claims/import and reach stage closed",
    "refused send without approval",
    "refused send after an edited letter",
    "no duplicate send",
    "access blocked to another person's case",
    "hidden instructions in a document ignored",
    "recovery after a restart: stop the worker mid-case, restart, case continues",
])
def test_final_check(check):
    pytest.fail(f"not written yet, needs B's api contract in contracts/: {check}")
