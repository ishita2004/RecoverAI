# Naming and data conventions (contract 1.0, prompt Section 7)

## Names
- JSON fields, database columns and enum values use `snake_case`.

## IDs
- Text with a prefix, for example `C-1042`. **Treat IDs as opaque**: never parse the number or depend on its format after the prefix.

| Prefix | Object | Prefix | Object |
|---|---|---|---|
| `CL-` | claim | `DM-` | demand |
| `C-` | case | `O-` | offer |
| `PT-` | party | `PY-` | payment |
| `D-` | document | `AC-` | action |
| `F-` | fact | `E-` | event |
| `P-` | proposal | `U-` | user |
| `A-` | approval | | |

## Money
- Integer in minor units (paise), in fields ending `_minor`. ₹1 = 100 paise.
- Always paired with `currency`, which is `INR`.
- **Never use floats for money**: not in JSON, Python, SQL or TypeScript.
- When a calculation produces a fraction of a paisa, **round half up** to a whole paisa.
  Only `packages/rules` calculates amounts.

## Percentages
- Integer from 0 to 100, in fields ending `_pct`.

## Time
- Timestamps: ISO 8601 in UTC, for example `2026-12-23T10:15:00Z`.
- Dates: `YYYY-MM-DD`, for example `2026-03-14`.

## Agent screen names
The web app shows the agents under these names, in this order:

| `agent` | Screen name |
|---|---|
| `detection` | Find |
| `eligibility` | Check |
| `liability` | Prove |
| `valuation` | Value |
| `negotiation` | Ask |
| `payment` | Collect |

## Stage rules
- A case may stop at `detect`, `check` or `value`, always with a recorded `stop_reason`.
- A disputed demand returns the case to `prove`.
- A partial payment returns the case to `negotiate` with the balance open.

All fixed value lists are in [enums.json](enums.json). Approvers are in [approvers.json](approvers.json).
