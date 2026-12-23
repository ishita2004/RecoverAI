# RecoverAI shared contracts

**Contract version: 1.0** (matches shared team prompt version 1.0)

This folder is the single source of truth for every format that crosses a role boundary.
Role B keeps it. **Nothing here changes without agreement from all four roles**, and every
change raises the contract version together with the shared prompt version.

## Files

| File | What it defines | Prompt section | Main users |
|---|---|---|---|
| [conventions.md](conventions.md) | Naming, IDs, money, percentages, time | 7 | all |
| [enums.json](enums.json) | Every fixed value list (JSON Schema `$defs`) | 7, 10 | all |
| [approvers.json](approvers.json) | Who approves each `decision_type` | 7 | B, D |
| [common.schema.json](common.schema.json) | Shared types (IDs, money, dates) and one schema per table row | 7, 8 | all |
| [database.md](database.md) | Tables, columns, column types, write rules | 8 | B (others use `packages/case_model`) |
| [api/openapi.yaml](api/openapi.yaml) | HTTP API | 9 | A, B |
| [api/schemas.json](api/schemas.json) | API bodies: list page, error, decision, case detail | 9 | A, B |
| [agents/agent_input.schema.json](agents/agent_input.schema.json) | `AgentInput` | 10 | C, D |
| [agents/agent_output.schema.json](agents/agent_output.schema.json) | `AgentOutput` and the six `proposal` shapes | 10 | B, C, D |
| [workflow/workflow.md](workflow/workflow.md), [workflow/signals.schema.json](workflow/signals.schema.json) | Temporal names and signals | 11 | B, D |
| [connectors/connectors.md](connectors/connectors.md), [connectors/action.schema.json](connectors/action.schema.json) | Connectors request and reply, payload hash | 11 | B, D |
| [examples/](examples/) | Valid and invalid sample files, sample claim `C-1042`, hash test vector | 10, 11, 12 | all |
| [open_questions.md](open_questions.md) | Gaps in prompt 1.0: **OPEN** (undefined) and **ASSUMED** (filled in, needs confirmation) | - | all |
| [tests/](tests/) | Contract tests | - | all |

All JSON Schemas use draft 2020-12. Each has an `$id` under `https://contracts.recoverai.invalid/`.
That host does not exist on purpose. Load the schemas from disk, as `tests/test_contracts.py` does;
never fetch them over the network.

## Run the contract tests

```bash
pip install -r contracts/tests/requirements.txt
pytest contracts/tests -q
```

Each role should add its own contract test that validates its real inputs and outputs against
these schemas (prompt Section 13.5). `tests/test_contracts.py` shows how to load them.

## Changing a contract

1. Write a short change request: what, why, who is affected.
2. All four roles agree.
3. Role B updates this folder, raises the version above and the shared prompt version, and runs the tests.
4. Everyone updates to the new version.
