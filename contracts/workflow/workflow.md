# Workflow contract (contract 1.0, prompt Section 11)

Role D owns the workflow, worker and rules. Role B's api starts the workflow and sends signals.

## Temporal names

| Item | Value |
|---|---|
| Workflow type | `RecoveryCaseWorkflow` |
| Workflow ID | `case-<case_id>`, for example `case-C-1042` |
| Task queue | `recovery` |
| Started by | api, from `POST /claims/import` |
| Workflow input | **OPEN (Q-O3)**. Proposal: `{"case_id": "C-1042"}` |

## Signals (api -> workflow)

Payloads are defined in [signals.schema.json](signals.schema.json).

| Signal name | Payload | Sent when |
|---|---|---|
| `decision_recorded` | `proposal_id`, `approval_id`, `decision` | `POST /proposals/{id}/decision` stores an approval |
| `reply_received` | `document_id` | `POST /webhooks/replies` stores the reply as a document |
| `payment_received` | `payment_id` | `POST /webhooks/payments` stores the payment |

ASSUMED (Q-A9): the api stores the record first and sends the signal after that, so the workflow
can always read the full record through `packages/case_model`.

## Fixed rules (`packages/rules`, role D)

```python
limitation_date(jurisdiction: str, loss_type: str, loss_date: date) -> date | None
recoverable(paid_minor: int, deductible_minor: int, salvage_minor: int,
            third_party_fault_pct: int, recovered_minor: int) -> int
expected_net(recoverable_minor: int, probability_pct: int, remaining_cost_minor: int) -> int
may_approve(role: str, authority_limit_minor: int, decision_type: str, amount_minor: int) -> bool
```

- Recoverable = (paid + deductible - salvage) x third-party fault - already recovered
- Expected net = recoverable x probability of recovery - cost still to spend
- Fractions of a paisa round half up.
- If `limitation_date` returns `None`, the case is urgent and goes to legal the same day.
- `DEMO` jurisdiction: 1,095 days from the loss date. Test value only, not a real legal limit.
- `packages/rules` must not import anything from `packages/agents`.
- Only `packages/rules` calculates dates, amounts and authority. The model never does.
