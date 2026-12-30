# RecoverAI in Docker

PROPOSED by role A for the demo. The team's own `docker-compose.yml` in the main folder stays as it is.

Start: open Docker Desktop, wait for "Engine running", then double-click `start-docker.cmd`. Stop: `stop-docker.cmd`. Add the invented sample cases next to your own: `add-samples.cmd`.

| Address | What |
|---|---|
| http://localhost:8080 | The website |
| http://localhost:8080/other-side | The other side: inbox, reply, pay |
| http://localhost:8081 | The database, only to look at. Double-click `show-database.cmd` first |
| http://localhost:8233 | Temporal: the step of every case |
| http://localhost:8080/api/docs | Swagger: every request of the API, to read and to try |
| http://localhost:3002 | Grafana: charts of the requests, agents, AI and cases. No sign-in, only to look at |
| http://localhost:9092 | Prometheus: collects the numbers, and shows the alerts |

## The 15 containers

| Container | Its job | Gets the AI key |
|---|---|---|
| `web` | The website | no |
| `case-api` | Cases, decisions, payments, history, sending (role C2's connectors), workflow steps | yes, for "Before you send" |
| `postgres` | The database: cases, papers, decisions, history. No port is open | no |
| `temporal` | Remembers the step of each case | no |
| `agent-find`, `agent-check`, `agent-prove`, `agent-value`, `agent-ask`, `agent-collect` | One agent each | yes |
| `documents` | Turns papers and scans into text | no |
| `letters` | Letter check and the PDF report | no |
| `notifications` | The bell and the pop-ups | no |
| `prometheus` | Asks ten containers for their numbers every 15 seconds, and keeps them for 15 days | no |
| `grafana` | Shows the numbers as charts | no |

- Agents never call each other. `case-api` gives an agent one case, gets a suggestion back, and waits for a person.
- Agents and helpers store nothing, so they can be stopped, started and copied.
- The agents and helpers use one image. The command and `AGENT` say which program a container runs.
- If an agent is stopped, only the cases at its step wait. Start it and press **Try again**.
- If `postgres` is stopped, the website goes on with its file, and PostgreSQL gets what it missed when it is back.
- If a helper is stopped, `case-api` does its work. The check before an approval always runs in `case-api`.
- Only the website, Temporal, Grafana and Prometheus are open, and only on this computer.
- If `prometheus` or `grafana` is stopped, the website works as before.

## Things to show

Run these in this folder.

```
docker compose stop agent-ask                                          stop one agent
docker compose start agent-ask                                         start it again
docker compose --env-file ../../../.env up -d --no-build --no-recreate --scale agent-prove=3    three Prove agents
docker compose logs -f agent-prove                                     see an agent work
docker compose exec postgres psql -U recoverai -c "SELECT * FROM recoverai.report_cases"        ask the database
```

The admin page (sign in as Dev Rao) shows every container and if it answers.

## The monitoring

- Every container of ours has a page `/metrics` (`local-api/watch.py`). It has only counts, times and totals: no names, case numbers, questions or papers. The website does not pass this page on.
- The charts are in `infra/monitoring/grafana/dashboards/recoverai-app.json`. Role D's own dashboard is there too, and it gets its numbers from the same place.
- The alerts are in `infra/monitoring/alerts.yml`: a container is down, the AI model is down, an unexpected error, slow answers. They only show on the page. Nobody gets a message yet.
- To see an alert: stop one agent (`docker compose stop agent-ask`), wait two minutes, look at Grafana, then start it again.

## Data

Docker has its own cases in the volumes `cases` and `workflows`. They stay after a stop. `docker compose down -v` deletes both and
the next start prepares new sample cases. The cases of `start-local.cmd` are separate and never touched.

## Not split yet

Payments, history and the workflow steps are still in `case-api`, because they share one store. Role B's database makes that split possible.
