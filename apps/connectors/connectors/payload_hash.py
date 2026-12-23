"""TEMPORARY copy of the payload hash (Section 11).

B owns the real function in `packages/case_model/payload_hash.py`, and the api
and connectors must both use that one. At integration, delete this file and
import B's function in guard.py instead.

SHA-256 of the payload as UTF-8 JSON, with sorted keys and no extra spaces.
"""

import hashlib
import json
from typing import Any


def payload_hash(payload: dict[str, Any]) -> str:
    text = json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(text.encode("utf-8")).hexdigest()
