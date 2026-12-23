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

## How to run

```bash
cd subrogation-recovery
python -m pytest packages/agents/tests packages/documents/tests evals -q
python evals/run_evals.py            # add --live to use the configured model
cd packages && python -m agents.demo
```

## Still mocked

| Mock | Real owner | Where |
|---|---|---|
| Case file for C-1042 (loss date 2026-03-14, names, document text invented) | B (`packages/case_model`, `sample_data/`) | `packages/agents/fixtures/case_file_c1042.json` |
| Rule results for C-1042 | D (`packages/rules`) | `packages/agents/fixtures/rule_results_c1042.json` |
| `contracts/agent_output.schema.json` | B (`contracts/`) | `packages/agents/contract_mock/` (the contract test uses B's copy once it exists) |
| Model answers | real model | `packages/agents/fixtures/model_answers_c1042.json`, used when `MODEL_BASE_URL` is not set |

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
4. **`.env.example` (D).** Please add the optional settings `AGENT_MAX_ATTEMPTS`, `MODEL_TIMEOUT_SECONDS`, `WRITE_OFF_AT_OR_BELOW_MINOR`, `MODEL_AUTH`, `MODEL_API_VERSION`, `MODEL_RESPONSE_FORMAT`, `MODEL_HTTP_RETRIES`, `TESSERACT_CMD`, `OCR_LANGUAGES`, `OCR_AUTO_ROTATE` and `OCR_MIN_CONFIDENCE_PCT`.
5. **Tesseract in the worker image (D).** The worker's Docker image needs the `tesseract-ocr` package (plus language packs if `OCR_LANGUAGES` is changed), so scanned PDFs can be read.
6. **Where agent output is checked (D).** The orchestrator in `packages/agents/runtime` already runs the output check. D's worker can call the orchestrator, or call `check_output` itself. Please confirm which.
7. **OCR confidence in the case file (B).** `PageText` now has an optional `ocr_confidence_pct` (0 to 100, null for typed text). Please store it with the page text so the output check can use it.

## Open questions (business, not guessed)

- **Write-off threshold.** Until the rules give a `recommendation`, valuation suggests `write_off` when `expected_net_minor <= WRITE_OFF_AT_OR_BELOW_MINOR` (default 0). A specialist always approves a write-off.
- **Who provides `probability_pct`?** Is it a rule, a setting, or a person's estimate?
- **No recovery found at detection.** The output is `ready` with a reason, so the case can stop at `detect`. Should a person confirm that stop? Section 7 has no `decision_type` for it.
- **OCR engine for production.** Tesseract locally; this depends on the cloud decision.
