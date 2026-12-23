# packages/agents (Role C)

The AI agents of RecoverAI and the runtime that runs them.

| Agent | Screen | Built by | Folder |
|---|---|---|---|
| detection | Find | Role C | `detection/agent.py` |
| eligibility | Check | Role C | `eligibility/agent.py` |
| liability | Prove | Role C | `liability/agent.py` |
| valuation | Value | Role C | `valuation/agent.py` |
| negotiation | Ask | teammate | `negotiation/agent.py` (not here yet) |
| payment | Collect | teammate | `payment/agent.py` (not here yet) |

Each agent has one function: `async def run(data: AgentInput) -> AgentOutput`.

## Layout

```
schemas.py           AgentInput, AgentOutput, proposal fields (Section 10), case file mock
llm/                 model connection (OpenAI-compatible /chat/completions) and offline client
runtime/
  orchestrator.py    picks the agent for the stage, runs it, checks it, retries
  output_check.py    rejects wrong structure, missing sources, changed amounts
  safety.py          flags document text that reads like an instruction
  prompting.py       shared system rules; documents wrapped in <document> tags
  money.py           formats rule amounts as ₹; finds ₹ amounts in text
  metrics.py         AI metrics (in memory and OpenTelemetry)
fixtures/            sample claim C-1042: case file, fixed rule results, model answers
contract_mock/       JSON schema of AgentOutput until B adds it to contracts/
demo.py              runs the four agents on the sample claim
tests/
```

## How the rules of Section 2 are kept

- **Agents only suggest.** Agents have no tools and send nothing. Liability always
  returns `needs_review` (fault split). Write-off and unclear eligibility do too.
- **No model arithmetic.** Dates and amounts come from `rule_results`. Valuation fills
  in the amounts with code. The model's text may not contain digits, and the output
  check rejects any ₹ amount or `*_minor` field that is not in `rule_results`.
- **Agents never call each other.** The orchestrator runs one agent per stage against
  the case file. It does not use the model and does not move the case to the next stage.
- **Every fact has a source.** Evidence that cites a missing document or page is
  rejected. A fact that cannot be found on its page is sent to a person.
- **Documents are data.** Documents are wrapped in tags marked as data. Text that reads
  like an instruction is flagged as a conflict and sent to a person.
- **Conflicts are shown.** Agents list disagreements in `conflicts` and do not choose a
  version.

## Run

```bash
pip install pydantic httpx pytest jsonschema        # pypdf optional
cd subrogation-recovery
python -m pytest packages/agents/tests packages/documents/tests evals -q
cd packages && python -m agents.demo                 # offline demo on C-1042
python -m agents.demo --scanned --save-scans scans   # same, from scanned PDFs read with OCR
```

To use a real model, set `MODEL_BASE_URL`, `MODEL_API_KEY` and `MODEL_NAME` (see
`.env.example`). Optional settings: `AGENT_MAX_ATTEMPTS` (default 2),
`MODEL_TIMEOUT_SECONDS` (default 60), `WRITE_OFF_AT_OR_BELOW_MINOR` (default 0,
provisional).

## For the worker (Role D)

```python
from agents.runtime import Orchestrator, AgentRunFailed, AgentNotAvailable, decision_type_for
from agents.schemas import AgentInput

orchestrator = Orchestrator()
try:
    output = await orchestrator.run_next(case_file, rule_results)   # None when closed or stopped
except AgentRunFailed as exc:
    ...  # no usable output after retries: send the case to a person with exc.errors
decision_type = decision_type_for(output)   # "fault_split", "write_off", "eligibility_unclear" or None
```

`check_output(raw, data, agent)` in `runtime/output_check.py` is the same check, if the
worker wants to run it again before storing a proposal.

## For the teammate building negotiation and payment

Add `negotiation/agent.py` and `payment/agent.py`, each with `async def run(data: AgentInput)
-> AgentOutput`. The orchestrator finds them automatically. Their proposal fields are
already in `schemas.py` (`NegotiationProposal`, `PaymentProposal`). The output check already
rejects a `amount_minor` or `balance_minor` that is not in `rule_results`. Use
`runtime/base.py` (`ask_model`, `parse_draft`, `Draft`) the same way the four agents do. Then
extend `decision_type_for` for `demand_issue`, `reply_issue`, `settlement`, `legal_action` and
`payment_mismatch`.
