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

Not started: Power BI (`reporting/`), a settlement screen with alternatives and value given up, and the web Docker image.
