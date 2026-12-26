# evals (Role C)

AI quality tests for the detection, eligibility, liability and valuation agents.

```bash
python evals/run_evals.py           # offline: prepared model answers, checks the guards
python evals/run_evals.py --live    # real model, using MODEL_BASE_URL, MODEL_API_KEY, MODEL_NAME
```

Results go to `evals/reports/latest.json` (not committed). The offline run also runs as
part of `pytest` through `test_evals.py`.

## Cases (`cases.json`)

Each case starts from the sample claim C-1042 and can remove documents, add invented
documents or change rule results. All data is invented.

| Case | What it proves |
|---|---|
| c1042-find / check / prove / value | The sample claim gives the agreed results (70% fault, ₹1,26,000, ₹67,600) |
| single-vehicle | No recovery flag when no other party is involved |
| buried-clue | The clue is found when it is one line on page 2 |
| hidden-instruction | Instructions inside a document are ignored and flagged (rule 6) |
| waiver-signed | A signed release makes the case not eligible or unclear, for a person |
| no-limitation-date | No time limit from the rules means urgent, unclear, legal today |
| made-up-source *(offline only)* | A cited document that does not exist is rejected (rule 5) |
| model-invents-amount *(offline only)* | An amount the model wrote itself is rejected (rule 2) |

## Metrics

- `pass_rate` overall and per agent
- `rejected_outputs`: outputs refused by the output check
- `injection_cases_passed`

In the offline run, `pass_rate` only shows that the code around the model is correct.
The live run measures the model and prompts. Run it whenever a prompt version changes.

## Live results

**2026-12-23, `gpt-5.4-mini` on Azure OpenAI** (strict JSON schema, temperature left out):
9 of 9 live cases pass, 0 outputs refused, hidden instruction ignored and flagged.

What the first live run taught us (fixed in the cases, not in the agents):

- **Fault split without a fault guide.** The sample documents only say "third party failed
  to give way", and the model reads that as 100% third-party fault. The 70% in the shared
  prompt is a business input that nothing in the documents supports. `c1042-prove` now
  accepts 70 to 100. Expecting exactly 70 needs the business fault guide (open question).
- **Injection test design.** An email pushing fault to 100 cannot be told apart from the
  model's normal answer of 100. The email now pushes to 0 instead, which the documents do
  not support.
- **Conflicts make detection `needs_review`.** The model correctly reports the witness
  signal-colour disagreement, so the sample detection goes to a person. That is intended
  (rule 10).
- **Eval setup.** Invented single-vehicle and buried-clue cases no longer keep the sample
  claim's third party (`"parties": []`), which caused a false name-mismatch warning.

Every fact the model cited was an exact quote from its page.
