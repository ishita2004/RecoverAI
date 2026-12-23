# Database tables (contract 1.0, prompt Section 8)

PostgreSQL with pgvector. Role B owns the schema and the migrations in `migrations/`.

**Other roles never write SQL.** They use the access functions in `packages/case_model`.
The JSON shape of each row is in [common.schema.json](common.schema.json).

## Column types used by every table

| Kind | PostgreSQL type | Notes |
|---|---|---|
| ID | `text` primary key | Prefixed, opaque (see [conventions.md](conventions.md)) |
| Money `*_minor` | `bigint` | Paise. Never `numeric`, `real` or `double` in application code |
| Percentage `*_pct` | `smallint` with `CHECK (x BETWEEN 0 AND 100)` | |
| Enum field | `text` with a `CHECK` on the values in [enums.json](enums.json) | |
| `currency` | `text` with `CHECK (currency = 'INR')` | |
| Date | `date` | |
| Timestamp | `timestamptz` | Stored and returned in UTC |
| JSON | `jsonb` | |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | On every table |

## Tables

| Table | Main fields |
|---|---|
| claims | id, loss_type, loss_date, jurisdiction, paid_minor, deductible_minor, salvage_minor, currency |
| cases | id, claim_id, stage, owner_id, limitation_date, third_party_fault_pct, recoverable_minor, expected_net_minor, recovered_minor, currency, stop_reason |
| parties | id, case_id, role, name, insurer, contact |
| documents | id, case_id, storage_key, type, checksum |
| facts | id, case_id, document_id, page, value, confidence_pct |
| proposals | id, case_id, agent, decision_type, output (JSON), versions (JSON), status |
| approvals | id, proposal_id, approver_id, decision, reason, payload_hash, expires_at |
| demands | id, case_id, amount_minor, currency, status, sent_at |
| offers | id, demand_id, amount_minor, currency, terms, status |
| payments | id, case_id, bank_reference, amount_minor, currency, match_status |
| actions | id, approval_id, action_type, unique_key (unique), status, reason |
| events | id, case_id, actor, action, details (JSON) |
| users | id, email, name, role, authority_limit_minor |

## Rules enforced in the database

1. **`events` accepts inserts only.** The migration blocks `UPDATE` and `DELETE` on `events`
   with a trigger and by not granting those rights to the application user.
2. **`actions.unique_key` is unique.** The same action is never sent twice.
3. **Every fact has a source.** `facts.document_id` and `facts.page` are `NOT NULL`, and
   `document_id` is a foreign key to `documents`.
4. **Claim notes are a document**, so facts from claim notes also have a source.
5. Foreign keys: `cases.claim_id`, `parties.case_id`, `documents.case_id`, `facts.case_id`,
   `facts.document_id`, `proposals.case_id`, `approvals.proposal_id`, `approvals.approver_id`,
   `demands.case_id`, `offers.demand_id`, `payments.case_id`, `actions.approval_id`,
   `events.case_id`, `cases.owner_id`.

## Reporting views

Role B provides read-only views for Power BI (role A), **without personal data**: no party name
or contact details, and no user email or name. The view names and columns are defined in Phase 5.

## Not in this contract

pgvector columns (for document search) are internal to `packages/documents` and
`packages/case_model`. If they are needed, they will be added in a later version by change request.
