# Connectors contract (contract 1.0, prompt Section 11)

Only the connectors service (role D) reaches insurer systems. It refuses any outbound action
without a valid approval.

## Request

The worker calls `POST http://connectors:8001/actions` (base URL from `CONNECTORS_URL`):

```json
{ "approval_id": "A-1", "action_type": "send_demand", "unique_key": "send_demand:A-1", "payload": {} }
```

Reply:

```json
{ "status": "sent", "reason": null }
```

Schemas: [action.schema.json](action.schema.json) (`action_request`, `action_response`).

## Checks before acting

Connectors refuse (`status: "refused"`, with a `reason`) unless all of these are true:

1. The approval exists.
2. It was not rejected (`decision` is `approve` or `change`).
3. It has not expired (`expires_at` is in the future). Expiry is a setting: 7 days for testing.
4. The approver has authority (`packages/rules` `may_approve`).
5. `payload_hash(payload)` equals `approvals.payload_hash`.
6. For `legal_action`, both approvals exist (legal and manager).
7. The same `unique_key` was never sent before (`actions.unique_key` is unique).

A reminder (`send_reminder`) uses the approval of the original demand and the wording approved with it.

## Payload hash

Role B writes the only implementation: `packages/case_model/payload_hash.py`.
The api and the connectors both import it. Nobody writes a second copy.

**Definition:** SHA-256 of the payload as UTF-8 JSON, with sorted keys and no extra spaces.
The payload is the approved `proposal` object, without changes.

Reference code (the Phase 1 module must give identical results):

```python
import hashlib
import json

def payload_hash(payload: dict) -> str:
    text = json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(text.encode("utf-8")).hexdigest()
```

ASSUMED details (Q-A2): output is lowercase hex; non-ASCII characters are written as UTF-8,
not as `\uXXXX` escapes (`ensure_ascii=False`); keys are sorted at every nesting level.
Floats never appear in a payload, so number formatting cannot differ between languages.

Test vector: [../examples/payload_hash_vector.json](../examples/payload_hash_vector.json).
