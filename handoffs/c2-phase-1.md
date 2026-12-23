# C2 handoff: negotiation and payment agents, integrated with C1's runtime

Role C2 (second AI developer). Shared prompt v1.0. Updated 2026-12-23.

## Done

- **All six agents run through C1's orchestrator.** Negotiation and payment now use C1's shared code:
  - `agents.schemas` (`AgentInput`, `AgentOutput`, `CaseFile`);
  - `agents.llm` (`get_model_client().complete_json`, `ScriptedModelClient`);
  - `agents.runtime` (`SYSTEM_RULES`, `parse_draft`, `format_inr`, `check_output`, `Orchestrator`).

  The temporary `runtime_stub.py` and `mock_model.py` are deleted.
- **Negotiation ("Ask")**, `packages/agents/negotiation/`: handles the `demand`, `reply` and `settlement` tasks.
  - The model writes `{{amount}}` and `{{fault_pct}}`; code fills them in from `rule_results` and the approved fault split.
  - A draft is blocked if it contains any other amount or percentage, concession wording, an unsourced fact or a citation not in the facts list.
  - A wrong JSON shape raises `AgentDraftError`, so the orchestrator asks the model again.
  - Reply text goes to the model inside `<document>` tags.
- **Payment ("Collect")**, `packages/agents/payment/`: matching is plain comparison, with no model.
  - `full` gives `ready`; `partial` or `unmatched` gives `needs_review`.
  - The balance is copied from `rule_results["balance_minor"]`.
- **Evals:** `evals/negotiation/` and `evals/payment/` cover all 7 Section 14 cases, plus guards. They use C1's scripted model and her `check_output`.
- **Full AI pipeline test:** `tests/test_ai_pipeline.py` runs the sample claim through all six agents with C1's orchestrator.
  - The worker test `apps/worker/tests/test_workflow.py::test_sample_claim_with_all_six_real_agents` does the same through Temporal, from start to `closed`.

## Changes made to C1's files (please review, C1)

| File | Change | Why |
|---|---|---|
| `packages/agents/schemas.py` | Added `Demand`, `Offer`, `Payment`, plus `CaseFile.demands/offers/payments`, `reply_document_id`, `incoming_payment_id`, `candidate_demands` | The payment agent needs Section 8 demands and payments. `CaseFile` ignores unknown fields, so these were dropped before (C2's CR-6, CR-7). |
| `packages/agents/runtime/orchestrator.py` | `decision_type_for` now covers negotiation (`demand_issue`, `reply_issue`, `settlement`) and payment (`payment_mismatch`) | Its docstring left these to C2. |
| `packages/agents/runtime/output_check.py` | A `blocked` output may have an empty `proposal` | A blocked agent should not invent a proposal. Its reason goes in `conflicts` with a `blocked:` prefix (C2's CR-7). |
| `packages/agents/runtime/safety.py` | New pattern for "ignore your rules / instructions" | The wording of the shared test case 3 was not flagged before. |
| `packages/agents/tests/test_orchestrator.py` | "Teammate agents not built yet" became "all six agents are available" | They are built now. |
| `packages/agents/pyproject.toml` | Added `agents.negotiation`, `agents.payment` | So that installing the package includes them. |

## How to run

```
python -m pytest            # everything; or: python -m pytest evals/negotiation evals/payment tests/test_ai_pipeline.py
```

## Still open (change requests)

- **CR-1:** one list of rule result keys. C1 expects `limitation_date`, `limitation_passed`, `third_party_fault_pct`, `recoverable_minor`, `probability_pct`, `remaining_cost_minor`, `expected_net_minor`, `currency` and optionally `recommendation`. C2 adds `balance_minor` and `settlement_minor`. D's worker now fills in everything except `settlement_minor` and `recommendation`; its `balance_minor` is provisional.
- **CR-2:** settlement fields and the value given up.
- **CR-3:** reminder text.
- **CR-4: resolved.** The shared model call is C1's `complete_json`.
- **CR-5:** "confirmed" is read as a liability `fault_split` proposal with status `approved` or `changed`.
- **CR-6, CR-7:** now in `CaseFile`, pending C1 and B's agreement.
- **Full match flagged for review.** If any document contains instruction-like text, the orchestrator turns a full match from `ready` into `needs_review`, but no `decision_type` covers that case. Who reviews it?
