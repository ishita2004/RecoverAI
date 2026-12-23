# D handoff: workflow, rules, connectors and local setup, built early with mocks

Role D (workflow and integration). Shared prompt v1.0. Written 2026-12-23.
This covers everything D can do without input from other roles. Phase 0 (B's `contracts/`) is not done yet.

## Update 2026-12-23: integrated with C's agents

- The worker calls C's real agents through C1's `Orchestrator` for every agent listed in `REAL_AGENTS` (the module is now `worker/agent_calls.py`). This answers C1's change request 6. Stubs remain for any agent not listed.
- A workflow test runs the sample claim from start to `closed` with all six real agents and a scripted model.
- `rule_results` now also has `limitation_passed` (new rule `packages.rules.limitation_passed`), `probability_pct`, `remaining_cost_minor` and `currency`, from C1's change request 1.
- The mock case store loads C1's shared fixture for C-1042, with page text. When a person approves a proposal, its cited evidence becomes facts.
- The worker image installs Tesseract and the document reader's libraries, and puts `packages/` on `PYTHONPATH`. `.env.example` has C1's optional settings and `REAL_AGENTS`. These cover C1's change requests 4 and 5.
- Import convention: with `packages/` on the path, the agents import as `agents` and `documents`; the rules stay `packages.rules`.

## Done

| Item | Where | Tests |
|---|---|---|
| Repository structure from Section 4, with owner table | `README.md`, empty folders with `.gitkeep` | – |
| Fixed rules: `limitation_date`, `recoverable`, `expected_net`, `may_approve` (integer paise, round half up) | `packages/rules/` | 34, including the sample claim and a check that rules never import agents |
| Connectors `POST /actions`: approval guard, send once, mock inbox, claim system and ledger | `apps/connectors/` | 16 |
| Worker: case stages, agent output checks, rule results, stub agents, Temporal `RecoveryCaseWorkflow` with the three signals, reply timer and reminders | `apps/worker/` | 39 unit tests, plus 2 workflow tests on Temporal's test server |
| Docker Compose: postgres (pgvector), temporal, minio, connectors, worker, OpenTelemetry collector, Prometheus, Grafana | `docker-compose.yml`, `.env.example`, Dockerfiles | `docker compose config` passes |
| Monitoring: Prometheus scrape config, Grafana data source and "RecoverAI operations" dashboard | `infra/monitoring/` | – |
| Final-check plan | `tests/test_final_checks.py` | skipped until integration |

The workflow test runs the sample claim from start to close through real Temporal with stub agents and the real connectors app. The specialist confirms the 70% fault split and approves the demand. The letter for ₹1,26,000 reaches the mock inbox. With no reply in 14 days, one reminder goes out. A full payment then closes the case with recoverable 12600000 and expected net 6760000. A second test shows a demand approved by someone without authority: it is refused, nothing is sent and the case stays at `demand`.

The worker can already call C2's real agents (`REAL_AGENTS=negotiation,payment`), and their output passes the worker's checks.

## How to run

```
pip install -r apps/worker/requirements.txt -r apps/connectors/requirements.txt pytest
python -m pytest
docker compose up --build        # not yet tried: Docker was not running on the build machine
```

## Still mocked (replace at integration)

| Mock | Replace with | Owner |
|---|---|---|
| `apps/worker/worker/case_store.py` (in-memory case file, seeded with C-1042) | `packages/case_model` functions | B |
| `apps/connectors/connectors/records.py` (approvals, proposals, users, actions) | `packages/case_model` functions | B |
| `apps/connectors/connectors/payload_hash.py` | `packages/case_model/payload_hash.py` | B |
| api, web, Elasticsearch and Kibana in compose | their services (placeholders are commented in) | B, A |

## Open questions (D change requests, for the team)

1. **Balance rule (same as C2's CR-1).** The worker computes `balance_minor` provisionally as `recoverable` with the payment counted as recovered. The team still needs to agree the rule.
2. **Recovered more than owed.** `recoverable` can return a negative number. Should it stop at 0?
3. **Valuation inputs.** `probability_pct` and `remaining_cost_minor` are not in any Section 8 table. The mock keeps them on the case.
4. **Approvals for `post_payment` and `update_claim`.** For a clear full match, nobody approves `post_payment`, and no decision is linked to `update_claim`. Connectors refuse `update_claim` for now. A full match closes the case without posting anything.
5. **Stopping when not eligible.** Should a person confirm a stop at `check` when the result is `not_eligible`? Section 7 names no approver for this.
6. **After a rejection.** What happens after a rejected fault split, demand or reply? For now the case waits for new input, then runs the agent again.
7. **Disputed demand returns to `prove`.** How does the workflow know a reply disputes the demand? It needs a signal or field to detect this.
8. **Settlement and legal action.** What starts a `settlement` task or a `legal_action` decision? Also, no action type sends legal action.
9. **Reminders.** How long to wait for a reply (`REPLY_WAIT_DAYS`, 14 for testing), how many reminders (`MAX_REMINDERS`, 2 for testing), and what happens after the last one.
10. **Webhook bodies.** The bodies of `/webhooks/replies` and `/webhooks/payments` (B) are not defined, so no mock "other side" sender exists yet.
11. **Worker metrics port.** 9464 is not in the Section 12 port list.
12. **Shared files at the repository root.** `README.md`, `pytest.ini` and `.env.example` aren't owned by anyone in Section 4. D created them while setting up the repository.

## Notes

- Refused or failed attempts can be retried with the same `unique_key`. Once a key has been sent, it is never sent again: a repeat returns `{"status": "sent", "reason": "already_sent"}`, which makes Temporal retries safe.
- Connectors reply with HTTP 200 when sent, 403 when refused and 502 when failed, always with the Section 11 body.
- Not done: OpenTelemetry tracing inside the services. The collector is ready on port 4317.
