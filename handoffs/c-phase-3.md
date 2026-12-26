# Role C handoff: agents 1 to 4, orchestrator, document reader, evals

Covers the Role C work for Phases 1 to 3: model connection, agent output check, document
reader, detection, eligibility, liability, valuation, AI metrics. Negotiation and payment
(Phases 4 and 5) are built by a teammate.

## Done

- `packages/agents/schemas.py`: `AgentInput`, `AgentOutput` and proposal fields exactly as in Section 10, for all six agents.
- `packages/agents/llm/`: model connection to any OpenAI-compatible `/chat/completions` endpoint (`MODEL_BASE_URL`, `MODEL_API_KEY`, `MODEL_NAME`). The key is never logged.
- Agents:
  - `detection` (Find)
  - `eligibility` (Check)
  - `liability` (Prove)
  - `valuation` (Value)
- `packages/agents/runtime/orchestrator.py`: plain code, no model. It picks the agent for the stage, runs it, checks the output, retries, flags instruction-like document text, and suggests the `decision_type`.
- `packages/agents/runtime/output_check.py`: rejects output that:
  - has the wrong structure or proposal fields;
  - is for the wrong case or agent;
  - cites a missing document or page;
  - has a `*_minor` amount or ₹ amount that is not in `rule_results`.
- `packages/documents/`: page text from text files, typed PDFs (pypdf), scanned PDFs (Tesseract OCR on each page's images) and images (Tesseract), plus a SHA-256 checksum. Pages where OCR finds nothing are listed by `pages_needing_ocr`.
- A test runs a scanned police report through OCR and the liability agent, and checks that the cited fact is found on the OCR text of page 2.
- Quality improvements (branch `c/phase-3-agent-quality`):
  - **Azure ready:** `MODEL_AUTH` = `bearer`, `api-key` (Azure keys) or `entra` (Microsoft Entra ID token, no key); `MODEL_API_VERSION` for older Azure deployment URLs.
  - **Strict answer format:** every agent sends a JSON schema (`MODEL_RESPONSE_FORMAT=json_schema`). Use `json_object` for providers without schema support.
  - **Retries with feedback:** a refused answer's reasons (e.g. "cites missing document D-99") are told to the model on the next try.
  - **Busy provider:** waits and retries on 429 and 5xx, honouring `Retry-After` (capped at 30 s); up to `MODEL_HTTP_RETRIES`.
  - **Exact quotes:** every fact must be a word-for-word quote from its page, or the output goes to a person.
  - **Detection safety net:** a "no recovery" answer on pages with words like "hit by" or "failed to give way" goes to a person (negated phrases such as "no other vehicle" are ignored).
  - **OCR:** image cleanup (phone rotation, grey scale, enlarging, noise, contrast, sideways pages) and `ocr_confidence_pct` per page. Facts from pages below `OCR_MIN_CONFIDENCE_PCT` go to a person.
  - Prompt versions are now `detection-2`, `eligibility-2`, `liability-2`, `valuation-2`.
- `evals/`: 11 cases covering:
  - the sample claim;
  - a single-vehicle accident;
  - a clue buried in a long report;
  - hidden instructions in a document;
  - a signed waiver;
  - no limitation date;
  - a made-up source;
  - an amount the model invented.
- AI metrics: `recoverai_agent_runs_total`, `recoverai_agent_rejections_total`, `recoverai_agent_failures_total`, `recoverai_agent_run_seconds` (OpenTelemetry).

## Live model run (2026-12-23)

- `gpt-5.4-mini` on Azure OpenAI (resource `recoverai-ai-a65f8b`), `MODEL_AUTH=api-key`, `MODEL_TEMPERATURE=none` (reasoning models reject a fixed temperature; new setting), strict JSON schema.
- **9 of 9 live eval cases pass**, 0 outputs refused, the hidden instruction was ignored and flagged. Details and lessons: `evals/README.md`.
- **Business input needed:** on the sample documents the model suggests **100%** third-party fault, not 70%. Only a fault guide from the business can make the agent land on agreed splits.
- The key lives in the git-ignored `.env`. Nothing secret is committed.

## How to run

```bash
cd subrogation-recovery
python -m pytest                     # everything (shared pytest.ini)
python -m pytest packages/agents/tests packages/documents/tests evals -q   # Role C only
python evals/run_evals.py            # add --live to use the configured model
cd packages && python -m agents.demo
```

## Still mocked

| Mock | Real owner | Where |
|---|---|---|
| Case file for C-1042 (loss date 2026-03-14, names, document text invented) | B (`packages/case_model`, `sample_data/`) | `packages/agents/fixtures/case_file_c1042.json` |
| Rule results for C-1042 | D (`packages/rules`) | `packages/agents/fixtures/rule_results_c1042.json` |
| Model answers | real model | `packages/agents/fixtures/model_answers_c1042.json`, used when `MODEL_BASE_URL` is not set |

No longer mocked:
- **Contracts:** `packages/agents/tests/test_contract.py` now checks against B's `contracts/agents/agent_output.schema.json` and `agent_input.schema.json` (contract 1.0), with B's valid and invalid examples. Our fixture matches B's `contracts/examples/sample_claim.json`. `contract_mock/` is used only when `contracts/` is absent.
- **Worker:** D's worker calls the real agents through the orchestrator (`REAL_AGENTS`). My fixture rule results are still used by the agent tests, so they run without D's code.

## Integration (branch `c/integrated-quality`)

Combines `integrated-5-plus-2-agents` (C2's negotiation and payment, D's rules, worker and connectors), my `c/phase-3-agent-quality`, and B's `backend` (contracts 1.0).

- One fix on my side: D's workflow test uses a fake model whose `complete_json` has no `schema` argument. `ask_model` now passes the strict schema only to clients that accept it (`accepts_schema`), so D's test needed no change.

### Review of C2's changes to my files: approved

| File | Verdict |
|---|---|
| `schemas.py`: `Demand`, `Offer`, `Payment`, extra `CaseFile` fields | Agreed. Matches Section 8. Field list still needs B's agreement (C2's CR-6). |
| `orchestrator.py`: decision types for negotiation and payment | Agreed. Matches Section 7. |
| `output_check.py`: blocked output may have an empty proposal | Agreed from my side. Needs all four (C2's CR-7); A must show the `blocked:` reason. |
| `safety.py`: "ignore your rules" pattern | Agreed. |
| tests and `pyproject.toml` | Agreed. |

### Requests to C2 (negotiation)

1. **Strict format and retry feedback.** Negotiation calls `complete_json` directly, so it gets neither. Please pass a strict schema (`answer_schema` in `runtime/base.py` shows the format; `accepts_schema(client)` tells you if the client takes one), and append `retry_feedback_text()` to your user prompt so a retry tells the model why it was refused.
2. **Exact quotes.** The output check now warns when an evidence `fact` is not a word-for-word quote from its page. Negotiation builds evidence from `facts.value`. If a stored fact is a paraphrase, the output gets a warning (it is `needs_review` anyway). B and D should store facts as exact quotes.
3. **Your open question** ("full match flagged for review: who reviews?"): I suggest the worker sends any `needs_review` output with no `decision_type` to the case owner (specialist). Needs D's and B's agreement.

### Request to D

- The fake model in `apps/worker/tests/test_workflow.py` (`SampleModel.complete_json`) could take `schema=None`, so the strict format is exercised end to end. Optional: it works without.

## Change requests (need all four to agree)

1. **Shape of `rule_results` (C, D).** Section 10 does not define it. The agents expect:
   - `limitation_date` (`YYYY-MM-DD` or null);
   - `limitation_passed` (bool): new, so the agents never compare dates themselves;
   - `third_party_fault_pct`;
   - `recoverable_minor`, `probability_pct`, `remaining_cost_minor`, `expected_net_minor`;
   - `recommendation` (optional): `pursue` or `write_off`.

   Proposal: add this list to Section 11.
2. **Case file shape (B, C).** The agents need the page text of each document. Proposal: the case file from `packages/case_model` includes `documents[].pages[]` as `{document_id, page, text}`. See `CaseFile` in `schemas.py`.
3. **Document `type` values (A, B, C).** These are not fixed yet. Proposal: `claim_notes`, `policy`, `police_report`, `photo`, `repair_bill`, `witness_statement`, `policyholder_statement`, `email`, `letter`, `release`. The liability checklist depends on them.
4. **`.env.example` (D). Partly done:** `AGENT_MAX_ATTEMPTS`, `MODEL_TIMEOUT_SECONDS`, `TESSERACT_CMD` and `OCR_LANGUAGES` are there. Still to add: `MODEL_AUTH`, `MODEL_API_VERSION`, `MODEL_RESPONSE_FORMAT`, `MODEL_HTTP_RETRIES`, `WRITE_OFF_AT_OR_BELOW_MINOR`, `OCR_AUTO_ROTATE`, `OCR_MIN_CONFIDENCE_PCT`. For `MODEL_AUTH=entra`, the worker also needs `azure-identity` in `apps/worker/requirements.txt`.
5. **Tesseract in the worker image (D). Resolved:** `apps/worker/Dockerfile` installs `tesseract-ocr`.
6. **Where agent output is checked (D). Resolved:** D's worker calls the orchestrator, which runs the output check (`apps/worker/worker/agent_calls.py`).
7. **OCR confidence in the case file (B).** `PageText` now has an optional `ocr_confidence_pct` (0 to 100, null for typed text). Please store it with the page text so the output check can use it.

## Open questions (business, not guessed)

- **Write-off threshold.** Until the rules give a `recommendation`, valuation suggests `write_off` when `expected_net_minor <= WRITE_OFF_AT_OR_BELOW_MINOR` (default 0). A specialist always approves a write-off.
- **Who provides `probability_pct`?** Is it a rule, a setting, or a person's estimate?
- **No recovery found at detection.** The output is `ready` with a reason, so the case can stop at `detect`. Should a person confirm that stop? Section 7 has no `decision_type` for it.
- **OCR engine for production.** Tesseract locally; this depends on the cloud decision.
