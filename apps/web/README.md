# RecoverAI web (Role A)

React and TypeScript. It shows what the API returns: it never calculates amounts or dates, and never decides who may approve.

```
npm install
npm run dev        # http://localhost:5173
npm test           # screen tests and contract tests
npm run build
```

**Mock or real API:** with `VITE_API_URL` empty, the app uses the built-in mock (`src/api/mock.ts`). To use the real API, copy `.env.example` to `.env` and set `VITE_API_URL=http://localhost:8000`.

## Run the whole project on one computer

Double-click `start-local.cmd` (needs Python and Node, not Docker). It starts:

- the web app: http://localhost:5173
- a **temporary** API in `local-api/`, which runs the team's real workflow, rules, agents and connectors: http://localhost:8000
- a demo page where you play the other side (read the letter, reply, pay): http://localhost:8000/other-side

Close the two windows to stop. The cases are saved in `local-api/data` after every step, so the next start continues where you stopped. For fresh sample cases, for example before a demo, close both windows and double-click `fresh-start.cmd`. It only puts the old cases aside.

**Sample cases:** there are fifteen. Fourteen are set up at different steps, always use prepared answers and never call the AI model. Only C-1042 and new claims use the connected model. Four of them show special situations: C-1061 (both sides are our customers), C-1062 (someone was hurt), C-1063 (only two statements) and C-1064 (papers that do not match, and a photo used before). C-1031 has an open offer: take it, or keep asking.

**AI model:** without one, or when it does not answer, C-1042 uses role C's prepared answers, and new claims stop with "No AI model is connected". To use a real model, put `MODEL_BASE_URL`, `MODEL_NAME` and `MODEL_API_KEY` in the `.env` file at the top of the repo, double-click `check-ai-model.cmd` to test them, then restart. Never commit that file.

After a new claim's last document is added, the agents wait 20 seconds before they start, so they see every document. `team_fixes.py` holds small fixes to teammates' code, for the local run only.

**Ask RecoverAI:** the button "Ask Rover" on every page after signing in. Each role gets its own questions and answers, and every answer shows its sources. The questions on the buttons are answered by code, without AI. A typed question is answered by the connected model from what this person may see, and code checks each sentence before it is shown. The old cases it compares with (`local-api/past_cases.py`) are invented.

**How the assistant works:** it is a LangGraph graph (`local-api/chat_graph.py`, drawing in `docs/chatbot.md`). It also reads seven company guides (`local-api/guides`), each only for certain roles. The page **Guides** shows the ones of your role. To change a guide, edit its file and start the website again; the copy in Blob Storage (`company-guides/`) follows by itself.

**Home page:** `#/home` opens before the sign-in, and from the Home button. Scrolling drives our customer's car through the night in 3D, past the six agents and into the morning, and the text beside the road explains each step. In a talk, the left and right arrow keys or a clicker go from part to part. It explains the agents and shows no example claim. Two more pages tell the same story: `#/home-2` in a bright valley, and `#/home-3` as a street seen from above. They also have a part about old claims. If an agent changes, change its text in `src/story.ts`, and all three pages show it.

**Moving between pages** (`src/move.ts`): use `go()` from `src/hooks.ts` to open a page, and the change is animated. With animations turned off in Windows, or over Remote Desktop, everything stands still. **Turn movement on** at the bottom of the page changes that for this browser.

**To show in a demo:** press **Guided demo** at the top. It opens the best parts one after the other and says what to tell the audience.


- **Missed money:** reads 500 invented closed claims and finds the ones where nobody asked the other side to pay. "Open a case" sends one through all the agents.
- **Accident** (a tab on each case): a moving drawing made from the words in the papers. If two papers do not agree, both versions are there.
- **Courtroom** (a tab on each case): a lawyer for us, a lawyer for the other side and a judge. An argument without a real quote is struck out.
- **What if** (on the Money tab): move the fault share or the chance, and see the money and the advice change.
- **Sealed history** (on the History tab and the admin's Activity log): every record has a seal, so a changed one is found.
- **Try to cheat it:** six tricks against the real guards, on a copy of a case.

Only the courtroom can use the AI, everything else here is fixed checks. The courtroom uses prepared texts for the sample cases, and the AI model for new claims.

**Sign-in with a code by Gmail:** fill `GMAIL_ADDRESS` and `GMAIL_APP_PASSWORD` in the `.env` file ([app password](https://myaccount.google.com/apppasswords)) and start again. You choose a person, a 6-digit code goes to that one address, and only the code lets you in. It works once, for five minutes, and a sign-in lasts eight hours or until the API starts again. This is authentication (who are you?). The roles are the authorization (what may you do?). Is there no internet? `LOGIN_MODE=choose` turns the code off. The page of the other side stays open without sign-in, because it plays another company in the demo.

**Sign in with Microsoft (Entra ID):** fill `ENTRA_TENANT_ID` and `ENTRA_CLIENT_ID` in the `.env` file and start again. The app registration in Entra ID is for a single tenant, with the platform "single-page application" and the redirect URI `http://localhost:8080`, so open the website at exactly this address. There is no client secret. The person signs in on Microsoft's page, and our API checks the signed token (`local-api/entra.py`: signature, directory, app, time and a word that is used once). Then the person chooses who they are, because the people here are invented. If the app in Entra ID has app roles with our role names and gives them to accounts, only these people can be chosen. `ENTRA_ALLOWED_ACCOUNTS` lets in only some emails; without it every account of the directory can sign in. The code by Gmail stays as a second way.

**Sign-in without these lines:** you choose an invented person, with no password. To use passwords, double-click `set-password.cmd` for each person, add `LOGIN_MODE=password` to the `.env` file, and start again. This is only for local use, until the company sign-in exists.

Test it with `local-api\.venv\Scripts\python -m pytest local-api`. Delete `local-api/` when role B's `apps/api` is ready.

| Folder | What is in it |
|---|---|
| `src/api` | Types from `contracts/`, the API client, the mock API and its invented data |
| `src/pages` | Login, queue, case, new claim, results, admin |
| `src/components` | Live agent view, special situations, case story, money picture, charts, suggestion card with decision, document viewer, upload |
| `tests` | `contract.test.ts` checks the mock against `contracts/`; the others click through the screens |

**Proposed endpoints:** `/cases/{id}/valuation`, `/cases/{id}/activity`, `/cases/{id}/insights`, `/insights`, `/cases/{id}/report`, `/cases/{id}/details`, `/cases/{id}/extras` with offers and injury money, `/login`, `/logout`, `/reporting/{table}.csv`, `/finder`, `/cases/{id}/replay`, `/cases/{id}/court`, `/proposals/{id}/sign`, `/cases/{id}/agreement` with its decision and PDF, `/cases/{id}/what-if`, `/history/check`, `/cheat`, `/admin/overview` and the fields of `/metrics/portfolio` are not in contract 1.0 yet. They are typed at the bottom of `src/api/types.ts`. The app hides those parts when an API does not have them.

## Ready for real use: what is there and what is not

- **Backup:** `start-docker.cmd` makes one before every update, and `backup-docker.cmd` makes one at any time, while the website keeps running. Every backup is checked. `restore-docker.cmd NAME` brings one back and puts the present cases aside. The files are in `backups` (not in Git) and are **not encrypted**. They are on the same computer, so copy them somewhere else too.
- **Database:** in Docker the cases are in PostgreSQL, in the tables of `contracts/database.md`, made by the numbered files in `migrations`. The history can only grow: PostgreSQL refuses to change or delete it. Every change is also written to the file `cases.db`. If PostgreSQL stops, the website goes on with the file; if the file is lost, everything comes back from PostgreSQL. `test_database.py` tests both. `start-local.cmd` uses only the file.
- **Online copy of the papers (optional):** put `AZURE_STORAGE_CONNECTION_STRING=...` in `.env`, run `check-blob-storage.cmd`, then `start-docker.cmd`. Papers are copied, in one folder for each claim number, to a private container in the background. The website never waits for Azure and never needs it to open a paper. The key is never in Git, in a log or on a page.
- **Reading scans (optional):** with `AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT` and `AZURE_DOCUMENT_INTELLIGENCE_KEY` in `.env`, Azure AI Document Intelligence reads scans and photos, and handwriting too (`packages/documents/azure_reader.py`). If it does not answer, Tesseract reads them in our own container. Only pictures of pages are sent, never a PDF that already has text. The page System health says which one reads.
- **Remove a person:** the admin does this on the page People and access, with the key `REMOVE_PERSON_KEY` from `.env`. The person loses access at once, the history keeps the name, and the same key brings the person back.
- **Fault and confidence:** weak papers cannot carry a big share of the fault. The AI may suggest up to 100% at a high confidence (80 or more), 80% at medium and 50% at low (below 55). A person can choose more, with a reason. These limits are test values.
- **Settlement:** compliance settles and a manager must agree. When the other side makes an offer, compliance takes it or keeps asking for all of it, and our usual answer waits until then. If compliance takes it, it signs a fixed agreement (typed name, and a drawn signature if they like). Then a manager approves or rejects it. Only after that the letter and the agreement go to the other side, who signs it on the demo page and then pays. Both signatures, the times and a code of the exact text are on the case page and in a PDF. With a key for Azure, our letter and the agreement are also saved in the folder of the claim in Blob Storage, and the agreement once more after the other side has signed. The text is an example that a lawyer must check, and it is a simple electronic signature, not a certified one.
- **Escalate to court:** a button on the case page, for the specialist and the manager. A manager and legal must both approve. Then a fixed letter goes to the other side by itself, and the agents write no more letters on that case.
- **Limits:** 12 AI requests, 60 papers and 20 reports a minute for one person, and more in `local-api/guard.py`. Above that the API answers 429 and says how long to wait.
- **Monitoring:** Prometheus and Grafana run with the app in Docker (http://localhost:3002). See `docker/README.md`.
- **API page:** Swagger is at http://localhost:8080/api/docs, with a chapter for each kind of work and a button for the token.
- **CI/CD:** `.github/workflows/ci.yml` in the main folder. After every push GitHub runs all tests on Linux, builds the images, starts the whole app and checks that every part answers. It needs no keys. A person can also save the images in GitHub's registry: Actions, CI/CD, Run workflow, tick "publish". Nothing is installed on a server by itself.
- **Tracking number:** every answer has `X-Request-ID`. An unexpected error shows the number to the person, and `docker logs recoverai-demo-case-api-1` and the agent containers have the same one. The log has no names, questions or paper texts.
- **Speed:** `local-api/speed_test.py`, on a copy with the 16 sample cases, one computer, 29 December 2026. It only reads pages and does not ask the AI.

| People | Requests a second | Half within | 95 of 100 within | Slowest | Failed |
|---|---|---|---|---|---|
| 1 | 7 | 43 ms | 69 ms | 72 ms | 0 |
| 10 | 72 | 49 ms | 88 ms | 118 ms | 0 |
| 25 | 181 | 54 ms | 114 ms | 190 ms | 0 |
| 50 | 288 | 115 ms | 496 ms | 1136 ms | 0 |

Still missing: automatic installing on a server, messages to a person when an alert starts, a rollback plan and a full security test.
