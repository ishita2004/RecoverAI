"""A history that cannot be changed in secret. PROPOSED by role A, not in contract 1.0.

Every record gets a seal, made from the record itself and the seal before it. If someone changes, adds or removes an
old record, its seal does not fit any more, and the check names the first record that is wrong.
Known limit: a person who can also write new seals for everything after it is not caught. For that, the newest seal
must also be kept in another place, for example with the auditor."""

import copy
import hashlib
import json
from typing import Any


def seal(previous: str, record: dict[str, Any]) -> str:
    return hashlib.sha256((previous + json.dumps(record, sort_keys=True, ensure_ascii=False)).encode()).hexdigest()


def extend(records: list[dict[str, Any]], seals: list[str]) -> None:
    """Seals every record that has none yet."""
    for record in records[len(seals):]:
        seals.append(seal(seals[-1] if seals else "", record))


def first_wrong(records: list[dict[str, Any]], seals: list[str]) -> int | None:
    """The place of the first record that does not fit, or None if everything fits."""
    previous = ""
    for i, record in enumerate(records[:len(seals)]):
        if seal(previous, record) != seals[i]:
            return i
        previous = seals[i]
    return len(records) if len(records) < len(seals) else None  # records at the end were removed


def with_new_reason(records: list[dict[str, Any]], record_id: str, reason: str) -> list[dict[str, Any]]:
    """A copy in which somebody rewrote the reason of one decision."""
    return [{**copy.deepcopy(r), "details": {**r["details"], "reason": reason}} if r["id"] == record_id else r for r in records]
