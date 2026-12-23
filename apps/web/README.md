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

Close the two windows to stop. Data is kept in memory, so a restart gives fresh sample cases.

**Sample cases:** there are eleven. Ten are set up at different steps, always use prepared answers and never call the AI model. Only C-1042 and new claims use the connected model.

**AI model:** without one, C-1042 uses role C's prepared answers, and new claims stop with "No AI model is connected". To use a real model, put `MODEL_BASE_URL`, `MODEL_NAME` and `MODEL_API_KEY` in the `.env` file at the top of the repo, double-click `check-ai-model.cmd` to test them, then restart. Never commit that file.

After a new claim's last document is added, the agents wait 20 seconds before they start, so they see every document. `team_fixes.py` holds small fixes to teammates' code, for the local run only.

Test it with `local-api\.venv\Scripts\python -m pytest local-api`. Delete `local-api/` when role B's `apps/api` is ready.

| Folder | What is in it |
|---|---|
| `src/api` | Types from `contracts/`, the API client, the mock API and its invented data |
| `src/pages` | Login, queue, case, new claim, results, admin |
| `src/components` | Live agent view, case story, money picture, charts, suggestion card with decision, document viewer, upload |
| `tests` | `contract.test.ts` checks the mock against `contracts/`; the others click through the screens |

**Proposed endpoints:** `/cases/{id}/valuation`, `/cases/{id}/activity` and the fields of `/metrics/portfolio` are not in contract 1.0 yet. They are typed at the bottom of `src/api/types.ts`. The app hides those parts when an API does not have them.
