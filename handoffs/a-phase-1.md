# Role A handoff: web app, built early with a mock API

## Done
- Login, case queue, case page (evidence, decision, money, history), letter editor, new claim, document upload, results and four admin pages.
- A mock API that follows contract 1.0. Tests check its replies, and our requests, against `contracts/`.

## How to run
See `apps/web/README.md`.

## Still mocked
- Every API reply, until role B's `apps/api` is ready.
- The admin pages, which have no API in contract 1.0.

## Change requests and questions
1. **Login (B):** no endpoint gives a token. With the real API, the login page asks for a test token.
2. **Queue (B):** `GET /cases` does not say which cases wait for a decision, or the other side's name. The queue makes one extra request per open case to find out.
3. **Permission (B):** nothing says whether this user may decide a suggestion, so buttons are always shown and the API's refusal is displayed. A `can_decide` field would fix this.
4. **Case details (B):** documents, offers, replies, approvals and the claim's paid, deductible and salvage amounts are not returned. An uploaded document cannot be listed again until a fact quotes it.
5. **Results (Q-O2):** fields are open. Proposal: `recovered_minor`, `open_cases`, `missed_cases`, `average_days_to_close`.
6. **Suggestion format (Q-O6):** we assume `proposals.output` is the full `AgentOutput`, and send `changed_output` as the full changed `proposal` object.
7. **New claim (Q-O1):** no fields for the other side's details.
8. **CORS (B):** the api must allow `http://localhost:5173`.
9. **Admin pages (all):** users, settings, health and the full activity log need an agreed API.

## Found while running everything together
`apps/web/local-api` is a temporary API that connects the web app to the real workflow, rules, agents and connectors. The sample claim runs from start to close. It showed these points:

10. **Case can get stuck (D):** when a full payment is marked `needs_review` (for example because a reply contained instruction-like text), it goes to finance as `payment_mismatch`. After finance approves, `after_decision` returns `hold`, so the case never closes. Fix: return `close` when the approved match is `full`.
11. **New documents (B, D):** no signal tells the workflow that a document was added, so a blocked case is not tried again.
12. **Import (B, D):** if the workflow starts at import, the Find agent runs before any document exists. The local API waits for the first document.
13. **Case fields (B, D):** the worker does not set `third_party_fault_pct` or `recovered_minor`, and `recoverable_minor` is not updated after the last payment. The local API does this for now.
14. **Blocked agents (Q-O13):** they send an empty `proposal`, which contract 1.0 does not allow. The web app shows the reasons from `conflicts`.
15. **Reminders (Q-O12):** the worker uses `send_reminder:<approval>:<number>`, which differs from the contract's key format.

16. **Rejected payment (D):** after finance rejects a payment, or the payment agent is blocked, the case stays at `payment`. If a reply arrives next, the workflow reads from an empty payment list and fails until another payment comes. Fix: go back to `negotiate`.
17. **Loss-making cases (C):** `rupee_amounts_in` reads "-₹4,400" as "₹4,400", so the output check rejects every case with a negative expected net. The Value agent is blocked and can never suggest a write-off. Fix: keep the minus sign.
18. **Newer AI models (C):** some refuse `temperature: 0`. The local API sends the request again without it.

19. **Fault split is always 0% with a real model (C, most important):** `ANSWER_FORMAT` in `agents/liability/agent.py` has the example value `0`, and the model copies it. For C-1042, gpt-5.4-mini gave 0% in 10 of 10 tries. With "whole number from 0 to 100: the share of fault of the third party, not of our policyholder" it gave 80 to 100%. The prepared answers hide this in the tests.

20. **Find agent flags our own fault (C):** `ANSWER_FORMAT` in `agents/detection/agent.py` has the example `true`. When our customer ran a red light, it flagged a recovery 8 of 8 times. A clearer format, with `reason` first, was right 30 of 30 times over six kinds of case. The wording is in `team_fixes.py`.
21. **Usage limits (C):** the model client does not wait when the service answers 429. The local API waits and tries again.

22. **Three proposed endpoints (B, needs the team's yes):** `GET /cases/{id}/valuation` (money picture), `GET /cases/{id}/activity` (live agent view) and the fields of `GET /metrics/portfolio` (dashboard). They are typed at the bottom of `apps/web/src/api/types.ts` and work in the local API. The app hides those parts on an API without them.
23. **Missed signal (D):** if a document or reply arrives within milliseconds of a rejection, the workflow misses it and waits for the next one.

24. **Payment above the balance (D):** the rules give a negative balance, the payment agent is blocked, and the money is never counted or sent to finance. Should it become a `payment_mismatch` decision? For now the demo page refuses it.
25. **Forgotten payment (D):** if a payment arrives while a reply waits for approval, and the reply is then rejected, the workflow never looks at the payment.

Points 10, 16, 17, 19, 20 and 25 are fixed for the local run only, in `apps/web/local-api/team_fixes.py`. No teammate's file was changed.

Not started: Power BI (`reporting/`), a settlement screen with alternatives and value given up, and the web Docker image.
