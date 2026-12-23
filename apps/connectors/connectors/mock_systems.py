"""Mock insurer systems, used locally and in tests. No real system is reached.

  - MockMailbox:     receives demands, reminders and replies ("the mock inbox")
  - MockClaimSystem: receives claim updates
  - MockLedger:      receives posted payments

Each real adapter will have the same `deliver(action_type, payload)` method.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any


class _MockSystem:
    def __init__(self) -> None:
        self.received: list[dict[str, Any]] = []

    def deliver(self, action_type: str, unique_key: str, payload: dict[str, Any]) -> None:
        self.received.append({
            "action_type": action_type,
            "unique_key": unique_key,
            "payload": payload,
            "received_at": datetime.now(UTC).isoformat(),
        })


class MockMailbox(_MockSystem):
    pass


class MockClaimSystem(_MockSystem):
    pass


class MockLedger(_MockSystem):
    pass


class MockSystems:
    def __init__(self) -> None:
        self.mailbox = MockMailbox()
        self.claims = MockClaimSystem()
        self.ledger = MockLedger()

    def for_action(self, action_type: str) -> _MockSystem:
        if action_type in ("send_demand", "send_reminder", "send_reply"):
            return self.mailbox
        if action_type == "update_claim":
            return self.claims
        if action_type == "post_payment":
            return self.ledger
        raise ValueError(f"no system for {action_type}")
