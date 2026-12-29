# Role A handoff: web app, built early with a mock API

## Done
- Login, case queue, case page (evidence, decision, money, history), letter editor, new claim, document upload, results and four admin pages.
- A mock API that follows contract 1.0. Tests check its replies, and our requests, against `contracts/`.

## How to run
See `apps/web/README.md`.

## Still mocked
- Every API reply, until role B's `apps/api` is ready.
- The admin pages, unless the API has the proposed `GET /admin/overview` (point 31).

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

26. **Confidence and report (B and all, needs the team's yes):** three more proposed endpoints: `GET /cases/{id}/insights`, `GET /insights` (scores for the queue) and `GET /cases/{id}/report` (PDF). The score is not from the AI. Fixed checks give points: sources found on their page 40, no disagreement 30, needed papers 20, more than one document 10. High from 80, medium from 55. These numbers are testing values in `local-api/insights.py`.
27. **Remarks counted as conflicts (C):** the model sometimes writes "No conflicts found" or a harmless remark in `conflicts`. The Check agent then turns "eligible" into "unclear" and the case goes to legal. A clearer `conflicts` text in `ANSWER_FORMAT` gave "eligible" in 7 of 7 answers, and real contradictions were still found in 8 of 8.
28. **Text files with written page numbers (C):** a `.txt` file that says "=== Page 2 of 3 ===" is read as one page. The agents then cite page 2, the output check rejects it, and the case is blocked. PDFs work.
29. **Third-party insurer is always "missing" for new claims (B, C):** the import cannot send it (Q-O1), and the Prove agent does not look for it in the documents.
30. **Special situations (all, needs the team's and legal's yes):** fixed checks in `local-api/cautions.py` warn about six things. They never decide.
    - **Both sides are our customers:** the case waits at Check, and legal decides.
    - **Someone was hurt:** a warning only. The system still handles vehicle damage only. Injury money can be entered, but it stays apart from the claim, the letter and every total (point 35).
    - **A policy was not active on the day of the accident:** a warning for legal. It reads only a period that is written in the policy.
    - **No independent proof, only statements:** a warning, a lower score, and a list of papers to ask for.
    - **Papers do not match the police report** (vehicle number or date): a warning and a lower score.
    - **A paper was used in another case:** a warning and a lower score. It finds only exact copies. It cannot tell if a paper is real; that needs a check with the police, the garage or the hospital.

    With one of these, or when the evidence disagrees, the approver must write a reason. The API refuses a decision without one.
31. **Two more proposed endpoints (B):** `POST /cases/{id}/details` (the other side's name and insurer, whether they are also our customer, whether anyone was hurt) and `GET /admin/overview` (people, approvers, latest activity, rule values, service health; admin and compliance only). They answer points 7, 9 and 29.
32. **Saved cases (B):** `local-api/saving.py` keeps the cases in files on one computer, and they survive a restart. The PostgreSQL database is still needed for more than one user.
33. **Policy cover (C):** the dates are checked now, but not what a policy covers or up to which amount.
34. **Offers and settlements (B, C, D, needs the team's yes):** the workflow has no way to ask for the settlement letter that the Ask agent can already write. For the local run, an offer is stored in `offers` with our own words for the status (`open`, `chosen`, `accepted`, `replaced`). When a person chooses it, the agent gets the task `settlement` and the amount as `settlement_minor`. After the approval, the agreed amount replaces the full one. Needed: an offer signal and this rule in `packages/rules` (D), and offers in the API (B).
    - **Testing values, not decided:** a specialist may approve a settlement up to ₹2,00,000, a manager up to ₹10,00,000.
    - **Open:** what happens if the agreed money never arrives.
35. **Injury money (all, legal):** a specialist enters what we paid, the API shows the other side's share by the fault split, and legal decides: its own case, or leave it out. If this money may be recovered at all is a legal question.
36. **Password sign-in (B):** `GET /login`, `POST /login` and `POST /logout`, off by default. The company sign-in should replace it.
37. **Power BI (B):** `GET /reporting/{table}.csv` gives five tables without personal data. Role B's reporting views should replace it. See `reporting/README.md`.
38. **Role C's newer branch:** `c/phase-3-integrated` merges into this branch without conflicts. In a separate copy, all team tests and all local API tests passed with it.

Points 28 and 29 are solved in `local-api/server.py`, for the local run only.
Points 10, 16, 17, 19, 20, 25 and 27 are fixed for the local run only, in `apps/web/local-api/team_fixes.py`. No teammate's file was changed.

39. **Missed money (C, D):** `GET /finder`, `GET /finder/claims` and `POST /finder/{claim}/open`. Fixed checks read the notes of 500 invented closed claims (`local-api/finder.py`). Real old claims need an import (B).
40. **Accident replay (C):** `GET /cases/{id}/replay` (`local-api/replay.py`). It knows eleven kinds of accident. Any other kind gets no drawing. It is not evidence and does not change the fault share.
41. **Courtroom:** removed. Point 55 replaces it.
42. **Try to cheat it (D):** `GET /cheat` and `POST /cheat/{trick}`. It uses Role C's output check and Role D's approval guard as they are, on a copy. Known limit: a photo that was edited is not recognised.

43. **What if (D):** `GET /cases/{id}/what-if` calls Role D's rules for every fault share, and Role C's limit for the advice.
44. **Sealed history (B):** `GET /history/check` (`local-api/history.py`). Every history record gets a hash of itself and the one before. The real database should do the same, and keep the newest seal in another place too. Without that, a person who can rewrite all the seals is not caught.
45. **My day (B, D):** `GET /my-day` (`local-api/desk.py`). Who may decide comes from Role D's `may_approve`. Time limits, papers and news are shown for the cases a person owns or must decide. An unknown time limit also goes to legal. If managers should see every case, tell Role A.
46. **Papers of a case (C):** `GET /cases/{id}/papers` uses Role C's `build_checklist`, looked at now. Open question: the insurance policy is not on that list, although the Check agent needs it. A file saved under another type name is shown as missing.
47. **Accident replay (C):** there is now no drawing when the papers do not clearly say who caused the accident.
48. **Design check (everyone):** the web app has one new package, `@lucasmarkes/hairline` (MIT, no other packages, no internet calls). Run `npm install` in `apps/web` after you pull; `start-local.cmd` does it for you.
49. **Local AI model (C, D):** on Windows use `http://127.0.0.1:11434/v1`, not `localhost`, in `MODEL_BASE_URL`. With `localhost` every new connection waited 2 seconds here.
50. **Letter check (B, C):** `POST /proposals/{id}/letter-check` (`local-api/letters.py`), fixed rules, no AI. `POST /proposals/{id}/decision` runs the same check and answers 400 `letter_not_ready`, so nobody can skip it. It uses Role C's `negotiation/checks.py` for amounts, percentages and concessions, now also on text a person typed. New checks: empty spaces such as `[Your Company Name]`, our own fact codes, papers or pages that do not exist, spelling of a few words, and sentences that blame our own customer. A small model really wrote "our driver was at fault" in a reply. Role C may want these checks in the agent too.
51. **Try again (D):** `POST /cases/{id}/try-again` wakes a case that waits after a blocked agent or a rejection. The contract has no signal for this. It sends the payment or the reply once more if the case is at that step, otherwise the same signal as a new document. The model is told why its last answer was not used. `how: plain` makes the letter from approved facts without AI; a person still approves it. Please add a real `try_again` signal.
52. **Other-side demo page:** same look as the website, because it uses the website's own `src/styles.css` and fonts. `GET /other-side/inbox` has a new field `cases`: both sides' letters and the payments of each case. `items` did not change.
53. **What happens next (B, D):** `GET /cases/{id}/next` (`local-api/next_step.py`) says in one message what a case waits for and who may act, from Role D's `may_approve`. Open question for Role D: a payment that arrives while a letter waits for approval is only checked after that decision, so a letter that asks for paid money can still be open.
54. **Answers to the other side (B, C2, D):** when a model is connected, the Ask agent answers every real reply with it, also in sample cases. `local-api/letters.py` (`how_to_answer`) adds instructions to C2's prompt; amounts and shares of the other side are hidden from the model. A letter that breaks a C2 rule is written again, at most twice. `GET /cases/{id}/letters` gives both sides' letters; `/other-side/papers/{id}` opens only papers that were sent. Request to C2: move these instructions into the reply prompt.
55. **Before you send (C):** `POST /proposals/{id}/before-send` (`local-api/before_send.py`) shows beside a first letter what the other side may say, our weak point and what would help. Only our people see it, and it never stops a letter. The model only labels sentences and checks each finding again. Code writes the text, and looks up dates and missing papers. The two prompts should move to Role C's folder if the team keeps this.
56. **Notifications (B, D):** `GET /notifications` and `POST /notifications/read` (`local-api/notices.py`). They tell staff about decisions, stuck agents, time limits (90, 30 and 7 days before) and finished cases. Only what a person has read is stored. The file does not depend on the API, so it can become its own service. Email and Teams are not built: they need an account of the company.
57. **Small services in Docker (B, C, D):** `apps/web/docker` runs the demo in 12 containers: the website, the API, Temporal, one container for each of the six agents, and documents, letters and notifications. Your `docker-compose.yml`, agents, worker and connectors are used as they are, nothing in your folders changed. Payments, history and the workflow steps stay in the API until role B's database exists. See `apps/web/docker/README.md`.
58. **What each role sees (all):** the contract only says who approves which decision. We propose the rest: only the specialist adds claims, the search for missed money is for the specialist and the manager, compliance reads everything and changes nothing, and the admin sees no claims. The website shows it (`src/roles.ts`) and the API checks it (`_role_may` in `server.py`, `test_roles.py`). Role B's API needs the same checks. Please agree or change it.
59. **Empty start:** `empty-start.cmd` puts all cases aside and starts without sample cases, `fresh-start.cmd` brings the sample cases back. Nothing is deleted. The guided demo needs the sample cases.
60. **Points and explanations (C, D):** `GET /cases/{id}/insights` now says why each check has its points. "Do the papers agree?" gives 30 points if they agree, 10 if one paper only leaves something out, and 0 for a real contradiction. We chose these points, so please agree or change them. The case page explains the next step (`src/explain.ts`), and the agent boxes show what was found, with paper and page.
61. **Ask RecoverAI (all):** `GET /assistant` and `POST /assistant/ask` (`local-api/assistant.py`). It answers questions from the papers, the records and old cases, and it never changes anything. Each role gets its own questions, and the role is checked before anything is looked up, so the model never gets what the person cannot see. The lookup is a word search, not embeddings. The model may only use the notes it gets, and code drops a sentence with an amount, a name or a source that is not in them. The 33 old cases in `past_cases.py` are invented; real ones need an import (B). The prompt should move to Role C's folder if the team keeps this.
62. **Every file in the Papers section (29 December).** `GET /cases/{id}/papers` (PROPOSED by role A) now also returns `files` and `other_side`: every file of the case with its type, pages, date and who added it, and what is known about the other side and their insurer, with the lines of the papers that name them. The page lists them all and opens each one in a new browser tab (`#/paper/...`).
63. **The other side's policy (29 December).** `POST /cases/{id}/details` (PROPOSED by role A) also takes `third_party_policy_no` and `third_party_contact`. The policy file is saved as type `third_party_policy`. It is not on Role C's checklist, so it does not change the fault share or the score; the team can decide if it should. The contract has no field for the policy number, so B needs one.
64. **A wrong paper (all, 29 December).** `POST /cases/{id}/documents/{id}/edit` changes the type, replaces the file or takes it off the case (`local-api/paper_edits.py`). Only the specialist, only until our letter goes out, and with a reason once an agent has read it. The old file is kept. `POST /cases/{id}/read-again` ends the workflow and starts it again from the first step, also for a case that the wrong paper stopped; decisions are then made again. Role D: a signal for this would be cleaner than ending the workflow. Role B: `documents` needs a state such as `removed`, and `proposals` one such as `replaced`.
65. **Waiver check (C, legal).** `cautions.py` looks in the papers for a waiver, a knock-for-knock agreement, a release or "will not recover from", and shows the line. It is a second look beside the Check agent and it stops nothing. Legal must confirm the wording.
66. **The fault share seems biased (all, 29 December).** The specialist can move the share with the `fault_split` decision, and now also after it: `POST /cases/{id}/fault-share` `{pct, reason}`, until our letter is approved. The amounts are calculated again, the letter that waits is rejected and the Ask agent writes a new one. `GET /cases/{id}/what-if` also says what the AI suggested, who confirmed the share, and how it can change now. Role B: this belongs in the contracts as its own decision. Role D: the Value agent does not run again; the answer says if the case is no longer worth it.
67. **When a reason is needed (all, 29 December).** A plain approval and new words in a letter need none. A reason is needed to reject, to change the fault share, when legal decides if we may recover, when a paper was changed after the agents read it, and at the fault split when a serious warning (same insurer, not covered, waiver) was not settled by legal (`cautions.needs_reason`). Small warnings are still shown.
68. **Backup, limits, tracking number and speed (all, 29 December).** `backup.py`, `guard.py` and `speed_test.py` in `local-api`, with the results in the README. Role B: the real API needs the same `X-Request-ID` header, 429 with `Retry-After`, and a backup of PostgreSQL. Role D: the worker should pass the number on to the agents. All: a pipeline (`.github`) is still missing.
69. **PostgreSQL, migrations and Blob Storage (all, 29 December).** `migrations/` has the 13 tables of the contract (0001), what the app needs on top (0002) and three reporting views without personal data (0003). `local-api/database.py` writes every change to PostgreSQL and `saving.py` also to the file, so the app works without the database. Differences from the contract: extra columns `cases.probability_pct` and `remaining_cost_minor`, `documents.pages`, `proposals.evidence` and `replaced`, `offers.document_id`, and `position` and `more` in each table; and two extra tables, `document_files` and `app_state`. These belong in the contract. Azure Blob Storage is an optional second copy (`blobs.py`). Role B: the real API can use these tables.

Not done: the Power BI report file itself (`.pbix`), which must be made in Power BI Desktop.
