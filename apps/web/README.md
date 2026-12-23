# RecoverAI web (Role A)

React and TypeScript. It shows what the API returns: it never calculates amounts or dates, and never decides who may approve.

```
npm install
npm run dev        # http://localhost:5173
npm test           # screen tests and contract tests
npm run build
```

**Mock or real API:** with `VITE_API_URL` empty, the app uses the built-in mock (`src/api/mock.ts`). To use the real API, copy `.env.example` to `.env` and set `VITE_API_URL=http://localhost:8000`.

| Folder | What is in it |
|---|---|
| `src/api` | Types from `contracts/`, the API client, the mock API and its invented data |
| `src/pages` | Login, queue, case, new claim, results, admin |
| `src/components` | Suggestion card with decision, document viewer, upload |
| `tests` | `contract.test.ts` checks the mock against `contracts/`; `app.test.tsx` clicks through the screens |
