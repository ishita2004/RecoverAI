# Role B, Phase 0: shared contracts

## Done
- `contracts/` created from prompt Sections 7 to 11 (contract version 1.0). See `contracts/README.md` for the file list.
- JSON Schemas (draft 2020-12) for shared types, table rows, enums, AgentInput, AgentOutput and the six proposals, API bodies, Temporal signals and the connectors request and reply.
- `contracts/api/openapi.yaml` (OpenAPI 3.1) with all 12 endpoints from Section 9.
- Sample claim `C-1042` with expected results, and a payload hash test vector.
- 50 contract tests.

## How to run
```bash
pip install -r contracts/tests/requirements.txt
pytest contracts/tests -q
```

## Still mocked or open
- Nothing is mocked in Phase 0.
- 14 OPEN items and 11 ASSUMED details are in `contracts/open_questions.md`. Q-O11 (hash after a `change` decision) and Q-O12 (second reminder blocked by `unique_key`) look like real conflicts in prompt 1.0.

## Needed from others
- All: review `contracts/` and answer `open_questions.md`.
- D: the empty repository structure, so `contracts/` and `handoffs/` can be merged into it.
