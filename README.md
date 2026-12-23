# RecoverAI (subrogation recovery)

Internal tool for insurer staff. Built by four roles, following the shared team prompt (v1.0). All data is invented.

| Folder | Owner |
|---|---|
| `contracts/` | B writes; all four approve |
| `apps/web/`, `reporting/` | A |
| `apps/api/`, `packages/case_model/`, `migrations/`, `infra/logging/`, `sample_data/` | B |
| `packages/agents/`, `packages/documents/`, `evals/` | C (C1 and C2) |
| `apps/worker/`, `apps/connectors/`, `packages/rules/`, `infra/monitoring/`, `tests/`, `docker-compose.yml` | D |
| `handoffs/` | one note per role per phase |

Edit only your own folders. For anything else, write a request to the owner.

## Run the tests

```
pip install -r apps/worker/requirements.txt -r apps/connectors/requirements.txt pytest jsonschema
python -m pytest
```

## Run locally

```
cp .env.example .env
docker compose up --build
```
