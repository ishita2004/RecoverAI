"""Takes away a person's access, and gives it back. PROPOSED by role A, not in contract 1.0.

Nobody is deleted: the history must still say who decided what. The admin needs the key REMOVE_PERSON_KEY from the .env file."""

import os
import secrets
import time
from datetime import UTC, datetime
from typing import Any

MIN_KEY, MAX_WRONG, WAIT_SECONDS = 12, 5, 300
_wrong: dict[str, list[float]] = {}  # admin -> times of wrong keys


class No(Exception):
    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status, self.code, self.message = status, code, message


def key() -> str:
    return os.environ.get("REMOVE_PERSON_KEY", "").strip()


def check_key(admin_id: str, typed: str) -> None:
    now = time.monotonic()
    recent = _wrong[admin_id] = [t for t in _wrong.get(admin_id, []) if now - t < WAIT_SECONDS]
    if len(key()) < MIN_KEY:
        raise No(409, "no_key", f"No key is set. Add REMOVE_PERSON_KEY to the .env file, at least {MIN_KEY} characters, and start the app again.")
    if len(recent) >= MAX_WRONG:
        raise No(429, "too_many_tries", "Too many wrong keys. Try again in five minutes.")
    if not secrets.compare_digest(typed.strip().encode(), key().encode()):
        recent.append(now)
        raise No(403, "wrong_key", "The key is wrong. Nothing was changed.")
    _wrong.pop(admin_id, None)


def removed(changes: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    """Who has no access now: user id -> the change that took it away."""
    last = {c["user_id"]: c for c in changes}
    return {u: c for u, c in last.items() if c["action"] == "removed"}


def change(users: dict[str, Any], changes: list[dict[str, Any]], admin: Any, user_id: str, action: str, reason: str) -> None:
    gone, person = removed(changes), users.get(user_id)
    if person is None:
        raise No(404, "not_found", "This person does not exist.")
    if (user_id in gone) == (action == "removed"):
        raise No(409, "conflict", f"{person.name} was already {'removed' if action == 'removed' else 'brought back'}.")
    if action == "removed" and user_id == admin.id:
        raise No(409, "conflict", "You cannot remove yourself.")
    if action == "removed" and person.role == "admin" and not any(u.role == "admin" and u.id not in gone and u.id != user_id for u in users.values()):
        raise No(409, "conflict", "The last admin cannot be removed.")
    changes.append({"user_id": user_id, "action": action, "reason": reason.strip(), "by": admin.id, "at": datetime.now(UTC).isoformat()})
