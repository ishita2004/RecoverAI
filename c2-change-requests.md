# RecoverAI: change requests from C2 (negotiation and payment agents)

Against shared prompt version 1.0. Each request lists options, not a decision: the business choices are for the team (and trainer) to make. Once agreed, all four update to the same new prompt version.

Until each request is decided, C2 builds with a mock and marks the point as open in `handoffs/c2-phase-<n>.md`.

---

## CR-1: Remaining balance and `rule_results` keys

- **Owner:** D. **Affects:** C2, B (stores the balance), A (shows it).
- **What:** Section 11 has no rule for the balance after a payment. Section 10 says amounts come from `rule_results`, but no key names are agreed.
- **Why:** The payment agent must not calculate the balance (Section 14). Test 6 expects `2600000` to arrive ready-made in `rule_results`.
- **Open business question:** after a settlement below the recoverable amount, is the balance owed measured against the settled amount or the recoverable amount?
- **Options:**
  - A. New rule `balance(due_minor: int, received_minor: int) -> int`, where "due" is the demand or the agreed settlement.
  - B. Reuse `recoverable(...)` with the updated `recovered_minor`. This works for the sample claim (12600000 - 10000000 = 2600000) but is wrong once a lower settlement is agreed.
- **Also needed:** a fixed list of `rule_results` keys in `contracts/`, for example `recoverable_minor`, `expected_net_minor`, `limitation_date`, `balance_minor`.
- **Meanwhile:** C2 uses fixed rule results with the keys above.

## CR-2: Settlement fields

- **Owners:** B (contracts, proposals.output), D (rule for the value given up). **Affects:** A (settlement screen), connectors (payload hash).
- **What:** The negotiation proposal has `kind, recipient, amount_minor, currency, letter_text, attachment_ids`. There is no place for the alternatives or the value given up, which Section 14 requires for `settlement`.
- **Why:** The value given up is an amount, so a rule must calculate it, not the model. A must be able to show it to the approver.
- **Open question:** is the settlement amount the other side's offer (from `offers`) or our own counter-proposal, and who sets it?
- **Options:**
  - A. Add `value_given_up_minor` (copied from a new rule, such as `value_given_up(recoverable_minor, settlement_minor)`) and `alternatives` (a list of `{amount_minor, note}`, with amounts from rules) to the negotiation proposal, used only when `kind` is `settlement`.
  - B. Keep the proposal unchanged and put the figures in a separate rule result that A shows next to the proposal. This leaves them outside the approved payload and hash.
- **Note:** any field added to `proposal` becomes part of the payload hash.
- **Meanwhile:** C2 builds `demand` first. `settlement` waits for this decision (Phase 5).

## CR-3: Where the reminder text is stored

- **Owners:** B, D. **Affects:** A (letter editor), connectors.
- **What:** Section 11 says a reminder uses the original demand's approval and wording approved with it. The demand proposal has no reminder field.
- **Why:** The hash covers the approved `proposal` exactly as approved. Reminder text stored anywhere else is either unapproved or fails the hash check.
- **Options:**
  - A. Add `reminder_text` to the negotiation proposal when `kind` is `demand`, approved and hashed with the letter. Connectors send it for `send_reminder`.
  - B. A reminder becomes its own proposal with its own approval. This changes Section 11.
- **Also open:** how many reminders, and when (D's reply timer). This is a business rule, so it should stay a setting.
- **Meanwhile:** C2 does not draft reminders.

## CR-4: Shared model call and agent models (RESOLVED: C1's `agents.llm` `complete_json` and `agents.schemas`)

- **Owner:** C1. **Affects:** C2.
- **What:** C2 needs the exact shared function to call the model, plus the shared `AgentInput` / `AgentOutput` models and the output checker in `packages/agents/runtime`.
- **Why:** So that there is one model client, `versions.prompt` and `versions.model` are filled the same way, and document and reply text is always passed as data (Rule 6).
- **Needed from C1:**
  - the function signature, for example `async def call_model(prompt_id: str, system: str, untrusted_text: str, output_schema) -> dict`
  - a mock model client for tests
  - the prompt version naming, for example `negotiation-demand-1`
  - how untrusted text is wrapped and labelled
- **Meanwhile:** C2 uses a small local mock that follows the same shape. It will be deleted when the runtime is ready.

## CR-5 (new): How an agent knows the fault split is confirmed

- **Owners:** B (case file contents), D (worker builds `AgentInput`). **Affects:** C2, C1.
- **What:** The negotiation agent must return `blocked` if the fault split is not confirmed. The shared formats do not say how "confirmed" appears in the case file.
- **Why:** Without a clear signal, the agent would have to guess from the data, which the prompt forbids.
- **Options:**
  - A. Confirmed means that the `fault_split` proposal has status `approved` or `changed`, and the value used is the approved version (the changed output if changed).
  - B. Confirmed means that `cases.third_party_fault_pct` is set, which the api writes only after approval.
- **Meanwhile:** C2 uses option A in its sample records.

## CR-6 (new): Inputs for payment matching

- **Owners:** B (payments webhook, case file), D (worker). **Affects:** C2, A.
- **What:** The payment agent must not guess when a receipt could match more than one case. With only the current case file, it cannot see other cases.
- **Why:** Without candidate matches, "matches more than one case" can't be detected, so the risk of a wrong match is hidden.
- **Options:**
  - A. The worker or api finds the candidate demands for a receipt (by reference and amount) and passes them in `AgentInput`. More than one candidate gives `unmatched` and `needs_review`.
  - B. The api links each payment to exactly one case before the agent runs, and flags ambiguous ones for finance.
- **Also needed:** the receipt fields the agent can rely on (`bank_reference`, `amount_minor`, `currency`, payer reference, received date).
- **Meanwhile:** C2 uses fixed receipt records for tests 5 to 7.

## CR-7 (new): What the agent is asked to work on, and why it is blocked

- **Owners:** D (worker builds `AgentInput`), C1 (`AgentOutput`). **Affects:** C2, A (shows blocked reasons), B.
- **What:**
  - `AgentInput` has no field saying which reply document (from the `reply_received` signal) or which payment (from `payment_received`) the agent should handle.
  - `AgentOutput` has no field for why an agent is `blocked`.
- **Why:** Without the first, the agent would have to guess which reply or payment is new. Without the second, a person sees `blocked` with no explanation.
- **Options:**
  - A. Add `reply_document_id` and `incoming_payment_id` to the case file the worker passes, and add a `blocked_reason` field to `AgentOutput`.
  - B. Keep the shapes as they are: the case file carries the ids, and the reasons go in `conflicts` with a `blocked:` prefix.
- **Meanwhile:** C2 uses option B, which needs no format change.
