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
  rejected. A fact must be an exact quote from its page (case, punctuation and line
  breaks are ignored). If it is not, or the page was read by OCR with low confidence,
  the output goes to a person.
- **Missed cases.** If detection finds no recovery chance but a page uses words like
  "hit by" or "failed to give way", the output goes to a person with those pages listed.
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

## Model connection

Any provider with an OpenAI-compatible `/chat/completions` endpoint works.

| Variable | Default | Meaning |
|---|---|---|
| `MODEL_BASE_URL` | none | e.g. `https://<provider>/v1`, or Azure `https://<resource>.openai.azure.com/openai/v1` |
| `MODEL_API_KEY` | none | the key (not needed with `MODEL_AUTH=entra`) |
| `MODEL_NAME` | `configured-model` | model name; on Azure, the deployment name |
| `MODEL_AUTH` | `bearer` | `bearer`, `api-key` (Azure keys) or `entra` (Microsoft Entra ID, needs `azure-identity`) |
| `MODEL_API_VERSION` | none | adds `?api-version=` for older Azure deployment URLs |
| `MODEL_RESPONSE_FORMAT` | `json_schema` | strict answer format; use `json_object` if the provider has no schema support |
| `MODEL_HTTP_RETRIES` | 3 | extra tries when the provider is busy (429) or down (5xx), honouring `Retry-After` |
| `MODEL_TIMEOUT_SECONDS` | 60 | per request |
| `AGENT_MAX_ATTEMPTS` | 2 | tries per agent run; each retry tells the model why its answer was refused |
| `WRITE_OFF_AT_OR_BELOW_MINOR` | 0 | provisional write-off threshold (open question) |
| `OCR_MIN_CONFIDENCE_PCT` | 60 | facts from OCR pages below this go to a person |

Azure OpenAI examples:

```bash
# newer v1 endpoint, API key
MODEL_BASE_URL=https://<resource>.openai.azure.com/openai/v1
MODEL_AUTH=api-key
MODEL_NAME=<deployment>

# older deployment URL
MODEL_BASE_URL=https://<resource>.openai.azure.com/openai/deployments/<deployment>
MODEL_API_VERSION=<api version>
MODEL_AUTH=api-key

# no key at all: managed identity in Azure, or `az login` locally
MODEL_AUTH=entra
```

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
