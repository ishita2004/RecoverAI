# Open questions for contract 1.0 (change request from role B)

Prompt 1.0 leaves the items below undefined. None of them has been guessed silently.
- **OPEN**: no value in the prompt. The schema accepts anything of the right basic type until all four roles agree.
- **ASSUMED**: role B filled in a small detail so the schema could be written. Please confirm or correct it.

When an item is settled, role B updates the schema, removes the item here and raises the contract version.

## OPEN

| ID | What is missing | Why it matters | Affects |
|---|---|---|---|
| Q-O1 | Request bodies for `POST /claims/import` (parties, documents, claim notes?), `POST /webhooks/replies` and `POST /webhooks/payments` | api cannot validate input; D's mock systems cannot call the webhooks | B, D |
| Q-O2 | Fields of `GET /metrics/portfolio` (recovery, cycle time, missed cases: names and units) | dashboard and Power BI | A, B |
| Q-O3 | Input of `RecoveryCaseWorkflow` when the api starts it. Proposal: `{"case_id": "C-1042"}` | api and worker must match | B, D |
| Q-O4 | Contents of `AgentInput.case_file` and the keys of `rule_results` | agents read them; the worker checks that amounts are copied from `rule_results` | C, D, B |
| Q-O5 | Value lists for `claims.loss_type`, `parties.role`, `documents.type`, `demands.status`, `offers.status`, `payments.match_status` | database checks, screens, agent logic | all |
| Q-O6 | Is `proposals.output` the full `AgentOutput` or only its `proposal` object? | web shows evidence and conflicts; the payload hash uses the `proposal` object | A, B, C, D |
| Q-O7 | Format of `events.actor` (user ID, agent name, `system`?) and the list of `events.action` values | case history screen, audit | all |
| Q-O8 | What `negotiation.proposal.recipient` holds: a party ID (`PT-`), a name or an address | connectors must know where to send | C, D |
| Q-O9 | Error codes other than `not_allowed`, with their HTTP statuses. Proposal: `invalid_request` 400, `not_signed_in` 401, `not_allowed` 403, `not_found` 404, `conflict` 409 | web error handling | A, B |
| Q-O10 | Queue order for `GET /cases`: "by expected net recovery and deadline". Which comes first? How do urgent cases (`limitation_date` null) rank? Any filters? | work queue | A, B |
| Q-O11 | **Possible conflict.** Section 9: after `change`, the approval covers the changed version. Section 11: the hash payload is the approved `proposal` object "without changes". Proposal: the hash covers `changed_output` when the decision is `change`, and the connectors payload is that changed object | connectors would refuse every changed letter | B, C, D |
| Q-O12 | **Possible conflict.** A reminder uses the original demand's approval, so a second reminder would get the same `unique_key` (`send_reminder:A-1`) and be refused. Should the key include a reminder number? | second reminder cannot be sent | B, D |
| Q-O13 | What `proposal` holds when an agent's `status` is `blocked`: the full shape, or may it be empty? The schema currently requires the full shape | agents that cannot finish | C, D |
| Q-O14 | The Section 10 example `proposal` for liability has no `checklist`, but the field table lists one. The schema requires `checklist` | C's output would fail the worker check | C, D |

## ASSUMED

| ID | Assumption | Where |
|---|---|---|
| Q-A1 | Money fields are never negative (`minimum: 0`). Exception: `cases.expected_net_minor` may be negative | common.schema.json |
| Q-A2 | Hashes and checksums are lowercase hex SHA-256. `documents.checksum` is SHA-256 of the file bytes. Payload hash JSON keeps non-ASCII characters as UTF-8 (`ensure_ascii=False`) | common.schema.json, connectors.md |
| Q-A3 | These are `null` until known: `cases.owner_id`, `third_party_fault_pct`, `recoverable_minor`, `expected_net_minor`; `parties.insurer`, `parties.contact`; `offers.terms` | common.schema.json |
| Q-A4 | Page numbers start at 1 | common.schema.json, agent_output.schema.json |
| Q-A5 | `proposals.decision_type` is `null` when no human decision is needed (status `not_required`) | common.schema.json |
| Q-A6 | UTC timestamps are written with a `Z` suffix, e.g. `2026-12-23T10:15:00Z` | common.schema.json |
| Q-A7 | `null` allowed for detection `third_party_name` (none found), eligibility `clause` (none applies), payment `demand_id` (unmatched) | agent_output.schema.json |
| Q-A8 | The case file field in `AgentInput` is named `case_file` | agent_input.schema.json |
| Q-A9 | The api stores the record before sending a signal | workflow.md |
| Q-A10 | API details: `GET /me` returns the user row; `GET /cases/{id}` returns case fields plus `parties`, `facts`, `demands`, `payments` lists; import returns the case (201); decision returns the approval (201); webhooks return 202; list endpoints take `cursor` and `limit` (default 50, max 100); documents are uploaded as multipart with `file` and `type` | openapi.yaml, api/schemas.json |
| Q-A11 | Sample claim: `loss_date` 2026-03-14 (so the `DEMO` limit is 2029-03-13), `loss_type` `motor_damage`, document types `claim_notes` and `police_report` | examples/sample_claim.json |
