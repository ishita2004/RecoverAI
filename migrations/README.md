# Database migrations

Numbered files that create and change the tables. The database remembers which ones it already has (`recoverai.alembic_version`).

| File | What it does |
|---|---|
| `0001` | The 13 tables and rules of `contracts/database.md`. History records can only be added |
| `0002` | What the app needs on top: page text, evidence, order, the files, the state of the app |
| `0003` | Three read-only views for Power BI, without personal data |

The app runs new ones by itself when it starts. By hand, in `apps/web/local-api`, with `CASES_DATABASE_URL` set:

```
python database.py status      which migrations are in the database
python database.py up          run the new ones
python database.py down        undo the newest one (its columns are lost: make a backup first)
```

A new change is always a new file. Never edit a file that was already pushed.
