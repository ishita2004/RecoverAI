# RecoverAI in Power BI (Role A)

The tables, measures and colours are ready. The report file (`.pbix`) must be made once by hand in Power BI Desktop, because nothing else can make one reliably. It takes these steps:

1. Start the app with `apps/web/start-local.cmd`, then run `python reporting/export_data.py`. It saves five CSV files in `reporting/data`.
2. In Power BI Desktop: **Get data > Text/CSV**, and load each of the five files.
3. **View > Themes > Browse for themes**, and choose `theme.json`.
4. **Model view:** drag `cases[case_id]` to `case_id` in `decisions`, `payments` and `agent_runs`.
5. In `payments`, add the column `month_start = DATE ( YEAR ( payments[received_on] ), MONTH ( payments[received_on] ), 1 )`, and connect it to `months[month_start]`.
6. Add the measures from `measures.dax`.

## Three pages

| Page | What to put on it |
|---|---|
| Money | Cards: Recovered, Still Recoverable, Expected Net. Columns: Money Received by `months[month_start]`. Bars: Still Recoverable by `cases[step]` |
| Time limits | Cards: Time Limit In 90 Days, Missed, Not Known. Table: open cases with `days_left`, smallest first |
| People and agents | Cards: Decisions Waiting, Average Hours Waited, Changed Or Rejected. Bars: decisions by `decision_type`. Bars: runs by `agent` and `status` |

To update: run step 1 again, then press **Refresh**.

| Table | One row for each |
|---|---|
| `cases` | case, with its step, time limit and amounts |
| `decisions` | question to a person, with how long it waited and the role that decided |
| `payments` | payment. `is_counted` is 1 once it belongs to the recovered money |
| `agent_runs` | time an agent worked |
| `months` | month since the first case, so empty months stay in the chart |

Amounts are in rupees. There are no names, letters or user IDs in the tables. When Role B's reporting views exist, change only the source in step 2.
