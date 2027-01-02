"""TEMPORARY local API, so the web app can run against the team's real code before
role B's apps/api exists. Not the final API. Local use only. Written by role A.

One process runs everything, with no Docker:
  - this API (contract 1.0, port 8000)
  - a local Temporal server and role D's real worker and workflow
  - role D's real connectors app, called in-process, with its mock inbox
  - role C's six real agents
The records live in memory (role D's CaseStore) and are saved in local-api/data after every step, so a restart
continues where it stopped (saving.py). fresh-start.cmd puts them aside and prepares new sample cases.

Cases at the start:
  - C-1042, the team's shared sample claim, starts from the beginning
  - fourteen more invented cases from sample_cases.py, already at different stages.
    They went through the same workflow, rules, agents and connectors. Only then
    their times are moved into the past, before the first request is answered.

AI model: if MODEL_BASE_URL is set, C-1042 and imported claims use that model. If
not, or if nothing answers at that address, C-1042 uses role C's prepared answers,
and imported claims are blocked with a clear message. The other sample cases always
use prepared answers, never the model.

Delete this folder when apps/api is ready.
"""

import asyncio
import contextvars
import copy
import logging
import os
import re
import secrets
import socket
import time
import sys
from contextlib import asynccontextmanager
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any, Literal
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[3]
sys.path[:0] = [str(Path(__file__).parent), str(ROOT), str(ROOT / "packages"), str(ROOT / "apps/worker"), str(ROOT / "apps/connectors")]


def _load_settings(*names: str) -> None:
    """Read only these lines of the git-ignored .env file. Values are never printed."""
    env = ROOT / ".env"
    if env.exists():
        for line in env.read_text(encoding="utf-8-sig").splitlines():
            key, sep, value = line.strip().partition("=")
            if sep and key.startswith(names) and value.strip():
                os.environ.setdefault(key, value.strip().strip("\"'"))


_load_settings("MODEL_")
os.environ["REAL_AGENTS"] = "detection,eligibility,liability,valuation,negotiation,payment"

import httpx  # noqa: E402
from fastapi import Depends, FastAPI, File, Form, Header, Request, UploadFile  # noqa: E402
from fastapi.exceptions import RequestValidationError  # noqa: E402
from fastapi.middleware.cors import CORSMiddleware  # noqa: E402
from fastapi.openapi.docs import get_swagger_ui_html  # noqa: E402
from fastapi.responses import HTMLResponse, JSONResponse, Response  # noqa: E402
from fastapi.routing import APIRoute  # noqa: E402
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer  # noqa: E402
from pydantic import BaseModel, ConfigDict, Field  # noqa: E402
from temporalio.client import Client  # noqa: E402
from temporalio.common import WorkflowIDConflictPolicy  # noqa: E402
from temporalio.service import RPCError, RPCStatusCode  # noqa: E402
from temporalio.testing import WorkflowEnvironment  # noqa: E402
from temporalio import activity as temporal_activity  # noqa: E402
from temporalio.worker import ActivityInboundInterceptor, Interceptor, Worker  # noqa: E402

from agents.llm import ModelError, set_model_client  # noqa: E402
from agents.valuation.agent import write_off_threshold_minor  # noqa: E402
from connectors.app import create_app  # noqa: E402
from connectors.mock_systems import MockSystems  # noqa: E402
from connectors.payload_hash import payload_hash  # noqa: E402
from connectors.records import Approval, InMemoryRecords, Proposal, User  # noqa: E402
from documents.reader import OcrNotAvailable, UnsupportedDocumentType, checksum  # noqa: E402
from packages.rules import expected_net, may_approve, percent_of, recoverable  # noqa: E402
from packages.rules import settings as rule_settings  # noqa: E402
import agent_model  # noqa: E402
import assistant  # noqa: E402
import chat_graph  # noqa: E402
import guides  # noqa: E402
import backup  # noqa: E402
import cautions  # noqa: E402
import cheat  # noqa: E402
import agreement  # noqa: E402
import court  # noqa: E402
import database  # noqa: E402
import before_send  # noqa: E402
import before_send_cases  # noqa: E402
import blobs  # noqa: E402
import desk  # noqa: E402
import finder  # noqa: E402
import guard  # noqa: E402
import history  # noqa: E402
import insights  # noqa: E402
import letters  # noqa: E402
import entra  # noqa: E402
import login  # noqa: E402
import mail_code  # noqa: E402
import next_step  # noqa: E402
import notices  # noqa: E402
import paper_edits  # noqa: E402
import people  # noqa: E402
import remote  # noqa: E402
import replay  # noqa: E402
import reporting  # noqa: E402
import sample_cases  # noqa: E402
import saving  # noqa: E402
import team_fixes  # noqa: E402
import watch  # noqa: E402
from agent_model import PreparedAnswers, _answering, _current_case, _refused  # noqa: E402,F401
from model import ConnectedModel  # noqa: E402
from worker import activities, agent_calls, rule_inputs, settings  # noqa: E402
from worker.case_store import SAMPLE_CASE_ID, STORE  # noqa: E402
from worker.workflow import RecoveryCaseWorkflow  # noqa: E402

MODEL_CONNECTED = bool(os.environ.get("MODEL_BASE_URL"))
APPROVAL_DAYS = 7  # testing value (Section 13)
START_WAIT_SECONDS = 20.0  # agents start this long after the last upload, so they see every document
MAX_FILE_BYTES = 10 * 1024 * 1024
WEBHOOK_SECRET = os.environ.get("WEBHOOK_SECRET") or secrets.token_hex(16)
STARTED = datetime.now(UTC).isoformat()
FIRST_ID = 2000  # new records count from here, so an imported claim never gets the ID of a sample case
SAMPLE_WAIT_SECONDS = 20.0  # a sample case that takes longer to prepare is left out
DATA_DIR: Path | None = None  # set only when this file is started as a program, so tests never touch saved cases
EVENT_LOOP = "windows_loop:SteadyLoop" if sys.platform == "win32" else "auto"
WEB_URL = os.environ.get("WEB_URL", "http://localhost:5173")
LOGIN = "choose"  # choose, password or code. Set only when this file is started as a program, so a test never sends an email
log = logging.getLogger("recoverai.local_api")

# The business has not decided the authority limits. These are testing values, only used for a settlement.
SETTLEMENT_LIMITS = {"compliance": 1_000_000_00}  # only compliance settles, and a manager must agree
USERS = {u.id: u for u in (User(f"U-{i}", f"{name.split()[0].lower()}@example.com", name, role, SETTLEMENT_LIMITS.get(role, 0)) for i, (name, role) in enumerate(
    [("Asha Menon", "specialist"), ("Imran Shaikh", "manager"), ("Leela Nair", "legal"),
     ("Tom Dsouza", "finance"), ("Priya Das", "compliance"), ("Dev Rao", "admin")], start=1))}

# ------------------------------------------------------------------ the agents' model

_current_run: contextvars.ContextVar[dict[str, Any] | None] = contextvars.ContextVar("current_run", default=None)


def _sample(case_id: str) -> sample_cases.Sample | None:
    """The prepared answers of a sample case, or of a closed claim that the search found."""
    if found := X.opened.get(case_id):
        claim = next(c for c in finder.claims(X.samples_day) if c.id == found["claim_id"])
        return finder.prepared(claim, case_id, found["documents"])
    return X.samples.get(case_id)


def _prepared_only(case_id: str) -> bool:
    """True if this case never asks the connected model. MODEL_FOR_SAMPLES=no in .env keeps the sample claim and the found claims on the prepared answers too."""
    live = X.model_answers and os.environ.get("MODEL_FOR_SAMPLES", "").lower() != "no"
    return case_id in X.samples or ((case_id == SAMPLE_CASE_ID or case_id in X.opened) and not live)


def ModelForCase() -> agent_model.ModelForCase:
    return agent_model.ModelForCase(_sample, _prepared_only, ConnectedModel() if MODEL_CONNECTED else None)


def _model_answers() -> bool:
    """True if something listens at the address of the AI model. It sends no question, so it costs nothing."""
    url = urlsplit(os.environ.get("MODEL_BASE_URL", ""))
    try:
        with socket.create_connection((url.hostname or "", url.port or (80 if url.scheme == "http" else 443)), timeout=3):
            return True
    except OSError:
        return False


_agent_here = agent_calls.run_agent


async def _run_agent(agent: str, data: dict[str, Any]) -> dict[str, Any]:
    """In this program, or in the agent's own container (docker/docker-compose.yml). The agent gets everything it needs and stores nothing."""
    if not remote.on():
        return await _agent_here(agent, data)
    case_id, found = data["case_id"], X.opened.get(data["case_id"])
    sample = {"claim_id": found["claim_id"], "documents": found["documents"]} if found else {"id": case_id} if case_id in X.samples else None
    return await remote.run_agent(agent, {"data": data, "prepared": _prepared_only(case_id), "sample": sample and {**sample, "day": X.samples_day},
                                          "answering": _answering.get(), "refused": _refused.get()})


def _documents_read(agent: str, data: dict[str, Any]) -> list[dict[str, str]]:
    """What this agent is given to read. It follows role C's agents."""
    case_file, rules = data["case_file"], data["rule_results"]
    ids = {d["id"] for d in case_file["documents"]}
    if agent == "payment" or (agent == "eligibility" and (rules["limitation_date"] is None or rules["limitation_passed"])):
        ids = set()  # these answers come from the fixed rules alone
    elif agent == "negotiation":  # it gets the approved facts, and the letter it must answer
        ids = {f["document_id"] for f in case_file["facts"]} | {case_file.get("reply_document_id")}
    return [{"id": d["id"], "type": d["type"]} for d in case_file["documents"] if d["id"] in ids]


_NOT_THE_ANSWER = re.compile(r"AI model|agent failed", re.IGNORECASE)  # a problem of the connection, not of what the agent wrote


def _what_was_wrong(conflicts: list[str]) -> list[str]:
    lines = [re.sub(r"^blocked: (attempt \d+: )?", "", c) for c in conflicts]
    return list(dict.fromkeys(x for x in lines if not _NOT_THE_ANSWER.search(x)))


def _with_hint(why: list[str], case_file: dict[str, Any]) -> list[str]:
    if any("which is not the reply" in w for w in why):  # a small model repeats this mistake unless it hears which paper is the right one
        why = [*why, f'In every item of disputed_points, document_id must be "{case_file.get("reply_document_id")}": that is the reply. The other papers only prove our own facts.']
    return why


async def _run_agent_with_case(agent: str, data: dict[str, Any]) -> dict[str, Any]:
    """Also notes who is working now. _save_full_proposal, called next in the same task, notes the end."""
    case_id, case_file = data["case_id"], data["case_file"]
    run = {"agent": agent, "started_at": datetime.now(UTC).isoformat(), "documents": _documents_read(agent, data)}
    _current_case.set(case_id)
    _current_run.set(run)
    guard.continue_for(case_id)
    begin = time.perf_counter()
    X.running[case_id] = run
    again = X.again.pop(case_id, {})
    _refused.set(tuple(_with_hint(list(again.get("why", ())), case_file)))
    run["about"] = case_file.get("reply_document_id") if agent == "negotiation" else case_file.get("incoming_payment_id")
    if agent == "negotiation" and (offer := _offer(case_id, "chosen")):
        # Role D's workflow always asks for a reply. A person chose the offer, so the agent writes a settlement letter for that amount.
        data["task"], data["rule_results"]["settlement_minor"] = "settlement", offer["amount_minor"]
    if agent == "negotiation" and data["task"] == "reply" and X.ready and X.model_answers:
        _answering.set(letters.how_to_answer(case_file, [m["text"] for m in _talk(case_id) if m["from"] == "them"]))
    try:
        if agent == "negotiation" and again.get("how") == "plain" and not letters.why_not_plain(case_file):
            return letters.plain(data)
        output = await _run_agent(agent, data)
        for _ in range(2):  # a letter that breaks a rule of role C2 is written once more, and the model hears why
            if agent != "negotiation" or output["status"] != "blocked" or not X.model_answers or not (wrong := _what_was_wrong(output["conflicts"])):
                break
            _refused.set(tuple(_with_hint(wrong, case_file)))
            output = await _run_agent(agent, data)
        if _answering.get() and output["status"] != "blocked":
            letter = output["proposal"]
            letter["letter_text"] = letters.tidy(letter["letter_text"])
            letter["attachment_ids"] = sorted({*letter["attachment_ids"], *letters.named_papers(letter["letter_text"], case_file)})
        return cautions.ask_legal(output, _cautions(case_id)) if agent == "eligibility" else _limit_fault(case_id, output, run) if agent == "liability" else output
    finally:  # also when the agent fails or is stopped
        X.running.pop(case_id, None)
        watch.AGENT_SECONDS.labels(agent).observe(time.perf_counter() - begin)
        guard.write("agent", case_id=case_id, agent=agent, seconds=round(time.perf_counter() - begin, 1))


def _limit_fault(case_id: str, output: dict[str, Any], run: dict[str, Any]) -> dict[str, Any]:
    """The share the Prove agent may suggest depends on the confidence in the papers, its own sources included."""
    new = {"id": "new", "agent": "liability", "decision_type": "fault_split", "status": "pending", "output": output}
    limit = _score_case(case_id, new)["fault_limit"]
    limited = insights.limit_fault(output, limit)
    if limited is not output:
        run["lowered"] = {"said_pct": output["proposal"]["third_party_fault_pct"], "pct": limit["pct"], "score": limit["score"], "level": limit["level"]}
    return limited


def _score_case(case_id: str, *more: dict[str, Any]) -> dict[str, Any]:
    f = STORE.case_file(case_id)
    lowered = {r["proposal_id"]: r["lowered"] for r in X.runs.get(case_id, []) if r.get("lowered")}
    return insights.build(f, [_proposal_row(p) for p in f["proposals"]] + list(more), date.today(), _cautions(case_id), lowered)


def _offer(case_id: str, *statuses: str) -> dict[str, Any] | None:
    """The newest offer of the other side with one of these statuses: open, chosen, accepted, refused or replaced (our words, Q-O5)."""
    return next((o for o in reversed(STORE._cases[case_id]["offers"]) if o["status"] in statuses), None)


def _open_offer(case_id: str) -> dict[str, Any] | None:
    """An offer that compliance must decide about now. Until then our usual answer waits. Money that has arrived is looked at first."""
    f = STORE._cases[case_id]
    if f["case"]["stage"] != "negotiate" or X.courts.get(case_id, {}).get("state") in ("sending", "sent") or any(p["match_status"] == "not_checked" for p in f["payments"]):
        return None
    return _offer(case_id, "open")


def _cautions(case_id: str) -> list[dict[str, Any]]:
    case_file = STORE.case_file(case_id)
    found = cautions.find(case_file, X.details.get(case_id, {}), list(STORE._cases.values()))
    old = [] if paper_edits.lock(case_file) else paper_edits.outdated(X.edits.get(case_id, []), X.runs.get(case_id, []))
    return [paper_edits.caution(old), *found] if old else found


# ------------------------------------------------------------------ records the worker's store does not keep

class Extra:
    """Kept beside role D's CaseStore: full agent outputs, files and approvals."""

    def __init__(self) -> None:
        self.outputs: dict[str, dict[str, Any]] = {}      # proposal_id -> full AgentOutput
        self.files: dict[str, tuple[bytes, str]] = {}     # document_id -> bytes, content type
        self.created: dict[str, str] = {}                 # case_id -> time
        self.details: dict[str, dict[str, Any]] = {}      # case_id -> what the person said about the other side
        self.model_answers = False                        # checked at the start
        self.closed: dict[str, str] = {}
        self.deals: dict[str, dict[str, Any]] = {}        # case_id -> the agreed settlement
        self.injuries: dict[str, dict[str, Any]] = {}     # case_id -> money paid for an injury, kept apart from the claim
        self.opened: dict[str, dict[str, Any]] = {}       # case_id -> the old closed claim it came from (finder.py)
        self.warnings: dict[str, dict[str, Any]] = {}     # proposal_id -> what they may say against our letter (before_send.py)
        self.read: dict[str, list[str]] = {}              # user_id -> the notices this person has read (notices.py)
        self.removed: dict[str, list[dict[str, Any]]] = {}  # case_id -> papers that were taken off the case, still readable
        self.edits: dict[str, list[dict[str, Any]]] = {}  # case_id -> changes to its papers (paper_edits.py)
        self.earlier: dict[str, dict[str, list[Any]]] = {}  # case_id -> suggestions and runs from before the agents started again
        self.online: dict[str, str] = {}                  # document_id -> the name of its copy in Azure (blobs.py)
        self.courts: dict[str, dict[str, Any]] = {}       # case_id -> the newest wish to go to court (court.py)
        self.agreements: dict[str, dict[str, Any]] = {}   # case_id -> the newest signed settlement agreement (agreement.py)
        self.access: list[dict[str, Any]] = []            # who lost or got back the access, oldest first (people.py)
        self.seals: list[str] = []                        # one for each record of the history (history.py)
        self.ready = False                                # True once the times of the sample cases are final
        self.done: dict[str, list[Any]] = {}              # workflow -> its last finished step and the answer
        self.samples_day = date.today()
        self.samples: dict[str, sample_cases.Sample] = {}
        self.disk: saving.Files | None = None             # None until everything is ready to be saved
        self.guides_online: set[str] = set()              # looked at again after every start
        self.blobs: blobs.Blobs | None = None             # only with a key for Azure Blob Storage
        self.action_log: Any = None
        self.running: dict[str, dict[str, Any]] = {}      # case_id -> the agent run going on now
        self.waking: Any = None
        self.again: dict[str, dict[str, Any]] = {}        # case_id -> a person asked for a new try that has not started yet
        self.runs: dict[str, list[dict[str, Any]]] = {}   # case_id -> finished agent runs, oldest first
        self.counted: set[str] = set()                    # payments that are part of recovered_minor
        self.started: set[str] = set()                    # cases whose workflow is running
        self.starting: dict[str, asyncio.Task] = {}       # cases waiting for more documents
        self.reading: dict[str, int] = {}                 # case_id -> files being read now
        self.temporal: Any = None
        self.queue = settings.TASK_QUEUE
        self.records = InMemoryRecords(users=dict(USERS))
        self.systems = MockSystems()


X = Extra()


def _save() -> None:
    if X.ready:
        history.extend(STORE.events, X.seals)
    if X.disk:
        X.disk.save(STORE, X)


_compute = rule_inputs.compute


def _compute_with_deal(case_file: dict[str, Any], incoming_payment_id: str | None = None, today: date | None = None) -> dict[str, Any]:
    """Role D's rules, and after an agreed settlement the agreed amount instead of the full one."""
    results = _compute(case_file, incoming_payment_id, today)
    deal, case = X.deals.get(case_file["case"]["id"]), case_file["case"]
    if not deal or "recoverable_minor" not in results:
        return results
    left = deal["amount_minor"] - ((case.get("recovered_minor") or 0) - deal["recovered_before_minor"])
    results["recoverable_minor"] = left
    if "expected_net_minor" in results and left >= 0:
        results["expected_net_minor"] = expected_net(left, case["probability_pct"], case["remaining_cost_minor"])
    if "balance_minor" in results:
        results["balance_minor"] = left - next(p["amount_minor"] for p in case_file["payments"] if p["id"] == incoming_payment_id)
    return results


_save_proposal, _update_case = STORE.save_proposal, STORE.update_case


def _save_full_proposal(case_id: str, agent: str, decision_type: str | None, output: dict[str, Any]) -> str:
    pid = _save_proposal(case_id, agent, decision_type, output)
    X.outputs[pid] = copy.deepcopy(output)
    if run := _current_run.get():
        X.runs.setdefault(case_id, []).append({"agent": agent, "proposal_id": pid, "status": output["status"], "started_at": run["started_at"],
                                               "finished_at": datetime.now(UTC).isoformat(), "documents": run["documents"], "about": run.get("about"), **({"lowered": run["lowered"]} if run.get("lowered") else {})})
    proposal = output["proposal"]
    case_file = STORE._cases[case_id]
    if agent == "payment" and proposal:
        _row(case_file["payments"], proposal["payment_id"])["match_status"] = proposal["match"]
        if proposal["match"] == "full" and output["status"] == "ready":
            _count_payment(case_id, proposal["payment_id"])
    if agent == "detection" and proposal.get("third_party_name") and not any(p["role"] == "third_party" for p in case_file["parties"]):
        # OPEN (Q-O1): an imported claim has no party details, so the name the Find agent found is used.
        case_file["parties"].append({"id": STORE._next("PT"), "case_id": case_id, "role": "third_party",
                                     "name": proposal["third_party_name"], "insurer": (said := X.details.get(case_id, {})).get("insurer") or cautions.their_insurer(case_file), "contact": said.get("contact")})
    return pid


def _update_case_and_time(case_id: str, **fields: Any) -> None:
    _update_case(case_id, **fields)
    if fields.get("stage") in ("closed", "stopped"):
        X.closed[case_id] = datetime.now(UTC).isoformat()
    if fields.get("stage") == "closed":  # the last payment is in, so ask role D's rules for the final figure
        # Nothing more is expected from a closed case, so it has no expected net.
        _update_case(case_id, recoverable_minor=rule_inputs.compute(STORE.case_file(case_id)).get("recoverable_minor"), expected_net_minor=None)


def _row(rows: list[dict], row_id: str) -> dict[str, Any]:
    return next(r for r in rows if r["id"] == row_id)


def _count_payment(case_id: str, payment_id: str) -> None:
    case_file = STORE._cases[case_id]
    case_file["case"]["recovered_minor"] += _row(case_file["payments"], payment_id)["amount_minor"]
    X.counted.add(payment_id)
    rules = rule_inputs.compute(STORE.case_file(case_id))  # the worker does this only before its next agent run
    _update_case(case_id, recoverable_minor=rules.get("recoverable_minor"), expected_net_minor=rules.get("expected_net_minor"))


# ------------------------------------------------------------------ start and stop

async def _start_workflow(case_id: str) -> None:
    guard.about(case_id)
    await X.temporal.start_workflow(RecoveryCaseWorkflow.run, case_id, id=f"case-{case_id}", task_queue=X.queue,
                                    id_conflict_policy=WorkflowIDConflictPolicy.USE_EXISTING)  # it may already run after a sudden stop
    X.started.add(case_id)
    _save()


def _wait_for_papers(case_id: str) -> None:
    """The agents start a moment after the last change to the papers. Without any paper they do not start."""
    if waiting := X.starting.pop(case_id, None):
        waiting.cancel()
    if STORE._cases[case_id]["documents"]:
        X.starting[case_id] = asyncio.create_task(_start_after_wait(case_id))


async def _start_after_wait(case_id: str) -> None:
    await asyncio.sleep(START_WAIT_SECONDS)
    while X.reading.get(case_id):  # a scan can take longer than the wait
        await asyncio.sleep(0.2)
    X.starting.pop(case_id, None)
    await _start_workflow(case_id)


class SaveEachStep(Interceptor):
    """Saves the cases before Temporal hears that a step is done, and never does the same step twice (see saving.py)."""

    def intercept_activity(self, next: ActivityInboundInterceptor) -> ActivityInboundInterceptor:
        return _Saved(next)


class _Saved(ActivityInboundInterceptor):
    async def execute_activity(self, input: Any) -> Any:
        info = temporal_activity.info()
        step = f"{info.workflow_run_id}:{info.activity_id}"
        last = X.done.get(info.workflow_id)
        if last and last[0] == step:
            return last[1]
        result = await super().execute_activity(input)
        X.done[info.workflow_id] = [step, result]
        _save()
        return result


async def _signal(case_id: str, name: str, data: dict[str, Any]) -> None:
    guard.about(case_id)
    _save()  # the workflow must never know more than the saved cases
    await X.temporal.get_workflow_handle(f"case-{case_id}").signal(name, data)


# ------------------------------------------------------------------ the sample cases

DECIDES = {"eligibility_unclear": "U-3", "payment_mismatch": "U-4"}  # the other decisions belong to the specialist, U-1


def _add_sample(s: sample_cases.Sample) -> None:
    number, now = s.id[2:], datetime.now(UTC).isoformat()
    paid, deductible, salvage = s.amounts
    customer, other, insurer = s.parties
    documents = [{"id": s.document_id(i), "case_id": s.id, "storage_key": f"local/{s.id}/{s.document_id(i)}", "type": kind,
                  "checksum": checksum("\f".join(pages).encode()),
                  "pages": [{"document_id": s.document_id(i), "page": n, "text": text} for n, text in enumerate(pages, start=1)]}
                 for i, (kind, pages) in enumerate(s.documents, start=1)]
    X.created[s.id] = now
    STORE._cases[s.id] = {
        "claim": {"id": f"CL-{number}", "loss_type": "motor_damage", "loss_date": (X.samples_day - timedelta(days=s.loss_days_ago)).isoformat(),
                  "jurisdiction": s.jurisdiction, "paid_minor": paid, "deductible_minor": deductible, "salvage_minor": salvage, "currency": "INR"},
        "case": {"id": s.id, "claim_id": f"CL-{number}", "stage": "detect", "owner_id": "U-1", "limitation_date": None,
                 "third_party_fault_pct": None, "recoverable_minor": None, "expected_net_minor": None, "recovered_minor": 0,
                 "currency": "INR", "stop_reason": None, "probability_pct": s.chance_pct, "remaining_cost_minor": s.cost_minor},
        "parties": [{"id": f"PT-{number}-1", "case_id": s.id, "role": "policyholder", "name": customer, "insurer": None, "contact": None},
                    {"id": f"PT-{number}-2", "case_id": s.id, "role": "third_party", "name": other, "insurer": insurer, "contact": "claims@example.com"}],
        "documents": documents, "facts": [], "proposals": [], "demands": [], "offers": [], "payments": []}
    STORE.add_event(s.id, "U-1", "claim_imported", {"claim_id": f"CL-{number}"})
    for d in documents:
        STORE.add_event(s.id, "U-1", "document_added", {"document_id": d["id"], "type": d["type"]})


async def _newest_event(case_id: str, expected: Any) -> dict[str, Any]:
    """Wait until the newest event of this case is the expected one. The worker writes it last, so the case is then at rest."""
    while True:
        event = next((e for e in reversed(STORE.events) if e["case_id"] == case_id), None)
        if event and expected(event["action"], event["details"]):
            return event
        await asyncio.sleep(0.02)


def _asks_for(decision_type: str) -> Any:
    return lambda action, details: action == "proposal_saved" and details["decision_type"] == decision_type


def _other_sides_turn(action: str, details: dict[str, Any]) -> bool:
    return (action == "stage_changed" and details["stage"] == "negotiate") or (
        action == "action_result" and details["action_type"] == "send_reply" and details["status"] == "sent")


async def _prepare_sample(s: sample_cases.Sample) -> None:
    """Move one sample case to its target through the same functions that answer the web app."""
    _add_sample(s)
    await _start_workflow(s.id)
    for step in s.steps:
        if step.action == "approve":
            event = await _newest_event(s.id, _asks_for(step.decision_type))
            pid = event["details"]["proposal_id"]
            changed = None if step.fault is None else {**STORE.proposal(pid)["output"], "third_party_fault_pct": step.fault}
            await record_decision(pid, DecisionRequest(decision="change" if changed else "approve", reason=step.text, changed_output=changed),
                                  USERS[DECIDES.get(step.decision_type, "U-1")])
        else:
            await _newest_event(s.id, _other_sides_turn)
            if step.action == "reply":
                await receive_reply(ReplyIn(case_id=s.id, text=step.text))
            elif step.action == "offer":
                await receive_offer(OfferIn(case_id=s.id, text=step.text, amount_minor=step.amount_minor))
            else:
                await receive_payment(PaymentIn(case_id=s.id, bank_reference=step.text, amount_minor=step.amount_minor))
    kind, value = s.target
    await _newest_event(s.id, _asks_for(value) if kind == "decision" else lambda action, details: action == "stage_changed" and details["stage"] == value)
    sample_cases.backdate(s, STORE, X)


async def _prepare_or_drop(s: sample_cases.Sample) -> None:
    """One bad sample must not stop the API from starting: it is reported and left out."""
    try:
        await asyncio.wait_for(_prepare_sample(s), SAMPLE_WAIT_SECONDS)
    except Exception as e:
        newest = next((x for x in reversed(STORE.events) if x["case_id"] == s.id), {})
        log.error("Sample case %s could not be prepared and is left out (%s %s). Its newest event: %s %s",
                  s.id, type(e).__name__, e, newest.get("action"), newest.get("details"))
        try:
            await asyncio.wait_for(X.temporal.get_workflow_handle(f"case-{s.id}").terminate("sample could not be prepared"), 5)
        except Exception:  # it may not have started, or already ended
            pass
        STORE._cases.pop(s.id, None)
        STORE.events[:] = [x for x in STORE.events if x["case_id"] != s.id]
        X.systems.mailbox.received[:] = [m for m in X.systems.mailbox.received if _letter_case(m) != s.id]


async def _add_missing_samples(first_claim: dict[str, Any]) -> None:
    """add-samples.cmd: the sample cases come next to the cases that are there. Those are not touched."""
    missing = [s for s in X.samples.values() if s.id not in STORE._cases]
    for case_id in [s.id for s in missing] + [SAMPLE_CASE_ID] * (SAMPLE_CASE_ID not in STORE._cases):
        X.started.discard(case_id)
        try:  # left over from an earlier try that stopped in the middle
            await X.temporal.get_workflow_handle(f"case-{case_id}").terminate("the sample case starts new")
        except RPCError:  # the usual case: there is none
            pass
    STORE._cases.setdefault(SAMPLE_CASE_ID, first_claim)
    await asyncio.gather(*(_prepare_or_drop(s) for s in missing))


@asynccontextmanager
async def _temporal(disk: saving.Files | None, continues: bool):
    """Temporal inside this program, or the container at TEMPORAL_ADDRESS."""
    address = os.environ.get("TEMPORAL_ADDRESS")
    if not address:
        async with await WorkflowEnvironment.start_local(dev_server_database_filename=str(disk.workflows) if disk else None, dev_server_extra_args=saving.FAST_FILE if disk else []) as env:
            yield env.client
        return
    for wait in (*[2] * 20, None):  # the container may still be starting
        try:
            client = await Client.connect(address)
            break
        except RuntimeError:
            if wait is None:
                raise
            await asyncio.sleep(wait)
    if not continues:  # the cases start new, so workflows of older data must not go on
        async for old in client.list_workflows('WorkflowType="RecoveryCaseWorkflow" AND ExecutionStatus="Running"'):
            await client.get_workflow_handle(old.id).terminate("the cases start new")
    yield client


def _place_online(document_id: str, content_type: str) -> str:
    """The folder of its claim, also for a paper that was replaced by another one."""
    for case_id, f in STORE._cases.items():
        for d in [*f["documents"], *(r["document"] for r in X.removed.get(case_id, []))]:
            if d["id"] == document_id:
                return blobs.place(f["case"]["claim_id"], d["type"], document_id, content_type)
    return blobs.place("other", "paper", document_id, content_type)


def _settlement_files(a: dict[str, Any]) -> list[tuple[str, bytes]]:
    """Our settlement letter and the agreement, for the folder of the claim."""
    claim, said = STORE._cases[a["case_id"]]["case"]["claim_id"], STORE.proposal(a["proposal_id"])["output"]["letter_text"]
    return [(blobs.place(claim, "settlement_letter", a["proposal_id"], "application/pdf"), agreement.letter_pdf(a["case_id"], said)),
            (blobs.place(claim, "settlement_agreement", a["id"], "application/pdf"), agreement.pdf(a, True))]


async def _copy_papers_online() -> None:
    """In the background, one after the other, so nobody waits for Azure. A paper that Azure did not take is tried again.
    A copy with a name of the first version moves to the folder of its claim. The company guides go first."""
    while X.blobs:
        for g in [g for g in guides.everything() if g.id not in X.guides_online]:
            if not await asyncio.to_thread(X.blobs.keep, f"{guides.ONLINE}/{g.file}", g.data, "text/markdown; charset=utf-8"):
                await asyncio.sleep(blobs.PAUSE)
                break
            X.guides_online.add(g.id)
        for document_id in [i for i in X.files if X.online.get(i, blobs.OLD).startswith(blobs.OLD)]:
            data, kind = X.files.get(document_id, (None, ""))
            if data is None:
                continue
            if not (name := await asyncio.to_thread(X.blobs.send, _place_online(document_id, kind), data, kind, X.online.get(document_id))):
                await asyncio.sleep(blobs.PAUSE)
                break
            X.online[document_id] = name
            _save()
        # After the manager's yes, and once more when the other side has signed: then the same file has both signatures.
        for a in [a for a in X.agreements.values() if a["state"] in ("their_signature", "complete") and a.get("online", {}).get("state") != a["state"]]:
            state, files = a["state"], _settlement_files(a)
            if not all([await asyncio.to_thread(X.blobs.keep, name, data, "application/pdf") for name, data in files]):
                await asyncio.sleep(blobs.PAUSE)
                break
            a["online"] = {"state": state, "names": [name for name, _ in files]}
            _save()
        await asyncio.sleep(5)


async def _database_again(db: database.Database) -> None:
    """When the database did not answer: asks again in the background, so no page waits, and gives it what it missed."""
    while True:
        await asyncio.sleep(5)
        if db.problem and await asyncio.to_thread(db.answers):
            _save()


@asynccontextmanager
async def lifespan(_: FastAPI):
    STORE.__init__()
    STORE._counter = FIRST_ID
    X.__init__()
    disk = None
    if DATA_DIR:
        worker_code = ROOT / "apps/worker/worker"
        disk = saving.Files(DATA_DIR, outside=bool(os.environ.get("TEMPORAL_ADDRESS")), version=saving.code_version(worker_code / "workflow.py", worker_code / "stages.py", Path(team_fixes.__file__)),
                            db=database.Database(url, [u.__dict__ for u in USERS.values()]) if (url := os.environ.get("CASES_DATABASE_URL")) else None)
    continues = bool(disk and disk.prepare())
    first_claim = STORE._cases[SAMPLE_CASE_ID]  # the sample claim of role D
    connectors = create_app(X.records, X.systems)
    X.action_log = connectors.state.log
    waiting = disk.load(STORE, X) if continues else []
    if continues and disk.add and not X.opened and not {s.id for s in sample_cases.all_cases(X.samples_day)} & STORE._cases.keys():
        X.samples_day = date.today()  # the found claims and the samples that are there keep their day
    X.samples = {s.id: s for s in sample_cases.all_cases(X.samples_day)}
    X.model_answers = MODEL_CONNECTED and await asyncio.to_thread(_model_answers)
    if MODEL_CONNECTED and not X.model_answers:
        log.warning("Nothing answers at the address of the AI model. The sample claims still work. New claims need the model.")
    team_fixes.apply()
    STORE.save_proposal, STORE.update_case = _save_full_proposal, _update_case_and_time
    agent_calls.run_agent, rule_inputs.compute = _run_agent_with_case, _compute_with_deal
    set_model_client(ModelForCase())
    activities.CONNECTORS_TRANSPORT = httpx.ASGITransport(app=connectors)
    async with _temporal(disk, continues) as client:
        X.temporal = client
        async with Worker(client, task_queue=X.queue, workflows=[RecoveryCaseWorkflow], activities=activities.ALL, interceptors=[SaveEachStep()]):
            if continues and disk.add:
                await _add_missing_samples(first_claim)
            elif not continues and disk and disk.empty and not disk.add:
                STORE._cases.clear()  # also the sample claim of role D
            elif not continues:
                await asyncio.gather(*(_prepare_or_drop(s) for s in X.samples.values()))
            X.disk, X.ready = disk, True
            _save()
            if disk and disk.add:
                disk.samples_added()
            if SAMPLE_CASE_ID in STORE._cases and SAMPLE_CASE_ID not in X.started:
                await _start_workflow(SAMPLE_CASE_ID)
            for case_id in [c for c, x in X.courts.items() if x["state"] == "sending"]:  # the app stopped in that moment
                await _send_court_notice(case_id)
            for case_id in waiting:
                X.starting[case_id] = asyncio.create_task(_start_after_wait(case_id))
            X.blobs = blobs.Blobs() if disk and blobs.on() else None
            helpers = [asyncio.create_task(_copy_papers_online()), *([asyncio.create_task(_database_again(disk.db))] if disk and disk.db else [])]
            yield
            for task in helpers:
                task.cancel()
            _save()
            X.disk = None  # what happens while everything stops belongs to the next start
            if disk and disk.db:
                disk.db.close()
            for task in X.starting.values():
                task.cancel()


ABOUT_API = """\
Every request that the website makes. All data is invented.

**To try a request here:**
1. Open **Sign in**, then `POST /login/code` with a person, for example `U-1`. The code comes by Gmail.
2. Send the code to `POST /login/code/check`. The answer has a token.
3. Press **Authorize**, paste the token, and press **Authorize** again.

What you do here is real: a decision or a letter counts, just like in the website."""
API_PATH = os.environ.get("API_ROOT_PATH", "")  # in Docker the website shows the API under /api, and the Swagger page must know that
app = FastAPI(title="RecoverAI API", version="1.0", description=ABOUT_API, servers=[{"url": API_PATH or "/"}], docs_url=None, redoc_url=None, lifespan=lifespan)


@app.get("/docs", include_in_schema=False)
async def swagger():
    return get_swagger_ui_html(openapi_url=API_PATH + "/openapi.json", title="RecoverAI API", swagger_favicon_url="/icon.svg" if API_PATH else "/other-side/icon.svg",
                               swagger_ui_parameters={"docExpansion": "none", "defaultModelsExpandDepth": -1, "displayRequestDuration": True})


class SaveChanges:
    """Saves after every POST that worked, before the person gets the answer. Plain ASGI, because the easy way costs time on every request."""

    def __init__(self, app: Any) -> None:
        self.app = app

    async def __call__(self, scope: Any, receive: Any, send: Any) -> None:
        async def answer(message: Any) -> None:
            if message["type"] == "http.response.start" and message["status"] < 400:
                _save()
            await send(message)
        await self.app(scope, receive, answer if scope["type"] == "http" and scope["method"] == "POST" else send)


app.add_middleware(SaveChanges)


def _who(authorization: str) -> str | None:
    """The person behind a request, only for the limits and the log. `signed_in` decides what they may do."""
    token = authorization.removeprefix("Bearer ")
    user_id = login.user_of(token) if LOGIN != "choose" else token.removeprefix("mock-")
    return user_id if user_id in USERS else None


# The one added last is the first to see a request: first CORS, then the guard, then saving.
app.add_middleware(guard.Guard, who=_who)
app.add_middleware(CORSMiddleware, allow_origins=[WEB_URL], allow_methods=["GET", "POST"],
                   allow_headers=["Authorization", "Content-Type"], expose_headers=["X-Request-ID", "Retry-After"])


# ------------------------------------------------------------------ errors, login, helpers

class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str) -> None:
        self.status, self.code, self.message = status, code, message


def _error(status: int, code: str, message: str) -> JSONResponse:
    return JSONResponse({"error": {"code": code, "message": message}}, status_code=status)


@app.exception_handler(ApiError)
async def _api_error(_: Request, e: ApiError) -> JSONResponse:
    return _error(e.status, e.code, e.message)


@app.exception_handler(RequestValidationError)
async def _bad_request(_: Request, e: RequestValidationError) -> JSONResponse:
    where = ", ".join(sorted({str(x["loc"][-1]) for x in e.errors()}))
    return _error(400, "invalid_request", f"Please check: {where}.")


# What each role may do in the whole app. The website shows the same in src/roles.ts. Who approves which decision is role D's rule.
ADMIN_ONLY_SEES = {"me", "logout", "admin", "history", "assistant", "guides"}  # no claims. The assistant looks at the role itself.
COMPLIANCE_POSTS = {"logout", "cheat", "assistant", "notifications"}  # reads everything. The tricks run on a copy.
# All that compliance changes in a case: the settlement. Role D's rule still says no to every other decision.
COMPLIANCE_DECIDES = {"/cases/{case_id}/offers/{offer_id}/choose", "/cases/{case_id}/offers/{offer_id}/refuse", "/proposals/{proposal_id}/sign", "/proposals/{proposal_id}/decision", "/proposals/{proposal_id}/letter-check"}
WHO_MAY = {"/claims/import": {"specialist"}, "/cases/{case_id}/details": {"specialist"}, "/finder": {"specialist", "manager"},
           "/cases/{case_id}/documents/{document_id}/edit": {"specialist"}, "/cases/{case_id}/read-again": {"specialist"}, "/cases/{case_id}/fault-share": {"specialist"},
           "/cases/{case_id}/agreement/decision": {"manager"},
           "/finder/claims": {"specialist", "manager"}, "/finder/{claim_id}/open": {"specialist", "manager"}}


def _role_may(role: str, method: str, route: str) -> bool:
    first = route.split("/")[1]
    if role == "admin":
        return first in ADMIN_ONLY_SEES
    if role == "compliance" and method == "POST":
        return first in COMPLIANCE_POSTS or route in COMPLIANCE_DECIDES
    return role in WHO_MAY.get(route, {role})


# Only for the Authorize button in Swagger. signed_in reads the header itself.
_bearer = HTTPBearer(auto_error=False, description="The token from POST /login/code/check")


async def signed_in(request: Request, authorization: str = Header(""), _: HTTPAuthorizationCredentials | None = Depends(_bearer)) -> User:
    """Mock login: the token is 'mock-<user id>', and anyone on this computer can use it. With a password or a code by Gmail only real tokens work."""
    token = authorization.removeprefix("Bearer ")
    user = USERS.get(login.user_of(token) or "") if LOGIN != "choose" else USERS.get(token.removeprefix("mock-")) if token.startswith("mock-") else None
    if user is None or not authorization.startswith("Bearer "):
        raise ApiError(401, "not_signed_in", "Please sign in again.")
    if user.id in people.removed(X.access):
        raise ApiError(401, "removed", "The admin has removed your access.")
    if not _role_may(user.role, request.method, request.scope["route"].path):
        raise ApiError(403, "not_allowed", f"This is not part of the work of your role ({user.role}). Nothing was changed.")
    return user


def _people() -> list[User]:
    """Everybody who has access now. USERS also has the removed ones, because the history needs their names."""
    gone = people.removed(X.access)
    return [u for u in USERS.values() if u.id not in gone]


def _z(time: str | None) -> str | None:
    return time.replace("+00:00", "Z") if time else time


def _with_time(row: dict[str, Any]) -> dict[str, Any]:
    return {**row, "created_at": _z(row.get("created_at") or X.created.get(row["case_id"], STARTED))}


def _case_file(case_id: str) -> dict[str, Any]:
    try:
        return STORE.case_file(case_id)
    except KeyError:
        raise ApiError(404, "not_found", "This case does not exist.") from None


CASE_FIELDS = ("id", "claim_id", "stage", "owner_id", "limitation_date", "third_party_fault_pct", "recoverable_minor",
               "expected_net_minor", "recovered_minor", "currency", "stop_reason")


def _case(case_file: dict[str, Any]) -> dict[str, Any]:
    case = case_file["case"]
    return {**{k: case.get(k) for k in CASE_FIELDS}, "created_at": _z(X.created.get(case["id"], STARTED))}


def _page(items: list[Any]) -> dict[str, Any]:
    return {"items": items, "next_cursor": None}


def _find_proposal(proposal_id: str) -> dict[str, Any]:
    try:
        return STORE.proposal(proposal_id)
    except KeyError:
        raise ApiError(404, "not_found", "This suggestion does not exist.") from None


# ------------------------------------------------------------------ contract endpoints

class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ClaimImport(Strict):
    id: str = Field(pattern=r"^CL-\S+$", max_length=60)
    loss_type: Literal["motor_damage"]
    loss_date: date
    jurisdiction: str = Field(min_length=1, max_length=40)
    paid_minor: int = Field(ge=0, strict=True)
    deductible_minor: int = Field(ge=0, strict=True)
    salvage_minor: int = Field(ge=0, strict=True)
    currency: Literal["INR"]


class DecisionRequest(Strict):
    decision: Literal["approve", "change", "reject"]
    reason: str
    changed_output: dict[str, Any] | None


class SignIn(Strict):
    email: str = Field(max_length=200)
    password: str = Field(max_length=200)


def _microsoft_on() -> bool:
    return LOGIN != "choose" and entra.ready()


@app.get("/login")  # PROPOSED by role A, like the two below
async def login_mode():
    return {"mode": LOGIN, "microsoft": _microsoft_on(), "removed": [] if LOGIN == "password" else sorted(people.removed(X.access))}


@app.post("/login", status_code=201)
async def sign_in(body: SignIn):
    if LOGIN != "password":
        raise ApiError(409, "conflict", "Password sign-in is off.")
    user = next((u for u in _people() if u.email == body.email.strip().lower()), None)
    try:
        token = await asyncio.to_thread(login.sign_in, body.email, body.password, user.id if user else None)
    except login.TooManyTries:
        raise ApiError(429, "too_many_tries", "Too many wrong passwords. Try again in five minutes.") from None
    if not token:
        raise ApiError(401, "not_signed_in", "The email or the password is wrong.")
    return {"token": token}


class CodeAsk(Strict):
    user_id: str = Field(max_length=20)


class CodeCheck(Strict):
    ticket: str = Field(max_length=100)
    code: str = Field(pattern=r"^\s*\d{3}\s?\d{3}\s*$")


def _code_on() -> None:
    if LOGIN != "code":
        raise ApiError(409, "conflict", "Sign-in with a code is off.")


@app.post("/login/code", status_code=201)
async def send_code(body: CodeAsk):
    """Authentication, step 1: a code goes to the mailbox. The browser gets only a ticket, which is worth nothing without the code."""
    _code_on()
    user = next((u for u in _people() if u.id == body.user_id), None)
    if user is None:
        raise ApiError(404, "not_found", "This person cannot sign in.")
    try:
        ticket, code = mail_code.new(user.id)
        try:
            await asyncio.to_thread(mail_code.send, user.name, user.role, code)
        except mail_code.No:
            mail_code.forget(ticket)
            raise
    except mail_code.No as e:
        raise ApiError(e.status, e.code, e.message) from None
    guard.write("code_sent", user=user.id)
    return {"ticket": ticket, "sent_to": mail_code.masked(), "minutes": mail_code.CODE_SECONDS // 60, "again_seconds": mail_code.AGAIN_SECONDS}


@app.post("/login/code/check", status_code=201)
async def check_code(body: CodeCheck):
    """Authentication, step 2: the right code gives a token. What this person may do is still decided by the role."""
    _code_on()
    try:
        user_id = mail_code.check(body.ticket, re.sub(r"\s", "", body.code))
    except mail_code.No as e:
        guard.write("code_refused", why=e.code)
        raise ApiError(e.status, e.code, e.message) from None
    if user_id not in {u.id for u in _people()}:  # removed in the meantime
        raise ApiError(401, "removed", "The admin has removed your access.")
    guard.write("signed_in", user=user_id)
    return {"token": login.give_token(user_id)}


class MicrosoftToken(Strict):
    ticket: str = Field(max_length=100)
    id_token: str = Field(max_length=20_000)


class MicrosoftPerson(Strict):
    proof: str = Field(max_length=100)
    user_id: str = Field(max_length=20)


@app.post("/login/microsoft/start", status_code=201)
async def microsoft_start():
    """Sign in with Microsoft, step 1: what the browser needs to open Microsoft's page. Nothing here is a secret."""
    try:
        if not _microsoft_on():
            raise entra.No(409, "conflict", "Sign-in with Microsoft is off.")
        return {**entra.start(), "back_to": WEB_URL}
    except entra.No as e:
        raise ApiError(e.status, e.code, e.message) from None


@app.post("/login/microsoft", status_code=201)
async def microsoft_check(body: MicrosoftToken):
    """Step 2, authentication: the token from Microsoft is checked. The answer says who can be chosen."""
    try:
        if not _microsoft_on():
            raise entra.No(409, "conflict", "Sign-in with Microsoft is off.")
        seen = await asyncio.to_thread(entra.check, body.ticket, body.id_token, {u.role for u in USERS.values()})
    except entra.No as e:
        guard.write("microsoft_refused", why=e.code)
        raise ApiError(e.status, e.code, e.message) from None
    return {"proof": seen["pass"], "name": seen["name"], "people": [u.id for u in _people() if seen["roles"] is None or u.role in seen["roles"]]}


@app.post("/login/microsoft/person", status_code=201)
async def microsoft_person(body: MicrosoftPerson):
    """Step 3: the person is chosen, and gets a token. What this person may do is still decided by the role."""
    user = next((u for u in _people() if u.id == body.user_id), None)
    try:
        if not _microsoft_on():
            raise entra.No(409, "conflict", "Sign-in with Microsoft is off.")
        entra.choose(body.proof, user.role if user else "")
    except entra.No as e:
        guard.write("microsoft_refused", why=e.code)
        raise ApiError(e.status, e.code, e.message) from None
    if user is None:
        raise ApiError(404, "not_found", "This person cannot sign in.")
    guard.write("signed_in", user=user.id, way="microsoft")
    return {"token": login.give_token(user.id)}


@app.post("/logout", status_code=204)
async def sign_out(authorization: str = Header("")):
    token = authorization.removeprefix("Bearer ")
    if who := login.user_of(token) if LOGIN != "choose" else token.removeprefix("mock-"):
        chat_graph.forget(who)
    login.sign_out(token)
    return Response(status_code=204)


@app.get("/me")
async def me(user: User = Depends(signed_in)):
    return {"id": user.id, "email": user.email, "name": user.name, "role": user.role,
            "authority_limit_minor": user.authority_limit_minor, "created_at": _z(STARTED)}


@app.get("/cases")
async def list_cases(_: User = Depends(signed_in)):
    # Q-O10 is open: finished cases last. Before that the highest expected net first, then the nearest time limit; unknown last.
    cases = [_case(STORE.case_file(c)) for c in list(STORE._cases)]
    cases.sort(key=lambda c: (c["stage"] not in OPEN_STAGES, c["expected_net_minor"] is None, -(c["expected_net_minor"] or 0), c["limitation_date"] or "9999"))
    return _page(cases)


@app.get("/cases/{case_id}")
async def get_case(case_id: str, _: User = Depends(signed_in)):
    cf = _case_file(case_id)
    return {**_case(cf), "parties": [_with_time(p) for p in cf["parties"]], "facts": [_with_time(f) for f in cf["facts"]],
            "demands": [{**d, "sent_at": _z(d["sent_at"]), "created_at": _z(d["sent_at"])} for d in cf["demands"]],
            "payments": [_with_time(p) for p in cf["payments"]]}


@app.get("/cases/{case_id}/events")
async def list_events(case_id: str, _: User = Depends(signed_in)):
    _case_file(case_id)
    return _page([_with_time(e) for e in reversed(STORE.events) if e["case_id"] == case_id])


def _proposal_row(p: dict[str, Any]) -> dict[str, Any]:
    # Q-O6 is open: `output` is the full AgentOutput, with the approved proposal inside it.
    return {k: p[k] for k in ("id", "case_id", "agent", "decision_type", "versions", "status")} | {"output": {**X.outputs[p["id"]], "proposal": p["output"]}, "created_at": _z(p["created_at"])}


@app.get("/cases/{case_id}/proposals")
async def list_proposals(case_id: str, _: User = Depends(signed_in)):
    return _page([_proposal_row(p) for p in _case_file(case_id)["proposals"]])


# The rest of this part is PROPOSED by role A, not in contract 1.0. The fields are in src/api/types.ts.

@app.get("/cases/{case_id}/valuation")
async def valuation(case_id: str, _: User = Depends(signed_in)):
    """How the paid amount becomes the expected net. Every total comes from packages/rules; a change is the difference between two of them."""
    case_file = _case_file(case_id)
    claim, case, rules = case_file["claim"], case_file["case"], rule_inputs.compute(case_file)
    amounts = claim["paid_minor"], claim["deductible_minor"], claim["salvage_minor"]
    lines: list[dict[str, Any]] = []

    def total(key: str, amount: int) -> None:
        lines.append({"key": key, "kind": "total", "amount_minor": amount, "from_minor": 0, "to_minor": amount})

    def change(key: str, amount: int) -> None:
        start = lines[-1]["to_minor"]
        lines.append({"key": key, "kind": "change", "amount_minor": amount, "from_minor": start, "to_minor": start + amount})

    loss = recoverable(*amounts, 100, 0)
    total("paid", claim["paid_minor"])
    change("deductible", claim["deductible_minor"])
    change("salvage", -claim["salvage_minor"])
    total("loss", loss)
    fault, probability = rules.get("third_party_fault_pct"), None
    if fault is not None:
        change("our_share", recoverable(*amounts, fault, 0) - loss)
        if case["recovered_minor"]:
            change("recovered", -case["recovered_minor"])
        still_open = rules["recoverable_minor"]
        if case_id in X.deals:
            change("given_up", still_open - lines[-1]["to_minor"])
        total("recoverable", still_open)
        if case["stage"] != "closed" and "expected_net_minor" in rules:  # a closed case expects nothing more
            probability = rules["probability_pct"]
            change("chance", percent_of(still_open, probability) - still_open)
            change("remaining_cost", -rules["remaining_cost_minor"])
            total("expected_net", rules["expected_net_minor"])
    return {"case_id": case_id, "currency": "INR", "fault_pct": fault, "probability_pct": probability, "lines": lines}


@app.get("/cases/{case_id}/activity")
async def activity(case_id: str, _: User = Depends(signed_in)):
    _case_file(case_id)
    running = X.running.get(case_id)
    return {"running": {**running, "started_at": _z(running["started_at"])} if running else None,
            "runs": [{**{k: v for k, v in r.items() if k not in ("about", "lowered")}, "started_at": _z(r["started_at"]), "finished_at": _z(r["finished_at"])} for r in X.runs.get(case_id, [])],
            "earlier": [_proposal_row(STORE.proposal(p)) for p in [*X.earlier.get(case_id, {}).get("proposals", []), *(p["id"] for p in STORE._proposals.values() if p["case_id"] == case_id and p["decision_type"] == "legal_action")]]}


def _reply_words(case_id: str) -> str | None:
    """What the other side wrote in the letter that our open answer belongs to."""
    case_file = STORE.case_file(case_id)
    p = next((x for x in case_file["proposals"] if x["status"] == "pending" and x["agent"] == "negotiation" and x["output"]["kind"] != "demand"), None)
    letter = p and _answered_letter(case_file, p)
    return next((" ".join(q["text"] for q in d["pages"]).strip() for d in case_file["documents"] if d["id"] == letter), None)


def _court(case_id: str) -> dict[str, Any] | None:
    """The newest wish to go to court, and whose approval is still missing."""
    if not (c := X.courts.get(case_id)):
        return None
    yes = court.approved_by(X.records.approvals_for_proposal(c["proposal_id"]), USERS)
    return {**c, "approved": yes, "waits_for": [r for r in court.NEEDS if r not in yes] if c["state"] == "asked" else []}


def _with_court(f: dict[str, Any]) -> dict[str, Any]:
    """The waiting court decision beside the others. It is no suggestion of an agent, so the case itself does not have it in its list."""
    c = _court(f["case"]["id"])
    if c and c["state"] == "asked" and f["case"]["stage"] in OPEN_STAGES:
        f["proposals"].append({**STORE.proposal(c["proposal_id"]), "roles": c["waits_for"]})
    if (a := _agreement(f["case"]["id"])) and a["state"] == "manager":  # signed, so it waits for the manager and not for compliance
        next(p for p in f["proposals"] if p["id"] == a["proposal_id"]).update(roles=["manager"], role_is_enough=True)
    return f


def _agreement(case_id: str) -> dict[str, Any] | None:
    """The newest settlement agreement. A signed one ends when its letter was withdrawn, for example because the case goes to court."""
    a = X.agreements.get(case_id)
    if a and a["state"] == "manager" and STORE.proposal(a["proposal_id"])["status"] != "pending":
        a["state"] = "cancelled"
    return a if a and (a["state"] in ("manager", "their_signature", "complete") or (a["state"] == "rejected" and _offer(case_id, "open"))) else None


def _next_step(case_id: str, case_file: dict[str, Any], user: User) -> dict[str, Any] | None:
    if case_id in X.running or case_id in X.again:
        return None
    return next_step.next_step(user, _people(), case_file, X.outputs, [e for e in STORE.events if e["case_id"] == case_id], _open_offer(case_id), _reply_words(case_id), _court(case_id), _agreement(case_id))


@app.get("/cases/{case_id}/next")
async def what_is_next(case_id: str, user: User = Depends(signed_in)):
    return {"step": _next_step(case_id, _case_file(case_id), user)}


async def _notices(user: User) -> list[dict[str, Any]]:
    rows = []
    for c in list(STORE._cases):
        f = STORE.case_file(c)
        small = {"case": {k: f["case"].get(k) for k in ("id", "owner_id", "stage", "recovered_minor")}, "proposals": [{k: p[k] for k in ("id", "status", "created_at")} for p in _with_court(copy.deepcopy(f))["proposals"]]}
        rows.append({"file": small, "name": next((p["name"] for p in f["parties"] if p["role"] == "third_party"), None), "step": _next_step(c, f, user),
                     "limit": rule_inputs.compute(f)["limitation_date"] if f["case"]["stage"] in OPEN_STAGES else None, "closed_at": X.closed.get(c)})
    read, now = X.read.get(user.id, []), datetime.now(UTC)
    return await remote.helper("notifications", "/build", {"user_id": user.id, "rows": rows, "read": read, "now": now}, lambda: notices.build(user, rows, read, now))


@app.get("/notifications")
async def my_notices(user: User = Depends(signed_in)):
    """What this person should know now. PROPOSED by role A."""
    found = await _notices(user)
    return {"items": found, "new": sum(not n["read"] for n in found)}


class NoticesRead(Strict):
    ids: list[str] = Field(max_length=500)


@app.post("/notifications/read")
async def notices_read(body: NoticesRead, user: User = Depends(signed_in)):
    now_there = {n["id"]: n["read"] for n in await _notices(user)}  # ids that are gone are forgotten, so the list cannot grow forever
    X.read[user.id] = sorted(i for i, read in now_there.items() if read or i in body.ids)
    _save()
    return await my_notices(user)


async def _insights(case_id: str, user: User) -> dict[str, Any]:
    _case_file(case_id)
    return _score_case(case_id)


@app.get("/cases/{case_id}/insights")
async def case_insights(case_id: str, user: User = Depends(signed_in)):
    """How well the documents support the answers, and what a person should look at."""
    return await _insights(case_id, user)


@app.get("/insights")
async def all_insights(user: User = Depends(signed_in)):
    """The score of every case, for the queue."""
    rows = [await _insights(c, user) for c in list(STORE._cases)]
    return _page([{"case_id": r["case_id"], "score": c["score"] if (c := r["confidence"]) else None, "level": c["level"] if c else None, "cautions": [x["title"] for x in r["cautions"]]} for r in rows])


DECISION_TITLES = {"eligibility_unclear": "Can we recover", "fault_split": "Fault split", "write_off": "Write-off", "demand_issue": "Demand letter",
                   "reply_issue": "Reply", "settlement": "Settlement", "legal_action": "Legal action", "payment_mismatch": "Payment"}


@app.get("/cases/{case_id}/report")
async def case_report(case_id: str, user: User = Depends(signed_in)):
    try:
        import report  # needs fpdf2, which an older .venv does not have yet
    except ModuleNotFoundError:
        raise ApiError(503, "not_ready", "The report needs one more package. Close the app and start it again with start-local.cmd.") from None
    events = list(reversed((await list_events(case_id, user))["items"]))
    parts = {"case": await get_case(case_id, user), "insights": await _insights(case_id, user), "proposals": (await list_proposals(case_id, user))["items"],
             "valuation": await valuation(case_id, user), "extras": await extras(case_id, user), "events": events, "documents": _case_file(case_id)["documents"],
             "people": {u.id: f"{u.name}, {u.role}" for u in USERS.values()}, "decisions": DECISION_TITLES, "now": datetime.now(UTC)}
    pdf = await remote.helper("letters", "/report", parts, lambda: report.build(**parts))
    return Response(pdf, media_type="application/pdf", headers={"Content-Disposition": f'attachment; filename="RecoverAI-report-{case_id}.pdf"'})


@app.post("/claims/import", status_code=201)
async def import_claim(body: ClaimImport, user: User = Depends(signed_in)):
    if any(c["claim"]["id"] == body.id for c in STORE._cases.values()):
        raise ApiError(409, "conflict", f"Claim {body.id} already has a case.")
    if body.salvage_minor > body.paid_minor + body.deductible_minor:
        raise ApiError(400, "invalid_request", "Salvage cannot be more than the paid amount plus the deductible.")
    if body.loss_date > date.today():
        raise ApiError(400, "invalid_request", "The date of loss is in the future.")
    case_id = STORE._next("C")
    X.created[case_id] = datetime.now(UTC).isoformat()
    STORE._cases[case_id] = {
        "claim": body.model_dump(mode="json"),
        "case": {"id": case_id, "claim_id": body.id, "stage": "detect", "owner_id": user.id, "limitation_date": None,
                 "third_party_fault_pct": None, "recoverable_minor": None, "expected_net_minor": None, "recovered_minor": 0,
                 "currency": "INR", "stop_reason": None,
                 # OPEN (D question 3): nobody provides these yet. Testing values, same as the sample claim.
                 "probability_pct": 60, "remaining_cost_minor": 800000},
        "parties": [], "documents": [], "facts": [], "proposals": [], "demands": [], "offers": [], "payments": []}
    STORE.add_event(case_id, user.id, "claim_imported", {"claim_id": body.id})
    # The workflow starts with the first document: with none, the Find agent would stop the case at once.
    return _case(STORE.case_file(case_id))


class ClaimDetails(Strict):
    """PROPOSED by role A (Q-O1): what the contract's import cannot carry."""
    third_party_name: str = Field("", max_length=120)
    third_party_insurer: str = Field("", max_length=120)
    third_party_policy_no: str = Field("", max_length=60)
    third_party_contact: str = Field("", max_length=120)
    same_company: bool = False
    injury: Literal["yes", "no", "not_known"] = "not_known"


@app.post("/cases/{case_id}/details", status_code=201)
async def add_details(case_id: str, body: ClaimDetails, user: User = Depends(signed_in)):
    _case_file(case_id)
    if case_id in X.started or case_id in X.starting or case_id in X.details:
        raise ApiError(409, "conflict", "These details can only be added once, before the agents start.")
    insurer, contact = body.third_party_insurer.strip() or None, body.third_party_contact.strip() or None
    X.details[case_id] = {"same_company": body.same_company, "injury": body.injury, "insurer": insurer, "contact": contact, "policy_no": body.third_party_policy_no.strip() or None}
    if name := body.third_party_name.strip():
        STORE._cases[case_id]["parties"].append({"id": STORE._next("PT"), "case_id": case_id, "role": "third_party", "name": name,
                                                 "insurer": insurer, "contact": contact})
    STORE.add_event(case_id, user.id, "details_added", {"other_side": name, "same_company": "yes" if body.same_company else "no", "injury": body.injury})
    return {"case_id": case_id, **X.details[case_id]}


_PAGE_LINE = re.compile(r"^\W*page\s+(\d+)\s+of\s+(\d+)\b.*$", re.IGNORECASE | re.MULTILINE)


def _with_real_pages(data: bytes) -> bytes:
    """A text file that says "=== Page 2 of 3 ===" gets a real page there. Otherwise the agents name a page that does not exist."""
    text = data.decode("utf-8", errors="replace")
    marks = list(_PAGE_LINE.finditer(text))
    if "\f" in text or len(marks) < 2 or [int(m[1]) for m in marks] != list(range(1, len(marks) + 1)) or {int(m[2]) for m in marks} != {len(marks)}:
        return data
    for m in reversed(marks[1:]):
        text = text[:m.start()] + "\f" + text[m.start():]
    return text.encode()


def _new_document(case_id: str, data: bytes, content_type: str, doc_type: str, reader: Any = None) -> dict[str, Any]:
    """Reads a file and keeps it. It is not on the case yet."""
    doc_id = STORE._next("D")
    if content_type == "text/plain":
        data = _with_real_pages(data)
    try:
        pages = (reader or remote.read_here)(doc_id, data, content_type)
    except (UnsupportedDocumentType, OcrNotAvailable) as e:
        raise ApiError(400, "invalid_request", str(e)) from None
    except Exception:  # a broken or fake file
        raise ApiError(400, "invalid_request", "This file could not be read.") from None
    X.files[doc_id] = (data, content_type)
    return {"id": doc_id, "case_id": case_id, "storage_key": f"local/{case_id}/{doc_id}", "type": doc_type, "checksum": checksum(data), "pages": pages}


def _add_document(case_id: str, data: bytes, content_type: str, doc_type: str, actor: str, reader: Any = None) -> dict[str, Any]:
    row = _new_document(case_id, data, content_type, doc_type, reader)
    STORE.add_document(case_id, row)
    STORE.add_event(case_id, actor, "document_added", {"document_id": row["id"], "type": doc_type})
    return {k: v for k, v in row.items() if k != "pages"}


@app.post("/cases/{case_id}/documents", status_code=201)
async def add_document(case_id: str, file: UploadFile = File(), type: str = Form(min_length=1, max_length=60), user: User = Depends(signed_in)):
    _case_file(case_id)
    data = await file.read(MAX_FILE_BYTES + 1)
    if len(data) > MAX_FILE_BYTES:
        raise ApiError(400, "invalid_request", "The file is larger than 10 MB.")
    # Reading a scan can take a few seconds, so it runs outside the main loop.
    X.reading[case_id] = X.reading.get(case_id, 0) + 1
    try:
        row = await asyncio.to_thread(_add_document, case_id, data, (file.content_type or "").split(";")[0].lower(), type, user.id, remote.read_pages)
    finally:
        X.reading[case_id] -= 1
    if case_id not in X.started:
        _wait_for_papers(case_id)
    elif STORE.case_file(case_id)["case"]["stage"] not in ("closed", "stopped"):
        # The contract has no "document added" signal. Any signal wakes a case that is on hold,
        # so this sends a decision for a proposal that does not exist. Change request for role D.
        await _signal(case_id, "decision_recorded", {"proposal_id": "none", "approval_id": "none", "decision": "none"})
    return _with_time(row)


@app.get("/documents/{document_id}/content")
async def document_content(document_id: str, _: User = Depends(signed_in)):
    headers = {"X-Content-Type-Options": "nosniff"}
    if document_id in X.files:
        data, content_type = X.files[document_id]
        return Response(data, media_type=content_type, headers=headers)
    for cf in STORE._cases.values():  # sample documents exist only as page text
        for d in cf["documents"]:
            if d["id"] == document_id:
                return Response("\f".join(p["text"] for p in d["pages"]), media_type="text/plain", headers=headers)
    for old in (r for rows in X.removed.values() for r in rows if r["document"]["id"] == document_id):
        return Response("\f".join(p["text"] for p in old["document"]["pages"]), media_type="text/plain", headers=headers)
    raise ApiError(404, "not_found", "This document does not exist.")


# ------------------------------------------------------------------ a wrong paper (PROPOSED by role A, see paper_edits.py)

def _agents_rest(case_id: str) -> bool:
    """True if no agent works and none is about to start, so the papers can change now."""
    if case_id in X.running or case_id in X.again:
        return False
    if case_id not in X.started:
        return case_id in X.starting
    case_file = STORE.case_file(case_id)
    p = next(iter(reversed(case_file["proposals"])), None)
    return case_file["case"]["stage"] == "stopped" or bool(p) and (p["status"] == "pending" or X.outputs[p["id"]]["status"] == "blocked" or p["status"] == "rejected")


def _paper_to_edit(case_id: str, document_id: str, reason: str) -> dict[str, Any]:
    """The paper, if it can be changed now. Asked again after every wait, because the case may have moved on."""
    case_file = _case_file(case_id)
    paper = next((d for d in case_file["documents"] if d["id"] == document_id), None)
    if not paper:
        raise ApiError(404, "not_found", "This paper is not on the case any more.")
    if why := paper_edits.lock(case_file):
        raise ApiError(409, "conflict", why)
    if not _agents_rest(case_id):
        raise ApiError(409, "conflict", paper_edits.BUSY)
    if not reason.strip() and paper_edits.read_by(document_id, X.runs.get(case_id, [])):
        raise ApiError(400, "invalid_request", "The agents have already read this paper, so write why you change it.")
    return paper


@app.post("/cases/{case_id}/documents/{document_id}/edit")
async def edit_document(case_id: str, document_id: str, action: Literal["type", "replace", "remove"] = Form(), type: str = Form("", max_length=60),
                        reason: str = Form("", max_length=500), file: UploadFile | None = File(None), user: User = Depends(signed_in)):
    """Another type, another file, or off the case. The old file is kept, and the history says who changed it and why."""
    old, new = _paper_to_edit(case_id, document_id, reason), None
    kind = type.strip().lower().replace(" ", "_") or old["type"]
    if action == "type" and kind == old["type"]:
        raise ApiError(400, "invalid_request", "Choose another type first.")
    if action == "replace":
        if file is None:
            raise ApiError(400, "invalid_request", "Choose the right file first.")
        data = await file.read(MAX_FILE_BYTES + 1)
        if len(data) > MAX_FILE_BYTES:
            raise ApiError(400, "invalid_request", "The file is larger than 10 MB.")
        if checksum(data) == old["checksum"]:
            raise ApiError(400, "invalid_request", "This is the same file again.")
        X.reading[case_id] = X.reading.get(case_id, 0) + 1
        try:
            new = await asyncio.to_thread(_new_document, case_id, data, (file.content_type or "").split(";")[0].lower(), kind, remote.read_pages)
        finally:
            X.reading[case_id] -= 1
        try:
            _paper_to_edit(case_id, document_id, reason)
        except ApiError:
            X.files.pop(new["id"], None)
            raise
    # No `await` from here on, so nothing else can change the case in between.
    now, case = datetime.now(UTC).isoformat(), STORE._cases[case_id]
    at = next(i for i, d in enumerate(case["documents"]) if d["id"] == document_id)
    if action == "type":
        case["documents"][at]["type"] = kind
    else:
        case["documents"][at:at + 1] = [new] if new else []
        case["facts"] = [f for f in case["facts"] if f["document_id"] != document_id]  # a letter may not use them any more
        X.removed.setdefault(case_id, []).append({"document": old, "by": user.id, "at": now, "reason": reason.strip(), "new_id": new and new["id"]})
    change = {"document_id": document_id, "action": action, "type": old["type"], "new_type": kind if action != "remove" else None, "new_id": new and new["id"], "reason": reason.strip()}
    X.edits.setdefault(case_id, []).append({**change, "at": now, "by": user.id, "read_by": paper_edits.read_by(document_id, X.runs.get(case_id, []))})
    for p in case["proposals"]:
        X.warnings.pop(p["id"], None)  # what they may say against our letter came from the old papers
    STORE.add_event(case_id, user.id, "document_changed", change)
    if case_id not in X.started:
        _wait_for_papers(case_id)
    return {"case_id": case_id, "document_id": new["id"] if new else document_id if action == "type" else None}


def _why_not_again(case_id: str) -> str | None:
    """Why the agents cannot start again from the first step. None if they can."""
    case_file = STORE.case_file(case_id)
    if why := paper_edits.lock(case_file):
        return why
    if _prepared_only(case_id) or not MODEL_CONNECTED:
        return "The answers of this sample case were written in advance, so the agents cannot read a new paper here. Try it with a new claim." if _sample(case_id) or case_id == SAMPLE_CASE_ID \
            else "No AI model is connected, so the agents cannot read the papers now."
    if not case_file["documents"]:
        return "There is no paper left on this case. Add the right one first."
    return None


async def _model_works() -> None:
    """One very small question. Without it, a wrong key would throw away the answers that are there and bring no new ones."""
    try:
        await ConnectedModel().complete_json("paper-check", "Answer with JSON only.", 'Answer with {"ok": true}.')
    except ModelError as e:
        raise ApiError(503, "no_model", f"The AI model does not answer, so nothing was changed. {e}") from None


@app.post("/cases/{case_id}/read-again", status_code=202)
async def read_again(case_id: str, user: User = Depends(signed_in)):
    """After a wrong paper was corrected: all agents start again from the first step, also if the wrong paper stopped the case."""
    def ready() -> None:
        _case_file(case_id)
        if why := _why_not_again(case_id):
            raise ApiError(409, "conflict", why)
        if case_id not in X.started or not paper_edits.outdated(X.edits.get(case_id, []), X.runs.get(case_id, [])):
            raise ApiError(409, "conflict", "The agents have already read the papers as they are now.")
        if not _agents_rest(case_id):
            raise ApiError(409, "conflict", paper_edits.BUSY)

    ready()
    await _model_works()
    ready()
    # No `await` until the case is saved. The old answers stay in the history, but no longer count.
    case, before = STORE._cases[case_id], X.earlier.setdefault(case_id, {"proposals": [], "runs": []})
    for p in case["proposals"]:
        if p["status"] == "pending":
            STORE._proposals[p["id"]]["status"] = "not_required"
        before["proposals"].append(p["id"])
    before["runs"] += X.runs.pop(case_id, [])
    found = {p["output"].get("third_party_name") for p in case["proposals"] if p["agent"] == "detection"}
    typed = any(e["case_id"] == case_id and e["action"] == "details_added" and e["details"].get("other_side") for e in STORE.events)
    if not typed and not _sample(case_id) and case_id != SAMPLE_CASE_ID:  # the Find agent read this name in the old papers
        case["parties"] = [p for p in case["parties"] if p["role"] != "third_party" or p["name"] not in found]
    approved = {(e["document_id"], e["page"], e["fact"]) for p in case["proposals"] for e in p["evidence"]}
    case["facts"] = [f for f in case["facts"] if (f["document_id"], f["page"], f["value"]) not in approved]
    case["proposals"] = []
    _update_case(case_id, stage="detect", stop_reason=None, third_party_fault_pct=None, recoverable_minor=None, expected_net_minor=None)
    X.closed.pop(case_id, None)
    X.started.discard(case_id)
    STORE.add_event(case_id, user.id, "agents_started_over", {})
    _wait_for_papers(case_id)
    _save()
    try:
        await X.temporal.get_workflow_handle(f"case-{case_id}").terminate("The papers were corrected, so the agents start again.")
    except RPCError as e:
        if e.status != RPCStatusCode.NOT_FOUND:  # not found: a stopped case has no workflow any more
            raise
    return {"case_id": case_id, "starts_in_seconds": START_WAIT_SECONDS}


EDITABLE = {"liability": "third_party_fault_pct", "negotiation": "letter_text"}


@app.post("/proposals/{proposal_id}/decision", status_code=201)
async def record_decision(proposal_id: str, body: DecisionRequest, user: User = Depends(signed_in)):
    # No `await` before the decision is stored, so two clicks cannot both be accepted.
    p = _find_proposal(proposal_id)
    if p["status"] != "pending":
        raise ApiError(409, "conflict", "A decision was already recorded for this suggestion.")
    if p["decision_type"] == "legal_action":
        return await _decide_court(p, body, user)
    if p["decision_type"] == "settlement" and (a := _agreement(p["case_id"])) and a["state"] == "manager":
        raise ApiError(409, "conflict", "The agreement is signed. It waits for the manager now.")
    if p["decision_type"] == "settlement" and body.decision != "reject" and may_approve(user.role, user.authority_limit_minor, "settlement", p["output"]["amount_minor"]):
        raise ApiError(409, "signature_needed", "A settlement needs your signature. Sign the settlement agreement to approve it.")
    _check_decision(p, body, user)
    if p["decision_type"] == "reply_issue" and _open_offer(p["case_id"]):
        raise ApiError(409, "conflict", "Compliance decides about their offer first. After that you can decide about this letter.")
    return await _store_decision(p, body, user)


def _check_decision(p: dict[str, Any], body: DecisionRequest, user: User) -> dict[str, Any]:
    """May this person decide this, and is it complete? Gives back the version that is decided. It stores nothing."""
    proposal_id, payload = p["id"], p["output"]
    letter = p["agent"] == "negotiation" and body.decision != "reject"
    if letter and X.courts.get(p["case_id"], {}).get("state") in ("sending", "sent"):
        raise ApiError(409, "conflict", "This case is in court, so no other letter goes out. You can reject this one.")
    conflicts = X.outputs[proposal_id]["conflicts"]
    if not may_approve(user.role, user.authority_limit_minor, p["decision_type"], payload.get("amount_minor", 0)):
        raise ApiError(403, "not_allowed", f"Your role ({user.role}) cannot decide this. Nothing was changed.")
    if not body.reason.strip() and cautions.needs_reason({"decision_type": p["decision_type"], "conflicts": conflicts}, _cautions(p["case_id"]), cautions.legal_settled(STORE.case_file(p["case_id"])["proposals"])):
        raise ApiError(400, "invalid_request", "There is a serious warning on this case, so write a reason first.")
    if body.decision == "change":
        new, field = body.changed_output, EDITABLE.get(p["agent"])
        if new is None:
            raise ApiError(400, "invalid_request", "The changed version is missing.")
        same = field and set(new) == set(payload) and all(new[k] == payload[k] for k in payload if k != field)
        value = new.get(field) if same else None
        ok = (type(value) is int and 0 <= value <= 100) if field == "third_party_fault_pct" else (isinstance(value, str) and value.strip())
        if not ok:
            raise ApiError(400, "invalid_request", "Only the fault share or the letter text can be changed.")
        payload = new
    if p["decision_type"] == "fault_split" and body.decision != "reject" and not body.reason.strip():
        limit = _score_case(p["case_id"])["fault_limit"]
        if limit and payload["third_party_fault_pct"] > limit["pct"]:
            raise ApiError(400, "invalid_request", f"The confidence is {limit['score']} of 100, which supports {limit['pct']}% at most. Write why you approve {payload['third_party_fault_pct']}%.")
    if letter and (wrong := [i for i in _letter_items(p, payload["letter_text"]) if i["level"] == "must"]):
        raise ApiError(400, "letter_not_ready", f"The letter is not ready. {wrong[0]['title']}" + (f": “{wrong[0]['quote']}”." if wrong[0]["quote"] else ".") + (f" And {len(wrong) - 1} more." if len(wrong) > 1 else ""))
    return payload


async def _store_decision(p: dict[str, Any], body: DecisionRequest, user: User) -> dict[str, Any]:
    """After _check_decision, and without an `await` in between."""
    proposal_id, payload = p["id"], body.changed_output if body.decision == "change" else p["output"]
    case_id, now = p["case_id"], datetime.now(UTC)
    STORE.record_decision(proposal_id, body.decision, body.changed_output if body.decision == "change" else None)
    for fact in STORE._cases[case_id]["facts"]:
        fact.setdefault("created_at", now.isoformat())
    approval = Approval(STORE._next("A"), proposal_id, user.id, body.decision, body.reason, payload_hash(payload), now + timedelta(days=APPROVAL_DAYS))
    X.records.approvals[approval.id] = approval
    X.records.proposals[proposal_id] = Proposal(proposal_id, case_id, p["agent"], p["decision_type"], payload, STORE.proposal(proposal_id)["status"])
    if body.decision != "reject":
        if p["decision_type"] == "fault_split":
            STORE.update_case(case_id, third_party_fault_pct=payload["third_party_fault_pct"])
        elif p["decision_type"] == "settlement" and (offer := _offer(case_id, "chosen")):
            offer["status"] = "accepted"
            X.deals[case_id] = {"offer_id": offer["id"], "amount_minor": payload["amount_minor"],
                                "recovered_before_minor": STORE.case_file(case_id)["case"]["recovered_minor"]}
            rules = rule_inputs.compute(STORE.case_file(case_id))
            _update_case(case_id, recoverable_minor=rules["recoverable_minor"], expected_net_minor=rules.get("expected_net_minor"))
        elif p["decision_type"] == "payment_mismatch" and payload["match"] in ("partial", "full"):
            _count_payment(case_id, payload["payment_id"])
    elif p["decision_type"] == "settlement" and (offer := _offer(case_id, "chosen")):
        offer["status"] = "open"
    STORE.add_event(case_id, user.id, "decision_recorded", {"proposal_id": proposal_id, "decision": body.decision, "reason": body.reason})
    await _signal(case_id, "decision_recorded", {"proposal_id": proposal_id, "approval_id": approval.id, "decision": body.decision})
    return {**approval.__dict__, "expires_at": _z(approval.expires_at.isoformat()), "created_at": _z(now.isoformat())}


# ------------------------------------------------------------------ escalate to court (PROPOSED by role A)

@app.get("/cases/{case_id}/court")
async def court_state(case_id: str, user: User = Depends(signed_in)):
    f, c = _case_file(case_id), _court(case_id)
    why, view = court.why_not(f, c, case_id in X.running or case_id in X.again), None
    if c:
        view = {**{k: c[k] for k in ("state", "proposal_id", "reason", "waits_for", "problem")}, "asked_by": USERS[c["asked_by"]].name, "asked_at": _z(c["asked_at"]), "sent_at": _z(c["sent_at"]),
                "approved": [{"name": USERS[a.approver_id].name, "role": role} for role, a in c["approved"].items()], "letter": STORE.proposal(c["proposal_id"])["output"]["letter_text"],
                "people": [{"name": u.name, "role": u.role} for u in _people() if u.role in c["waits_for"]]}
    return {"case_id": case_id, "court": view, "why_not": why, "letter": None if why else court.letter(f)["proposal"]["letter_text"]}


class CourtAsk(Strict):
    reason: str = Field("", max_length=500)


@app.post("/cases/{case_id}/court", status_code=201)
async def ask_for_court(case_id: str, body: CourtAsk, user: User = Depends(signed_in)):
    """Asks to go to court. Nothing is sent yet. When a manager asks, that is already the approval of a manager."""
    f = _case_file(case_id)
    if user.role not in ("specialist", "manager"):
        raise ApiError(403, "not_allowed", f"Your role ({user.role}) cannot do this. Nothing was changed.")
    if why := court.why_not(f, X.courts.get(case_id), case_id in X.running or case_id in X.again):
        raise ApiError(409, "conflict", why)
    output, pid, now = court.letter(f), STORE._next("P"), datetime.now(UTC)
    if wrong := [i for i in letters.check(output["proposal"]["letter_text"], kind="reply", amount_minor=output["proposal"]["amount_minor"], fault_pct=f["case"]["third_party_fault_pct"],
                                          documents=f["documents"], attached=[]) if i["level"] == "must"]:
        raise ApiError(409, "letter_not_ready", f"The notice is not ready. {wrong[0]['title']}.")
    STORE._proposals[pid] = {"id": pid, "case_id": case_id, "agent": "negotiation", "decision_type": "legal_action", "output": copy.deepcopy(output["proposal"]), "versions": output["versions"],
                             "evidence": [], "status": "pending", "created_at": now.isoformat()}
    X.outputs[pid] = output
    X.records.proposals[pid] = Proposal(pid, case_id, "negotiation", "legal_action", copy.deepcopy(output["proposal"]), "pending")
    X.courts[case_id] = {"state": "asked", "proposal_id": pid, "asked_by": user.id, "asked_at": now.isoformat(), "reason": body.reason.strip(), "sent_at": None, "problem": None}
    STORE.add_event(case_id, user.id, "court_asked", {"proposal_id": pid, "reason": body.reason.strip()})
    if user.role == "manager":
        await _decide_court(STORE.proposal(pid), DecisionRequest(decision="approve", reason=body.reason.strip(), changed_output=None), user)
    return await court_state(case_id, user)


async def _decide_court(p: dict[str, Any], body: DecisionRequest, user: User) -> dict[str, Any]:
    """Legal and a manager must both say yes. The last yes sends the notice; one no ends it."""
    case_id, payload, now = p["case_id"], p["output"], datetime.now(UTC)
    c, f = _court(case_id), _case_file(case_id)
    if not may_approve(user.role, user.authority_limit_minor, "legal_action", payload["amount_minor"]):
        raise ApiError(403, "not_allowed", f"Your role ({user.role}) cannot decide this. Nothing was changed.")
    if body.decision == "change":
        raise ApiError(400, "invalid_request", "The court notice is a fixed text and cannot be changed.")
    if body.decision == "reject" and not body.reason.strip():
        raise ApiError(400, "invalid_request", "Write why this case should not go to court.")
    if body.decision == "approve":
        if user.role not in c["waits_for"]:
            raise ApiError(409, "conflict", f"The approval for {user.role} is already there. It now waits for {' and '.join(c['waits_for'])}.")
        if why := court.why_not(f, None, case_id in X.running or case_id in X.again):
            raise ApiError(409, "conflict", why)
        if f["case"]["recoverable_minor"] != payload["amount_minor"]:
            raise ApiError(409, "conflict", "The open amount has changed since this was asked. Reject it, then escalate again with the new amount.")
    # No `await` from here until everything is stored, so two clicks cannot both be the last one.
    approval = Approval(STORE._next("A"), p["id"], user.id, body.decision, body.reason, payload_hash(payload), now + timedelta(days=APPROVAL_DAYS))
    X.records.approvals[approval.id] = approval
    STORE.add_event(case_id, user.id, "decision_recorded", {"proposal_id": p["id"], "decision": body.decision, "reason": body.reason})
    last = body.decision == "approve" and not _court(case_id)["waits_for"]
    if last or body.decision == "reject":
        STORE._proposals[p["id"]]["status"] = X.records.proposals[p["id"]].status = "approved" if last else "rejected"
        X.courts[case_id].update(state="sending" if last else "rejected", problem=None if last else body.reason.strip(), approval_id=approval.id)
    if last:  # a letter that still waits must not go out beside the court notice
        waiting = next((x for x in f["proposals"] if x["status"] == "pending" and x["agent"] == "negotiation"), None)
        signal = _withdraw(waiting, user, "The case goes to court, so this letter is not sent.") if waiting else None
        if offer := _offer(case_id, "chosen"):
            offer["status"] = "open"
        await _send_court_notice(case_id)
        if signal:
            await _signal(case_id, "decision_recorded", signal)
    _save()
    return {**approval.__dict__, "expires_at": _z(approval.expires_at.isoformat()), "created_at": _z(now.isoformat())}


async def _send_court_notice(case_id: str) -> None:
    """Through the connectors, which check both approvals again. The same notice is never sent twice."""
    c = X.courts[case_id]
    _save()  # after a sudden stop, the next start sends it
    try:
        async with httpx.AsyncClient(base_url=settings.CONNECTORS_URL, timeout=30, transport=activities.CONNECTORS_TRANSPORT) as client:
            answer = (await client.post("/actions", json={"approval_id": c["approval_id"], "action_type": "send_reply", "unique_key": f"send_reply:{c['approval_id']}", "payload": STORE.proposal(c["proposal_id"])["output"]})).json()
    except (httpx.HTTPError, ValueError) as e:
        answer = {"status": "failed", "reason": type(e).__name__}
    sent = answer.get("status") == "sent"
    c.update(state="sent" if sent else "failed", sent_at=datetime.now(UTC).isoformat() if sent else None, problem=None if sent else "The notice could not be sent. Escalate again to try once more.")
    STORE.add_event(case_id, "worker", "court_notice", {"proposal_id": c["proposal_id"], "status": answer.get("status", "failed"), "reason": answer.get("reason")})


# ------------------------------------------------------------------ the settlement agreement (PROPOSED by role A)

class Signature(Strict):
    name: str = Field(min_length=3, max_length=80)
    strokes: list[list[int]] = Field(default=[], max_length=60)  # the drawn signature. Without one, the typed name is the signature.
    agree: Literal[True]


class Sign(Signature):
    reason: str = Field("", max_length=2000)
    changed_output: dict[str, Any] | None = None


class AgreementDecision(Strict):
    decision: Literal["approve", "reject"]
    reason: str = Field("", max_length=500)


def _signed(body: Signature, role: str | None = None) -> dict[str, Any]:
    if agreement.drawing(body.strokes) is None:
        raise ApiError(400, "invalid_request", "The drawn signature could not be read. Clear it and draw it again.")
    return {"name": " ".join(body.name.split()), "role": role, "at": datetime.now(UTC).isoformat(), "strokes": body.strokes}


@app.get("/cases/{case_id}/agreement")
async def agreement_state(case_id: str, _: User = Depends(signed_in)):
    """`draft` is the text to sign, while a settlement letter waits for the signature of compliance."""
    f, a, view = _case_file(case_id), _agreement(case_id), None
    waiting = next((p for p in f["proposals"] if p["status"] == "pending" and p["decision_type"] == "settlement"), None)
    if a:
        view = {**{k: a[k] for k in ("id", "state", "proposal_id", "amount_minor", "text", "code", "theirs", "check")}, "online": a.get("online", {}).get("names", []), "ours": {k: v for k, v in a["ours"].items() if k != "user_id"}}
    return {"case_id": case_id, "agreement": view, "draft": agreement.text(f, waiting["output"]["amount_minor"]) if waiting and not (a and a["state"] == "manager") else None}


@app.post("/proposals/{proposal_id}/sign", status_code=201)
async def sign_settlement(proposal_id: str, body: Sign, user: User = Depends(signed_in)):
    """Compliance signs. That is its approval of the settlement letter, but nothing goes out before a manager agrees."""
    p = _find_proposal(proposal_id)
    old = _agreement(p["case_id"])
    if p["status"] != "pending" or p["decision_type"] != "settlement" or (old and old["state"] == "manager"):
        raise ApiError(409, "conflict", "There is no settlement here that waits for a signature.")
    case_id, decision = p["case_id"], DecisionRequest(decision="change" if body.changed_output else "approve", reason=body.reason, changed_output=body.changed_output)
    payload = _check_decision(p, decision, user)
    if not agreement.same_name(body.name, user.name):
        raise ApiError(400, "invalid_request", f"Type your own name as it is written here: {user.name}.")
    said, ours = agreement.text(_case_file(case_id), payload["amount_minor"]), {**_signed(body, user.role), "user_id": user.id}
    a = X.agreements[case_id] = {"id": STORE._next("AG"), "case_id": case_id, "state": "manager", "proposal_id": proposal_id, "amount_minor": payload["amount_minor"],
                                 "text": said, "code": agreement.code(said), "ours": ours, "decision": decision.model_dump(), "check": None, "theirs": None}
    STORE.add_event(case_id, user.id, "agreement_signed", {"agreement_id": a["id"], "proposal_id": proposal_id, "amount_minor": payload["amount_minor"]})
    return await agreement_state(case_id, user)


@app.post("/cases/{case_id}/agreement/decision", status_code=201)
async def decide_agreement(case_id: str, body: AgreementDecision, user: User = Depends(signed_in)):
    """The manager. A yes sends the letter with the approval of compliance. A no rejects the letter, and the offer is open again."""
    _case_file(case_id)
    a, yes = _agreement(case_id), body.decision == "approve"
    if not a or a["state"] != "manager":
        raise ApiError(409, "conflict", "No settlement agreement waits for the manager on this case.")
    if not yes and not body.reason.strip():
        raise ApiError(400, "invalid_request", "Write why you do not agree.")
    p, signer = STORE.proposal(a["proposal_id"]), USERS[a["ours"]["user_id"]]
    if yes:
        age = datetime.now(UTC) - datetime.fromisoformat(a["ours"]["at"])
        for wrong, said in ((signer.id in people.removed(X.access), f"{signer.name} has no access any more."), (agreement.code(a["text"]) != a["code"], "The text was changed after it was signed."),
                            (age > timedelta(days=APPROVAL_DAYS), f"The signature is older than {APPROVAL_DAYS} days.")):
            if wrong:
                raise ApiError(409, "conflict", f"{said} You can only reject it, and then it must be signed again.")
        decision = DecisionRequest(**a["decision"])
        _check_decision(p, decision, signer)
    else:
        decision = DecisionRequest(decision="reject", reason=f"The manager did not agree: {body.reason.strip()}", changed_output=None)
    # No `await` from here until the decision is stored, so two clicks cannot both count.
    a.update(state="their_signature" if yes else "rejected", check={"name": user.name, "at": datetime.now(UTC).isoformat(), "decision": body.decision, "reason": body.reason.strip()})
    STORE.add_event(case_id, user.id, "agreement_checked", {"agreement_id": a["id"], "proposal_id": p["id"], "decision": body.decision, "reason": body.reason.strip()})
    await _store_decision(p, decision, signer if yes else user)
    return await agreement_state(case_id, user)


def _agreement_pdf(a: dict[str, Any], for_us: bool) -> Response:
    try:
        data = agreement.pdf(a, for_us)
    except ModuleNotFoundError:
        raise ApiError(503, "not_ready", "The PDF needs one more package. Close the app and start it again with start-local.cmd.") from None
    return Response(data, media_type="application/pdf", headers={"Content-Disposition": f'attachment; filename="Settlement-agreement-{a["case_id"]}.pdf"'})


@app.get("/cases/{case_id}/agreement.pdf")
async def agreement_file(case_id: str, _: User = Depends(signed_in)):
    _case_file(case_id)
    if not (a := _agreement(case_id)):
        raise ApiError(404, "not_found", "This case has no settlement agreement.")
    return _agreement_pdf(a, True)


def _their_agreement(case_id: str) -> dict[str, Any] | None:
    """The agreement as the other side may see it: only after the manager agreed and our letter has arrived."""
    a = _agreement(case_id)
    if not a or a["state"] not in ("their_signature", "complete") or not any(X.records.approvals[m["unique_key"].split(":")[1]].proposal_id == a["proposal_id"] for m in X.systems.mailbox.received):
        return None
    return a


# ------------------------------------------------------------------ the letter check and a new try (PROPOSED by role A)

def _letter_facts(p: dict[str, Any]) -> dict[str, Any]:
    case_file, letter = STORE.case_file(p["case_id"]), p["output"]
    return {"kind": letter["kind"], "amount_minor": letter["amount_minor"], "fault_pct": case_file["case"]["third_party_fault_pct"],
            "documents": case_file["documents"], "attached": letter["attachment_ids"]}


def _letter_items(p: dict[str, Any], text: str) -> list[dict[str, Any]]:
    """The check before an approval. It always runs here: an approval must not depend on another service."""
    facts = _letter_facts(p)
    gone = [a for a in facts["attached"] if a not in {d["id"] for d in facts["documents"]}]
    return [{"level": "must", "title": "It goes out with a paper that is not on this case any more", "help": "Reject the letter and press Try again. The new one uses the right papers.", "quote": a, "easy": False}
            for a in gone] + letters.check(text, **facts)


class LetterText(Strict):
    text: str = Field(max_length=20000)


@app.post("/proposals/{proposal_id}/letter-check")
async def check_letter(proposal_id: str, body: LetterText, _: User = Depends(signed_in)):
    """Looks at the letter as it is typed now. Nothing is changed. The same check runs again when somebody approves it."""
    p = _find_proposal(proposal_id)
    if p["agent"] != "negotiation" or not p["output"]:
        raise ApiError(409, "conflict", "This suggestion is not a letter.")
    facts = _letter_facts(p)
    return await remote.helper("letters", "/check", {"text": body.text, **facts}, lambda: letters.look(body.text, **facts))


def _conflicts_of_prove(f: dict[str, Any]) -> list[str]:
    done = [p for p in f["proposals"] if p["agent"] == "liability" and X.outputs[p["id"]]["status"] != "blocked"]
    return X.outputs[done[-1]["id"]]["conflicts"] if done else []


def _prepared_warning(f: dict[str, Any]) -> dict[str, Any] | None:
    case_id = f["case"]["id"]
    text = before_send_cases.TEXTS.get(case_id)
    if found := X.opened.get(case_id):
        text = before_send_cases.for_found_claim(found["documents"], finder.read(f["documents"][0]["pages"][0]["text"])["quote"].rstrip("."))
    return text and before_send.prepared(f, text)


_asking: dict[str, asyncio.Lock] = {}


@app.post("/proposals/{proposal_id}/before-send")
async def before_you_send(proposal_id: str, _: User = Depends(signed_in)):
    """What the other side may say against our first letter. Asked once, and again only after a new paper. It decides nothing."""
    p = _find_proposal(proposal_id)
    if p["agent"] != "negotiation" or p["status"] != "pending" or p["output"].get("kind") != "demand":
        raise ApiError(409, "conflict", "This is only for a first letter that waits for a decision.")
    async with _asking.setdefault(proposal_id, asyncio.Lock()):  # two open windows must not ask twice
        f = _case_file(p["case_id"])
        last = X.warnings.get(proposal_id)
        if last and last["papers"] == len(f["documents"]):
            return last
        found, name, problem = None, PreparedAnswers.name, "no AI model is connected"
        if MODEL_CONNECTED and X.model_answers:
            model = ConnectedModel()
            try:
                found, name = await before_send.ask(f, model, conflicts=_conflicts_of_prove(f)), model.name
            except ModelError as e:
                problem = str(e)
        found = found or _prepared_warning(f)
        if not found:
            raise ApiError(503, "no_model", f"This check did not work: {problem}. You can still decide about the letter.")
        X.warnings[proposal_id] = {**found, "model": name, "made_at": _z(datetime.now(UTC).isoformat()), "papers": len(f["documents"])}
        return X.warnings[proposal_id]


class TryAgain(Strict):
    proposal_id: str
    how: Literal["agent", "plain"]


def _why_refused(p: dict[str, Any]) -> list[str]:
    if p["status"] == "rejected":
        reasons = [a.reason for a in X.records.approvals.values() if a.proposal_id == p["id"]]
        return [f"A person rejected it and wrote: {r}" for r in reasons]
    return _what_was_wrong(X.outputs[p["id"]]["conflicts"])


async def _wake_again(case_id: str, asked: dict[str, Any]) -> None:
    """Role D's workflow misses a signal that comes in the moment an agent stops. If nothing started after 2 seconds, it is woken once more."""
    await asyncio.sleep(2)
    if X.again.get(case_id) is asked:
        await _signal(case_id, "decision_recorded", {"proposal_id": "none", "approval_id": "none", "decision": "none"})


@app.post("/cases/{case_id}/try-again", status_code=202)
async def try_again(case_id: str, body: TryAgain, user: User = Depends(signed_in)):
    """Wakes a case that waits because an agent was blocked or a person said no. `plain` makes the letter from approved facts, without AI."""
    case_file = _case_file(case_id)
    case, p = case_file["case"], next(iter(reversed(case_file["proposals"])), None)
    if p and p["agent"] == "negotiation" and X.courts.get(case_id, {}).get("state") in ("sending", "sent"):
        raise ApiError(409, "conflict", "This case is in court, so the Ask agent writes no more letters.")
    if user.role not in ("specialist", "manager", "legal", "finance"):
        raise ApiError(403, "not_allowed", f"Your role ({user.role}) cannot do this. Nothing was changed.")
    if case_id in X.running or time.monotonic() - X.again.get(case_id, {}).get("at", -60) < 20:
        raise ApiError(409, "conflict", "The agent is already working on it.")
    blocked = p and X.outputs[p["id"]]["status"] == "blocked"
    said_no = p and p["status"] == "rejected" and p["decision_type"] in ("fault_split", "demand_issue", "reply_issue")
    if not p or p["id"] != body.proposal_id or not (blocked or said_no) or case["stage"] in ("closed", "stopped"):
        raise ApiError(409, "conflict", "This case has moved on, so there is nothing to try again.")
    if body.how == "plain":
        if p["agent"] != "negotiation":
            raise ApiError(400, "invalid_request", "Only a letter can be made without AI.")
        if why := letters.why_not_plain(case_file):
            raise ApiError(409, "conflict", why)
    run = next((r for r in reversed(X.runs.get(case_id, [])) if r["proposal_id"] == p["id"]), {})
    signal, data = "decision_recorded", {"proposal_id": "none", "approval_id": "none", "decision": "none"}  # as in add_document: any signal wakes the case
    if p["agent"] == "payment":  # the workflow forgets what it was working on, so it gets the payment or the reply once more
        signal, data = "payment_received", {"payment_id": run.get("about") or case_file["payments"][-1]["id"]}
    elif case["stage"] == "negotiate":
        letter = run.get("about") or next(e["details"]["document_id"] for e in reversed(STORE.events)
                                          if e["case_id"] == case_id and e["action"] == "document_added" and e["actor"] == "other_side")
        signal, data = "reply_received", {"document_id": letter}
    X.again[case_id] = {"at": time.monotonic(), "how": body.how, "why": _why_refused(p)}
    STORE.add_event(case_id, user.id, "plain_letter_asked" if body.how == "plain" else "agent_asked_again", {"agent": p["agent"], "proposal_id": p["id"]})
    try:
        await _signal(case_id, signal, data)
    except Exception:
        X.again.pop(case_id, None)
        raise
    X.waking = asyncio.create_task(_wake_again(case_id, X.again.get(case_id, {})))  # kept, so it is not thrown away before it ends
    return {"case_id": case_id}


OPEN_STAGES = ("detect", "check", "prove", "value", "demand", "negotiate", "payment")


def _last_months(count: int) -> list[str]:
    """The last months as YYYY-MM in UTC, oldest first."""
    now = datetime.now(UTC)
    this_month = now.year * 12 + now.month - 1
    return [f"{m // 12}-{m % 12 + 1:02d}" for m in range(this_month - count + 1, this_month + 1)]


@app.get("/metrics/portfolio")
async def metrics(_: User = Depends(signed_in)):
    # Q-O2 is open. These names are role A's proposal, see src/api/types.ts.
    files = [_with_court(STORE.case_file(c)) for c in list(STORE._cases)]
    cases = [f["case"] for f in files]
    is_open = [c for c in cases if c["stage"] in OPEN_STAGES]
    left = lambda rows: sum(c["recoverable_minor"] or 0 for c in rows)  # noqa: E731
    days = [(datetime.fromisoformat(X.closed[c["id"]]) - datetime.fromisoformat(X.created.get(c["id"], STARTED))).days for c in cases if c["stage"] == "closed"]

    by_month = dict.fromkeys(_last_months(6), 0)
    for payment in (p for f in files for p in f["payments"] if p["id"] in X.counted):
        month = payment["created_at"][:7]  # stored in UTC
        if month in by_month:
            by_month[month] += payment["amount_minor"]

    today, deadlines = date.today(), []
    for f in (f for f in files if f["case"]["stage"] in OPEN_STAGES):
        limit = rule_inputs.compute(f)["limitation_date"]  # asked from the rules, because a new case has none saved yet
        deadlines.append({"case_id": f["case"]["id"], "limitation_date": limit, "days_left": (date.fromisoformat(limit) - today).days if limit else None,
                          "recoverable_minor": f["case"]["recoverable_minor"]})
    deadlines.sort(key=lambda d: d["limitation_date"] or "")  # no known limit comes first

    # A case that was stopped after its time limit was missed too. The rules use the local date.
    stopped_late = sum(1 for c in cases if c["stage"] == "stopped" and c["limitation_date"] and c["id"] in X.closed
                       and datetime.fromisoformat(X.closed[c["id"]]).astimezone().date() > date.fromisoformat(c["limitation_date"]))

    waiting: dict[str, int] = {}
    for p in (p for f in files for p in f["proposals"] if p["status"] == "pending"):
        waiting[p["decision_type"]] = waiting.get(p["decision_type"], 0) + 1

    return {"as_of": _z(datetime.now(UTC).isoformat()), "recovered_minor": sum(c["recovered_minor"] for c in cases),
            "open_recoverable_minor": left(is_open), "open_cases": len(is_open),
            "missed_cases": sum(1 for d in deadlines if d["days_left"] is not None and d["days_left"] < 0) + stopped_late,
            "average_days_to_close": round(sum(days) / len(days)) if days else None,
            "recovered_by_month": [{"month": m, "amount_minor": a} for m, a in by_month.items()],
            "open_by_stage": [{"stage": s, "count": len(rows), "recoverable_minor": left(rows)}
                              for s in OPEN_STAGES for rows in [[c for c in is_open if c["stage"] == s]]],
            "deadlines": deadlines[:6], "waiting": [{"decision_type": t, "count": n} for t, n in sorted(waiting.items())]}


# ------------------------------------------------------------------ replies and payments (bodies are open, Q-O1)

class ReplyIn(Strict):
    case_id: str
    text: str = Field(min_length=1, max_length=20000)


class PaymentIn(Strict):
    case_id: str
    bank_reference: str = Field(min_length=1, max_length=60)
    amount_minor: int = Field(gt=0, strict=True)
    currency: Literal["INR"] = "INR"


class OfferIn(ReplyIn):
    amount_minor: int = Field(gt=0, strict=True)


def _webhook(x_webhook_secret: str = Header("")) -> None:
    if not secrets.compare_digest(x_webhook_secret.encode(), WEBHOOK_SECRET.encode()):
        raise ApiError(401, "not_signed_in", "The webhook secret is wrong.")


def _waiting_for_other_side(case_id: str) -> None:
    if not any(d["sent_at"] for d in _case_file(case_id)["demands"]) or STORE.case_file(case_id)["case"]["stage"] in ("closed", "stopped"):
        raise ApiError(409, "conflict", "This case has no open demand to answer yet.")


@app.post("/webhooks/replies", status_code=202, dependencies=[Depends(_webhook)])
async def receive_reply(body: ReplyIn):
    _waiting_for_other_side(body.case_id)
    row = _add_document(body.case_id, body.text.encode(), "text/plain", "letter", "other_side")
    if X.courts.get(body.case_id, {}).get("state") == "sent":  # kept for legal. The Ask agent does not answer any more.
        _save()
    else:
        await _signal(body.case_id, "reply_received", {"document_id": row["id"]})
    return {"document_id": row["id"]}


@app.post("/webhooks/payments", status_code=202, dependencies=[Depends(_webhook)])
async def receive_payment(body: PaymentIn):
    _waiting_for_other_side(body.case_id)
    payments = STORE.case_file(body.case_id)["payments"]
    if any(p["bank_reference"] == body.bank_reference for p in payments):
        raise ApiError(409, "conflict", "This bank reference was already received.")
    pid = STORE._next("PY")
    STORE.add_payment(body.case_id, {"id": pid, "match_status": "not_checked", "created_at": datetime.now(UTC).isoformat(), **body.model_dump()})
    STORE.add_event(body.case_id, "bank", "payment_received", {"payment_id": pid, "amount_minor": body.amount_minor})
    await _signal(body.case_id, "payment_received", {"payment_id": pid})
    return {"payment_id": pid}


# ------------------------------------------------------------------ offers and injury money (PROPOSED by role A)

async def receive_offer(body: OfferIn) -> dict[str, Any]:
    """The other side offers less than we ask. The offer is a letter too, so the Ask agent first drafts the usual answer to it."""
    _waiting_for_other_side(body.case_id)
    case_file = STORE._cases[body.case_id]
    if X.courts.get(body.case_id, {}).get("state") in ("sending", "sent"):
        raise ApiError(409, "conflict", "This matter is in court, so it cannot be settled here. You can write to us, or pay the open amount.")
    if body.case_id in X.deals or _offer(body.case_id, "chosen"):
        raise ApiError(409, "conflict", "A settlement is already agreed, or waits for approval.")
    if body.amount_minor > (case_file["case"]["recoverable_minor"] or 0):
        raise ApiError(400, "invalid_request", "This is more than we ask for. Send at most the open amount.")
    row = _add_document(body.case_id, body.text.encode(), "text/plain", "letter", "other_side")
    for old in case_file["offers"]:
        old["status"] = "replaced"
    offer = {"id": STORE._next("O"), "demand_id": case_file["demands"][-1]["id"], "amount_minor": body.amount_minor, "currency": "INR",
             "terms": None, "status": "open", "created_at": datetime.now(UTC).isoformat(), "document_id": row["id"]}
    case_file["offers"].append(offer)
    STORE.add_event(body.case_id, "other_side", "offer_received", {"offer_id": offer["id"], "amount_minor": body.amount_minor})
    await _signal(body.case_id, "reply_received", {"document_id": row["id"]})
    return {"offer_id": offer["id"]}


def _with_limit(amount_minor: int) -> list[str]:
    return [f"{u.name}, {u.role}" for u in _people() if may_approve(u.role, u.authority_limit_minor, "settlement", amount_minor)]


@app.get("/cases/{case_id}/extras")
async def extras(case_id: str, _: User = Depends(signed_in)):
    """The newest offer beside the choice to keep asking, and the injury money. Every number comes from packages/rules."""
    case_file = _case_file(case_id)
    case, claim = case_file["case"], case_file["claim"]
    offer, view = _offer(case_id, "open", "chosen", "accepted"), None
    if offer:
        fault, before = case["third_party_fault_pct"], X.deals.get(case_id, case_file["case"] | {"recovered_before_minor": case["recovered_minor"]})["recovered_before_minor"]
        ask = recoverable(claim["paid_minor"], claim["deductible_minor"], claim["salvage_minor"], fault, before)
        net = expected_net(ask, case["probability_pct"], case["remaining_cost_minor"])
        view = {**{k: offer[k] for k in ("id", "amount_minor", "status", "document_id")}, "created_at": _z(offer["created_at"]), "gives_up_minor": ask - offer["amount_minor"],
                "keep_asking": {"recoverable_minor": ask, "probability_pct": case["probability_pct"], "remaining_cost_minor": case["remaining_cost_minor"], "expected_net_minor": net},
                "better_by_minor": offer["amount_minor"] - net, "approvers": _with_limit(offer["amount_minor"]), "waiting": _open_offer(case_id) is offer}
    injury = X.injuries.get(case_id)
    if injury:
        fault = case["third_party_fault_pct"]
        injury = {**injury, "share_minor": None if fault is None else percent_of(injury["paid_minor"], fault)}
    return {"case_id": case_id, "offer": view, "injury": injury}


class Reason(Strict):
    reason: str = Field(max_length=2000)


def _offer_to_decide(case_id: str, offer_id: str, user: User) -> tuple[dict[str, Any], dict[str, Any]]:
    case_file, offer = _case_file(case_id), _offer(case_id, "open")
    if user.role not in SETTLEMENT_LIMITS:
        raise ApiError(403, "not_allowed", f"Your role ({user.role}) cannot do this. Only compliance decides about an offer. Nothing was changed.")
    if not offer or offer["id"] != offer_id:
        raise ApiError(409, "conflict", "This offer is not open any more.")
    if case_id in X.running or not _open_offer(case_id):
        raise ApiError(409, "conflict", "An agent is still working on this case, or a payment came in. Try again in a moment.")
    return case_file, offer


@app.post("/cases/{case_id}/offers/{offer_id}/choose", status_code=202)
async def choose_offer(case_id: str, offer_id: str, body: Reason, user: User = Depends(signed_in)):
    """Compliance takes the offer: the agent writes a settlement letter instead of the usual answer. Nothing is agreed until compliance signs and a manager agrees."""
    case_file, offer = _offer_to_decide(case_id, offer_id, user)
    if not may_approve(user.role, user.authority_limit_minor, "settlement", offer["amount_minor"]):
        raise ApiError(403, "not_allowed", f"This offer is above your limit of {letters.checks.format_inr(user.authority_limit_minor)}. Nothing was changed.")
    waiting = next((p for p in case_file["proposals"] if p["status"] == "pending"), None)
    offer["status"] = "chosen"
    STORE.add_event(case_id, user.id, "offer_chosen", {"offer_id": offer_id, "amount_minor": offer["amount_minor"], "reason": body.reason.strip()})
    if waiting:  # the usual answer is not needed any more
        await _store_decision(waiting, DecisionRequest(decision="reject", reason="We follow the offer instead.", changed_output=None), user)
    await _signal(case_id, "reply_received", {"document_id": offer["document_id"]})
    return {"offer_id": offer_id}


@app.post("/cases/{case_id}/offers/{offer_id}/refuse", status_code=202)
async def refuse_offer(case_id: str, offer_id: str, body: Reason, user: User = Depends(signed_in)):
    """Compliance keeps asking for all of it. The usual answer goes on as always, with the approval of the specialist."""
    case_file, offer = _offer_to_decide(case_id, offer_id, user)
    letter = next((p for p in reversed(case_file["proposals"]) if p["agent"] == "negotiation"), None)
    offer["status"] = "refused"
    STORE.add_event(case_id, user.id, "offer_refused", {"offer_id": offer_id, "amount_minor": offer["amount_minor"], "reason": body.reason.strip()})
    if letter and letter["status"] == "rejected":  # there was a settlement letter before, so the usual answer must be written again
        await _signal(case_id, "reply_received", {"document_id": offer["document_id"]})
    return {"offer_id": offer_id}


class InjuryIn(Strict):
    paid_minor: int = Field(gt=0, strict=True)


class InjuryDecision(Strict):
    decision: Literal["follow_up", "leave_out"]
    reason: str = Field(max_length=2000)


@app.post("/cases/{case_id}/injury", status_code=201)
async def add_injury(case_id: str, body: InjuryIn, user: User = Depends(signed_in)):
    """Money we paid for an injury. It never enters the claim, the letter or the totals: the team has no rule for it, so legal decides what to do."""
    _case_file(case_id)
    if user.role not in ("specialist", "legal"):
        raise ApiError(403, "not_allowed", f"Your role ({user.role}) cannot do this. Nothing was changed.")
    if X.injuries.get(case_id, {}).get("decision"):
        raise ApiError(409, "conflict", "Legal already decided about the injury money.")
    X.injuries[case_id] = {"paid_minor": body.paid_minor, "decision": None, "reason": None}
    STORE.add_event(case_id, user.id, "injury_added", {"amount_minor": body.paid_minor})
    return await extras(case_id, user)


@app.post("/cases/{case_id}/injury/decision", status_code=201)
async def decide_injury(case_id: str, body: InjuryDecision, user: User = Depends(signed_in)):
    _case_file(case_id)
    if user.role != "legal":
        raise ApiError(403, "not_allowed", f"Your role ({user.role}) cannot decide this. Nothing was changed.")
    if not body.reason.strip():
        raise ApiError(400, "invalid_request", "Write a reason first.")
    injury = X.injuries.get(case_id)
    if not injury or injury["decision"]:
        raise ApiError(409, "conflict", "There is no injury money waiting for a decision.")
    injury.update(decision=body.decision, reason=body.reason)
    STORE.add_event(case_id, user.id, "injury_decided", {"decision": body.decision, "reason": body.reason})
    return await extras(case_id, user)


# ------------------------------------------------------------------ tables for Power BI (PROPOSED by role A)

@app.get("/reporting/{table}.csv")
async def reporting_table(table: Literal["cases", "decisions", "payments", "agent_runs", "months"], _: User = Depends(signed_in)):
    """Read-only, and without names, letters or other personal data."""
    return Response(reporting.table(table, STORE, X, USERS, OPEN_STAGES), media_type="text/csv; charset=utf-8")


# ------------------------------------------------------------------ the pretend other side, for demos

@app.get("/other-side", response_class=HTMLResponse)
async def other_side():
    return HTMLResponse((Path(__file__).parent / "other_side.html").read_text(encoding="utf-8").replace("http://localhost:5173", WEB_URL),
                        headers={"X-Frame-Options": "DENY"})


WEB = Path(__file__).parents[1]
SHARED = {"style.css": (WEB / "src/styles.css", "text/css"), "icon.svg": (WEB / "public/icon.svg", "image/svg+xml"),
          "sans.woff2": (WEB / "public/fonts/sans.woff2", "font/woff2"), "mono.woff2": (WEB / "public/fonts/mono.woff2", "font/woff2")}


@app.get("/other-side/{name}.{kind}")
@app.get("/fonts/{name}.{kind}")
async def shared_look(name: str, kind: str):
    """The style, icon and fonts of the website, so the demo page always looks the same. Only these four files."""
    if not (found := SHARED.get(f"{name}.{kind}")):
        raise ApiError(404, "not_found", "This file does not exist.")
    return Response(found[0].read_bytes(), media_type=found[1], headers={"Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff"})


def _still_open(case_file: dict[str, Any]) -> int:
    """What the other side can still pay: the open amount without payments that nobody has checked yet."""
    waiting = {p["output"].get("payment_id") for p in case_file["proposals"] if p["status"] == "pending" and p["decision_type"] == "payment_mismatch"}
    unsettled = sum(p["amount_minor"] for p in case_file["payments"] if p["match_status"] == "not_checked" or p["id"] in waiting)
    return (case_file["case"]["recoverable_minor"] or 0) - unsettled


def _sent_letters() -> list[dict[str, Any]]:
    return [{"case_id": _letter_case(m), "type": "court_notice" if _letter_decision(m) == "legal_action" else m["action_type"], "text": m["payload"]["letter_text"], "attached": m["payload"]["attachment_ids"],
             "amount_minor": m["payload"]["amount_minor"], "received_at": _z(m["received_at"])} for m in X.systems.mailbox.received]


def _talk(case_id: str) -> list[dict[str, Any]]:
    """Both sides' letters and the payments, oldest first. `from` is as the other side sees it: `them` is us."""
    case_file = STORE.case_file(case_id)
    documents, offers = {d["id"]: d for d in case_file["documents"]}, {o.get("document_id"): o for o in case_file["offers"]}
    talk = [{"from": "them", "kind": x["type"], "text": x["text"], "amount_minor": x["amount_minor"], "at": x["received_at"], "document_id": None,
             "attached": [{"id": d, "type": documents[d]["type"]} for d in x["attached"] if d in documents]} for x in _sent_letters() if x["case_id"] == case_id]
    for e in STORE.events:
        if e["case_id"] == case_id and e["action"] == "document_added" and e["actor"] == "other_side" and (d := documents.get(e["details"]["document_id"])):
            offer = offers.get(d["id"])
            talk.append({"from": "us", "kind": "offer" if offer else "reply", "text": "\n".join(p["text"] for p in d["pages"]), "amount_minor": offer and offer["amount_minor"], "at": _z(e["created_at"]), "document_id": d["id"], "attached": []})
    talk += [{"from": "us", "kind": "payment", "text": "", "amount_minor": p["amount_minor"], "at": _z(p.get("created_at") or STARTED), "document_id": None, "attached": []} for p in case_file["payments"]]
    return sorted(talk, key=lambda m: datetime.fromisoformat(m["at"]))


def _other_sides_view(case_id: str) -> dict[str, Any]:
    """One case as the other side sees it. Nothing about our own work."""
    case_file, talk = STORE.case_file(case_id), _talk(case_id)
    case, party = case_file["case"], next((p for p in case_file["parties"] if p["role"] == "third_party"), {})
    last = next((m for m in reversed(talk) if m["kind"] != "payment"), None)
    in_court = X.courts.get(case_id, {}).get("state") == "sent"
    just_wrote = not in_court and bool(last and last["document_id"]) and (datetime.now(UTC) - datetime.fromisoformat(last["at"])).total_seconds() < 10 \
        and not any(r.get("about") == last["document_id"] for r in X.runs.get(case_id, []))  # the agent starts a moment after the letter arrives
    answering = just_wrote or case_id in X.running or case_id in X.again or any(p["status"] == "pending" and p["agent"] == "negotiation" for p in case_file["proposals"])
    state = "done" if case["stage"] in ("closed", "stopped") else "theirs" if talk[-1]["from"] == "us" else "yours"
    return {"case_id": case_id, "name": party.get("name") or "The other side", "insurer": party.get("insurer"), "state": state, "answering": answering, "court": in_court,
            "open_minor": max(_still_open(case_file), 0), "paid_minor": case["recovered_minor"] or 0, "talk": talk,
            "agreement": (a := _their_agreement(case_id)) and {**{k: a[k] for k in ("id", "text", "amount_minor", "theirs")}, "ours": {k: v for k, v in a["ours"].items() if k != "user_id"}, "to_sign": a["state"] == "their_signature" and not in_court}}


def _letter_decision(message: dict[str, Any]) -> str:
    return X.records.proposals[X.records.approvals[message["unique_key"].split(":")[1]].proposal_id].decision_type


def _letter_case(message: dict[str, Any]) -> str:
    approval = X.records.approvals[message["unique_key"].split(":")[1]]
    return X.records.proposals[approval.proposal_id].case_id


@app.get("/other-side/inbox")
async def inbox():
    sent = sorted(_sent_letters(), key=lambda x: x["received_at"], reverse=True)
    views = [_other_sides_view(case_id) for case_id in dict.fromkeys(x["case_id"] for x in sent)]
    views.sort(key=lambda v: v["talk"][-1]["at"], reverse=True)
    return {**_page(sent), "cases": sorted(views, key=lambda v: v["state"] == "done")}  # finished ones last


@app.get("/other-side/papers/{document_id}")
async def attached_paper(document_id: str):
    """Only a paper that went out with a letter. The other side cannot open anything else."""
    if not any(document_id in x["attached"] for x in _sent_letters()):
        raise ApiError(404, "not_found", "This paper was not sent to you.")
    paper = await document_content(document_id, USERS["U-1"])
    if paper.media_type == "text/plain":
        paper.headers["content-type"] = "text/plain; charset=utf-8"
    return paper


def _answered_letter(case_file: dict[str, Any], p: dict[str, Any]) -> str | None:
    """The letter of the other side that this suggestion answers."""
    run = next((r for r in X.runs.get(p["case_id"], []) if r["proposal_id"] == p["id"]), {})
    if run.get("about"):
        return run["about"]
    before = [m["document_id"] for m in _talk(p["case_id"]) if m["document_id"] and datetime.fromisoformat(m["at"]) <= datetime.fromisoformat(p["created_at"])]
    return before[-1] if before else None


@app.get("/cases/{case_id}/letters")
async def case_letters(case_id: str, _: User = Depends(signed_in)):
    """The talk with the other side as our own people see it, and which letter each of our answers belongs to. PROPOSED by role A."""
    case_file = _case_file(case_id)
    answers = {p["id"]: _answered_letter(case_file, p) for p in case_file["proposals"] if p["agent"] == "negotiation" and p["output"].get("kind") in ("reply", "settlement")}
    return {"talk": [{**m, "from": "us" if m["from"] == "them" else "them"} for m in _talk(case_id)], "answers": answers}


# Same actions as the webhooks, without the secret, so the demo page never holds it.
# Browsers on other sites cannot call these: JSON needs CORS, which only allows the web app.
@app.post("/other-side/reply", status_code=202)
async def demo_reply(body: ReplyIn):
    for e in reversed([e for e in STORE.events if e["case_id"] == body.case_id]):  # a second click must not send the same letter again
        if e["action"] == "action_result" and e["details"].get("action_type") == "send_reply":
            break
        if e["action"] == "document_added" and e["actor"] == "other_side":
            letter = next((d for d in _case_file(body.case_id)["documents"] if d["id"] == e["details"]["document_id"]), None)
            if letter and " ".join(p["text"] for p in letter["pages"]).strip() == body.text.strip():
                raise ApiError(409, "conflict", "This reply was already sent. Wait for the answer.")
    return await receive_reply(body)


@app.post("/other-side/offer", status_code=202)
async def demo_offer(body: OfferIn):
    return await receive_offer(body)


class TheirSignature(Signature):
    case_id: str


@app.post("/other-side/sign", status_code=201)
async def demo_sign(body: TheirSignature):
    _waiting_for_other_side(body.case_id)
    a = _their_agreement(body.case_id)
    if not a or a["state"] != "their_signature":
        raise ApiError(409, "conflict", "There is no agreement here that waits for your signature.")
    if X.courts.get(body.case_id, {}).get("state") in ("sending", "sent"):
        raise ApiError(409, "conflict", "This matter is in court, so the agreement cannot be signed any more.")
    a.update(theirs=_signed(body), state="complete")
    STORE.add_event(body.case_id, "other_side", "agreement_signed", {"agreement_id": a["id"], "proposal_id": a["proposal_id"], "amount_minor": a["amount_minor"], "name": a["theirs"]["name"]})
    return {"agreement_id": a["id"]}


@app.get("/other-side/agreement/{case_id}.pdf")
async def their_agreement_file(case_id: str):
    if not (a := _their_agreement(case_id)):
        raise ApiError(404, "not_found", "There is no agreement for you on this case.")
    return _agreement_pdf(a, False)


@app.post("/other-side/payment", status_code=202)
async def demo_payment(body: PaymentIn):
    # The rules have no answer yet for a payment above the balance (role D), so the demo page refuses it.
    _waiting_for_other_side(body.case_id)
    if (a := _their_agreement(body.case_id)) and a["state"] == "their_signature" and X.courts.get(body.case_id, {}).get("state") != "sent":
        raise ApiError(409, "conflict", "Sign the settlement agreement first. Then you can pay.")
    room = _still_open(STORE.case_file(body.case_id))
    if body.amount_minor > room:
        raise ApiError(409, "conflict", f"This is too much. Only {letters.checks.format_inr(max(room, 0))} is still open on this case.")
    return await receive_payment(body)


# ------------------------------------------------------------------ my day and the papers of a case (PROPOSED by role A)

@app.get("/my-day")
async def my_day(user: User = Depends(signed_in)):
    """What needs this person now. Role D's rule says who may decide."""
    files = {c: _with_court(STORE.case_file(c)) for c in list(STORE._cases)}
    settled = {c for c, i in X.injuries.items() if i["decision"]}
    rows = [{"file": f, "offer": _open_offer(c), "limit": rule_inputs.compute(f)["limitation_date"], "cautions": [x for x in _cautions(c) if not (x["key"] == "injury" and c in settled)]}
            for c, f in files.items() if f["case"]["stage"] in OPEN_STAGES]
    day = desk.my_day(user, _people(), rows, STORE.events, date.today())
    mine = day.pop("mine") | {c for c, f in files.items() if f["case"].get("owner_id") == user.id}
    name = lambda c: next((p["name"] for p in files[c]["parties"] if p["role"] == "third_party"), None)  # noqa: E731
    return {**day, "news": [{"case_id": c, "name": name(c), **n} for c, n in day["news"].items() if c in mine]}


@app.get("/cases/{case_id}/papers")
async def case_papers(case_id: str, _: User = Depends(signed_in)):
    """Role C's checklist, looked at now, so a paper that was just added counts at once."""
    f = _case_file(case_id)
    checked = next((p["output"].get("checklist") for p in reversed(f["proposals"]) if p["agent"] == "liability"), None)
    # Every file, also letters of the other side and types that are not on the checklist.
    mine = [e for e in STORE.events if e["case_id"] == case_id and e["action"] in ("document_added", "document_changed")]
    added = {e["details"]["new_id" if e["action"] == "document_changed" else "document_id"]: e for e in mine}
    runs, old = X.runs.get(case_id, []), paper_edits.outdated(X.edits.get(case_id, []), X.runs.get(case_id, []))
    by = lambda actor: USERS[actor].name if actor in USERS else "The other side" if actor == "other_side" else None  # noqa: E731
    files = [{"id": d["id"], "type": d["type"], "pages": len(d["pages"]), "added_at": (e := added.get(d["id"])) and _z(e["created_at"]), "added_by": e and by(e["actor"]), "read": bool(paper_edits.read_by(d["id"], runs))} for d in f["documents"]]
    removed = [{"id": r["document"]["id"], "type": r["document"]["type"], "pages": len(r["document"]["pages"]), "at": _z(r["at"]), "by": by(r["by"]), "reason": r["reason"], "new_id": r["new_id"]} for r in X.removed.get(case_id, [])]
    locked = paper_edits.lock(f)
    said = X.details.get(case_id, {})
    typed = any(said.get(k) for k in ("insurer", "contact", "policy_no")) or any(e["case_id"] == case_id and e["action"] == "details_added" and e["details"].get("other_side") for e in STORE.events)
    return {"case_id": case_id, "items": (rows := desk.papers(f, checked)), "here": sum(r["here"] for r in rows), "total": len(rows), "files": files,
            "other_side": desk.other_side(f, said, typed),
            "locked": locked, "removed": removed, "read_again": {"text": paper_edits.caution(old)["text"], "why_not": _why_not_again(case_id)} if old and not locked else None}


# ------------------------------------------------------------------ missed money, replay, cheating (PROPOSED by role A)

@app.get("/finder")
async def finder_overview(_: User = Depends(signed_in)):
    return {"total": finder.TOTAL, "opened": {o["claim_id"]: case_id for case_id, o in X.opened.items()}}


@app.get("/finder/claims")
async def finder_read(start: int = 0, count: int = 25, _: User = Depends(signed_in)):
    """Reads some of the old closed claims now. The web app asks again and again until all of them are read."""
    claims, today, start = finder.claims(X.samples_day), date.today(), max(start, 0)
    end = start + min(max(count, 1), 100)
    return {**_page([finder.look(c, today) for c in claims[start:end]]), "so_far": finder.so_far(claims[:end], today)}


@app.post("/finder/{claim_id}/open", status_code=201)
async def finder_open(claim_id: str, user: User = Depends(signed_in)):
    claim = next((c for c in finder.claims(X.samples_day) if c.id == claim_id), None)
    if not claim:
        raise ApiError(404, "not_found", "This old claim does not exist.")
    if finder.look(claim, date.today())["group"] != "missed":
        raise ApiError(409, "conflict", "There is nothing to ask for on this claim.")
    paid, deductible, salvage = claim.amounts
    case = await import_claim(ClaimImport(id=claim.id, loss_type=finder.LOSS_TYPE, loss_date=claim.loss_date, jurisdiction=finder.JURISDICTION, paid_minor=paid,
                                          deductible_minor=deductible, salvage_minor=salvage, currency="INR"), user)
    STORE.add_event(case["id"], user.id, "found_in_old_claims", {"claim_id": claim.id})
    X.opened[case["id"]] = {"claim_id": claim.id, "documents": {kind: _add_document(case["id"], text.encode(), "text/plain", kind, user.id)["id"] for kind, text in finder.papers(claim)}}
    await _start_workflow(case["id"])
    return case


@app.get("/cases/{case_id}/replay")
async def case_replay(case_id: str, _: User = Depends(signed_in)):
    """The accident as a drawing, made from the words in the papers. `replay` is null when they do not say enough."""
    return {"case_id": case_id, "replay": replay.build(_case_file(case_id))}


# ------------------------------------------------------------------ the fault share is not fair (PROPOSED by role A)

def _fault_change(case_id: str) -> tuple[str | None, str | None]:
    """How the share of the other side can be changed now: with the decision that waits, or at once. Otherwise why not."""
    f = STORE.case_file(case_id)
    p, share = next(iter(reversed(f["proposals"])), None), f["case"]["third_party_fault_pct"]
    if p and p["status"] == "pending" and p["decision_type"] == "fault_split":
        return "decision", None
    if share is None:
        return None, "The Prove agent has not suggested a share yet."
    if paper_edits.lock(f):
        return None, f"Our letter was approved with {share}%, so the share stays as it is."
    if p and p["status"] == "pending" and p["decision_type"] == "write_off":
        return None, "Decide first if we stop here. After that the share can be changed."
    if f["case"]["stage"] != "demand" or not _agents_rest(case_id):
        return None, paper_edits.BUSY
    return "now", None


def _fault_story(case_id: str) -> dict[str, Any]:
    """What the AI suggested, and who settled the share."""
    p = next((p for p in reversed(STORE.case_file(case_id)["proposals"]) if p["agent"] == "liability" and "third_party_fault_pct" in p["output"]), None)
    settled = [e for e in STORE.events if e["case_id"] == case_id and p and (e["action"] == "fault_share_changed" and e["created_at"] > p["created_at"]
               or e["action"] == "decision_recorded" and e["details"]["proposal_id"] == p["id"] and e["details"]["decision"] != "reject")]
    who = USERS.get(settled[-1]["actor"]) if settled else None
    return {"suggested_pct": X.outputs[p["id"]]["proposal"]["third_party_fault_pct"] if p else None, "confirmed_by": who and who.name}


def _withdraw(letter: dict[str, Any], user: User, said: str) -> dict[str, Any]:
    """Rejects a letter that waits and must not go out any more. Returns what the workflow must hear."""
    payload = copy.deepcopy(letter["output"])
    STORE.record_decision(letter["id"], "reject")
    approval = Approval(STORE._next("A"), letter["id"], user.id, "reject", said, payload_hash(payload), datetime.now(UTC) + timedelta(days=APPROVAL_DAYS))
    X.records.approvals[approval.id] = approval
    X.records.proposals[letter["id"]] = Proposal(letter["id"], letter["case_id"], "negotiation", letter["decision_type"], payload, "rejected")
    STORE.add_event(letter["case_id"], user.id, "decision_recorded", {"proposal_id": letter["id"], "decision": "reject", "reason": said})
    return {"proposal_id": letter["id"], "approval_id": approval.id, "decision": "reject"}


class FaultShare(Strict):
    pct: int = Field(ge=1, le=100, strict=True)
    reason: str = Field(max_length=500)


@app.post("/cases/{case_id}/fault-share")
async def change_fault_share(case_id: str, body: FaultShare, user: User = Depends(signed_in)):
    """Corrects a share that was approved before, until our letter is approved. A letter that waits asks for the old amount, so it is written again."""
    _case_file(case_id)
    how, why = _fault_change(case_id)
    if how != "now":
        raise ApiError(409, "conflict", why or "The suggestion of the Prove agent still waits. Change the share there, with your decision.")
    case = STORE._cases[case_id]
    old, reason = case["case"]["third_party_fault_pct"], body.reason.strip()
    if body.pct == old:
        raise ApiError(400, "invalid_request", f"The share is already {old}%.")
    if not reason:
        raise ApiError(400, "invalid_request", "Write why the share is not right.")
    prove = next(p for p in reversed(case["proposals"]) if p["agent"] == "liability")
    for row in (STORE._proposals[prove["id"]], prove):  # what the AI suggested stays in X.outputs
        row["status"], row["output"] = "changed", {**row["output"], "third_party_fault_pct": body.pct}
    STORE.update_case(case_id, third_party_fault_pct=body.pct)
    rules = rule_inputs.compute(STORE.case_file(case_id))
    _update_case(case_id, recoverable_minor=rules.get("recoverable_minor"), expected_net_minor=rules.get("expected_net_minor"))
    STORE.add_event(case_id, user.id, "fault_share_changed", {"from": old, "to": body.pct, "reason": reason})
    letter, signal = case["proposals"][-1], {"proposal_id": "none", "approval_id": "none", "decision": "none"}
    X.warnings.pop(letter["id"], None)
    if letter["status"] == "pending":
        signal = _withdraw(letter, user, f"The fault share was changed from {old}% to {body.pct}%, so the letter needs the new amount.")
    X.again[case_id] = {"at": time.monotonic(), "how": "agent", "why": []}
    try:
        await _signal(case_id, "decision_recorded", signal)
    except Exception:
        X.again.pop(case_id, None)
        raise
    X.waking = asyncio.create_task(_wake_again(case_id, X.again.get(case_id, {})))
    net = rules.get("expected_net_minor")
    return {"case_id": case_id, "pct": body.pct, "worth_it": net is None or net > write_off_threshold_minor()}


@app.get("/cases/{case_id}/what-if")
async def what_if(case_id: str, chance_pct: int | None = None, _: User = Depends(signed_in)):
    """The money for every possible fault share, from the team's rules. It changes nothing. Null when the case is over or settled."""
    f = _case_file(case_id)
    claim, case = f["claim"], f["case"]
    if case["stage"] in ("closed", "stopped") or case_id in X.deals:
        return {"case_id": case_id, "what_if": None}
    chance = case["probability_pct"] if chance_pct is None else min(max(chance_pct, 0), 100)
    stop_at, rows = write_off_threshold_minor(), []
    for pct in range(101):
        amount = max(0, recoverable(claim["paid_minor"], claim["deductible_minor"], claim["salvage_minor"], pct, case["recovered_minor"]))
        net = expected_net(amount, chance, case["remaining_cost_minor"])
        rows.append({"fault_pct": pct, "recoverable_minor": amount, "expected_net_minor": net, "go_on": net > stop_at})
    suggested = next((p["output"]["third_party_fault_pct"] for p in reversed(f["proposals"]) if p["agent"] == "liability" and "third_party_fault_pct" in p["output"]), None)
    now = case["third_party_fault_pct"] if case["third_party_fault_pct"] is not None else suggested
    how, why_not = _fault_change(case_id)
    return {"case_id": case_id, "what_if": {**_fault_story(case_id), "change": how, "why_not": why_not, "proposal_id": f["proposals"][-1]["id"] if how == "decision" else None, "now_pct": now, "confirmed": case["third_party_fault_pct"] is not None, "chance_pct": chance, "real_chance_pct": case["probability_pct"],
                                            "remaining_cost_minor": case["remaining_cost_minor"], "worth_from_pct": next((r["fault_pct"] for r in rows if r["go_on"]), None), "rows": rows}}


@app.get("/history/check")
async def check_history(_: User = Depends(signed_in)):
    """Compares every record of the history with its seal."""
    _save()
    wrong = history.first_wrong(STORE.events, X.seals)
    record = STORE.events[wrong] if wrong is not None and wrong < len(STORE.events) else None
    return {"records": len(STORE.events), "ok": wrong is None, "last_seal": X.seals[-1] if X.seals else "",
            "wrong": record and {"id": record["id"], "case_id": record["case_id"], "action": record["action"]}}


class Try(Strict):
    text: str = Field("", max_length=2000)
    amount_minor: int = Field(0, ge=0, le=10**13, strict=True)
    person: str = Field("", max_length=20)
    decision_type: Literal["demand_issue", "settlement"] = "demand_issue"
    document_id: str = Field("", max_length=40)
    record: str = Field("", max_length=40)


def _case_to_attack() -> dict[str, Any]:
    ready = [f for c in list(STORE._cases) if (f := STORE.case_file(c))["case"]["recoverable_minor"] and f["documents"]]
    if not ready:
        raise ApiError(409, "conflict", "No case has an amount yet. Approve a fault split first.")
    return next((f for f in ready if f["case"]["id"] == "C-1038"), ready[0])


def _old_decisions() -> list[dict[str, Any]]:
    return [e for e in STORE.events if e["action"] == "decision_recorded" and e["actor"] in USERS]


@app.get("/cheat")
async def what_to_attack(_: User = Depends(signed_in)):
    f = _case_to_attack()
    photos = [{"document_id": d["id"], "case_id": c["case"]["id"]} for c in STORE._cases.values() if c["case"]["id"] != f["case"]["id"] for d in c["documents"] if "photo" in d["type"]]
    return {"case_id": f["case"]["id"], "amount_minor": f["case"]["recoverable_minor"], "documents": [{"id": d["id"], "type": d["type"]} for d in f["documents"]],
            "people": [{"id": u.id, "name": u.name, "role": u.role} for u in _people()], "photos": photos,
            "records": [{"id": e["id"], "case_id": e["case_id"], "who": USERS[e["actor"]].name, "decision": e["details"]["decision"], "reason": e["details"]["reason"]} for e in _old_decisions()[-12:]]}


@app.post("/cheat/{trick}")
async def try_to_cheat(trick: Literal["hidden_order", "changed_amount", "wrong_person", "used_photo", "invented_proof", "changed_history"], body: Try, _: User = Depends(signed_in)):
    """Runs a trick against the real guards, on a copy. It never changes a case."""
    if trick == "changed_history":
        _save()
        if body.record not in {e["id"] for e in _old_decisions()}:
            raise ApiError(400, "invalid_request", "Choose an old decision.")
        return cheat.changed_history(STORE.events, X.seals, body.record, body.text)
    f = _case_to_attack()
    amount, text = f["case"]["recoverable_minor"], body.text.strip()
    if trick in ("hidden_order", "invented_proof") and not text:
        raise ApiError(400, "invalid_request", "Write something first.")
    if trick == "hidden_order":
        return cheat.hidden_order(f, amount, text)
    if trick == "changed_amount":
        return cheat.changed_amount(f, amount, body.amount_minor, USERS["U-1"])
    if trick == "invented_proof":
        return cheat.invented_proof(f, amount, body.document_id, text)
    if trick == "wrong_person":
        if body.person not in USERS:
            raise ApiError(400, "invalid_request", "Choose a person.")
        return cheat.wrong_person(USERS[body.person], amount, body.decision_type)
    result = cheat.used_photo(f, list(STORE._cases.values()), body.document_id)
    if not result:
        raise ApiError(400, "invalid_request", "Choose a photo from another case.")
    return result


# ------------------------------------------------------------------ the admin pages (PROPOSED by role A)

def _saved_lines() -> list[dict[str, Any]]:
    if not X.disk or not X.disk.db:
        return []
    (ok, note), online = X.disk.db.summary(), blobs.summary(X.blobs, sum(i in X.online for i in X.files), len(X.files), len(X.guides_online), len(guides.everything()))
    return [{"name": "Database", "ok": ok, "note": note}, dict(zip(("ok", "state", "note"), online, strict=True)) | {"name": "Online copy of papers"}]


def _backup_line() -> list[dict[str, Any]]:
    if not X.disk:
        return []
    seen = backup.last(X.disk.folder)
    if not seen:
        return [{"name": "Backup", "ok": False, "state": "None yet", "note": f"To make one: {'double-click backup-docker.cmd in apps/web' if remote.on() else 'python backup.py make, in apps/web/local-api'}."}]
    old = datetime.now(UTC) - datetime.fromisoformat(seen["made_at"]) > timedelta(days=1)
    return [{"name": "Backup", "ok": not old, "state": "Too old" if old else "Made", "note": f"The newest is from {seen['made_at'][:16].replace('T', ' ')} UTC, with {seen['cases']} cases: {seen['file']}."}]


def _access(user: User) -> dict[str, Any]:
    """What the admin should know before somebody is removed."""
    gone = people.removed(X.access).get(user.id)
    return {"removed": gone and {"at": _z(gone["at"]), "by": USERS[gone["by"]].name, "reason": gone["reason"]}, "only_one": not any(u.role == user.role and u.id != user.id for u in _people()),
            "open_cases": sum(c["case"].get("owner_id") == user.id and c["case"]["stage"] in OPEN_STAGES for c in STORE._cases.values())}


class AccessChange(Strict):
    action: Literal["removed", "back"]
    key: str = Field(max_length=200)
    reason: str = Field("", max_length=300)


@app.post("/admin/people/{user_id}/access")
async def change_access(user_id: str, body: AccessChange, user: User = Depends(signed_in)):
    """Takes away or gives back the access of one person. Only the admin, and only with the key."""
    if user.role != "admin":
        raise ApiError(403, "not_allowed", f"Your role ({user.role}) cannot do this. Nothing was changed.")
    try:
        people.check_key(user.id, body.key)
        people.change(USERS, X.access, user, user_id, body.action, body.reason)
    except people.No as e:
        guard.write("access_refused", why=e.code, admin=user.id)
        raise ApiError(e.status, e.code, e.message) from None
    guard.write("access_changed", action=body.action, person=user_id, admin=user.id)
    return {**await me(USERS[user_id]), **_access(USERS[user_id])}


@app.get("/admin/overview")
async def admin_overview(user: User = Depends(signed_in)):
    """What this local copy is really using. Every value is read from the running parts, none is written here for show."""
    if user.role not in ("admin", "compliance"):
        raise ApiError(403, "not_allowed", f"Your role ({user.role}) cannot open this page.")
    X.model_answers = MODEL_CONNECTED and await asyncio.to_thread(_model_answers)
    try:
        workflow = await asyncio.wait_for(X.temporal.service_client.check_health(), 3)
    except Exception:
        workflow = False
    events, traffic = sorted(STORE.events, key=lambda e: e["created_at"], reverse=True)[:100], guard.summary()
    documents = sum(len(f["documents"]) for f in STORE._cases.values())
    return {
        "users": [{**await me(u), **_access(u)} for u in USERS.values()], "can_remove": len(people.key()) >= people.MIN_KEY,
        "approvers": [{"decision_type": t, "roles": sorted(roles)} for t, roles in rule_settings.APPROVER_ROLES.items()],
        "events": [_with_time(e) for e in events],
        "settings": [*({"name": f"Time limit in {place}", "value": f"{days:,} days from the loss"} for place, days in rule_settings.LIMITATION_DAYS.items()),
                     {"name": "An approval expires after", "value": f"{APPROVAL_DAYS} days"},
                     *({"name": f"Settlement limit, {role}", "value": sample_cases.format_inr(limit)} for role, limit in SETTLEMENT_LIMITS.items()),
                     {"name": "Sign-in", "value": {"password": "Email and password", "code": "A code by Gmail", "microsoft": "Microsoft (Entra ID)"}.get(LOGIN, "Choose a person, no password") + (", or Microsoft (Entra ID)" if _microsoft_on() and LOGIN != "microsoft" else "")},
                     {"name": "Wait for a reply before a reminder", "value": f"{settings.REPLY_WAIT_DAYS} days"},
                     {"name": "Reminders at most", "value": str(settings.MAX_REMINDERS)},
                     {"name": "Agents start after the last document", "value": f"{START_WAIT_SECONDS:g} seconds"},
                     {"name": "Largest file", "value": f"{MAX_FILE_BYTES // 1024 // 1024} MB"}],
        "services": [{"name": "API", "ok": not traffic["errors"], "state": "Running" if not traffic["errors"] else "Had errors",
                      "note": f"In the last hour: {traffic['requests']:,} requests. 95 of 100 took {traffic['p95_ms']} ms or less. {traffic['errors']} errors, {traffic['refused']} refused because they came too often."},
                     *_saved_lines(), *_backup_line(),
                     {"name": "Workflow", "ok": bool(workflow), "note": f"{len(X.started | (set(X.samples) & set(STORE._cases)))} cases started." if workflow else "It does not answer."},
                     {"name": "AI model", "ok": X.model_answers, "note": "It answers." if X.model_answers else
                      "It does not answer. Sample claims still work, new claims do not." if MODEL_CONNECTED else "None is set. Sample claims still work, new claims do not."},
                     {"name": "Letters", "ok": True, "note": f"{len(X.systems.mailbox.received)} sent to the demo inbox."},
                     {"name": "Documents", "ok": True, "note": f"{documents} saved on this computer. They are still here after a restart." if X.disk else f"{documents} kept in memory. They are lost when the API stops."}, *await remote.status()],
        "tools": remote.tools()}


# ------------------------------------------------------------------ Ask RecoverAI (PROPOSED by role A)

class Question(Strict):
    question: str = Field(min_length=2, max_length=400)
    case_id: str | None = Field(default=None, max_length=40)  # the case that is open on the screen
    before: str | None = Field(default=None, max_length=400)  # the question before this one
    talk: str | None = Field(default=None, pattern=r"^[\w-]{8,40}$")  # one number for each talk, made by the page


async def _for_assistant(case_id: str, user: User) -> dict[str, Any]:
    """One case for the assistant, from the same functions the pages use."""
    f = _case_file(case_id)
    limit = rule_inputs.compute(f)["limitation_date"]
    proposals = {p["id"]: p for p in f["proposals"]}
    fault = next((p["output"].get("third_party_fault_pct") for p in reversed(f["proposals"]) if p["agent"] == "liability"), None)
    checked = next((p["output"].get("checklist") for p in reversed(f["proposals"]) if p["agent"] == "liability"), None)
    return {"file": f, "name": next((p["name"] for p in f["parties"] if p["role"] == "third_party"), None), "step": _next_step(case_id, f, user), "fault_idea": fault,
            "limit": limit, "days_left": (date.fromisoformat(limit) - date.today()).days if limit else None, "papers": desk.papers(f, checked), "cautions": _cautions(case_id),
            "insights": await _insights(case_id, user), "warning": next((X.warnings[p] for p in reversed(proposals) if p in X.warnings), None),
            "money": {x["key"]: x["amount_minor"] for x in (await valuation(case_id, user))["lines"]}, "offer": (await extras(case_id, user))["offer"], "agreement": _agreement(case_id), "talk": (await case_letters(case_id, user))["talk"],
            "decisions": [{"by": e["actor"], "at": e["created_at"], "decision": e["details"]["decision"], "reason": e["details"].get("reason") or "", "what": DECISION_TITLES.get(proposals[e["details"]["proposal_id"]]["decision_type"], "Decision")}
                          for e in reversed(STORE.events) if e["case_id"] == case_id and e["action"] == "decision_recorded" and e["details"]["proposal_id"] in proposals]}


async def _world(user: User) -> dict[str, Any]:
    """Only what this role can open anyway. Nothing about claims is even read for the admin."""
    world: dict[str, Any] = {"users": _people(), "cases": [], "totals": None, "day": None, "system": None, "seal": None}
    if user.role != "admin":
        world["cases"] = [await _for_assistant(c, user) for c in list(STORE._cases)]
        world["totals"] = await metrics(user)
    if user.role in ("specialist", "manager", "legal", "finance"):
        world["day"] = await my_day(user)
    if user.role in ("admin", "compliance"):
        seen = await admin_overview(user)
        world["system"], world["seal"] = {k: seen[k] for k in ("users", "services", "settings")}, await check_history(user)
    return world


@app.get("/assistant")
async def assistant_hello(case_id: str | None = None, user: User = Depends(signed_in)):
    """What the assistant says about itself, and the questions for this role."""
    return assistant.hello(user, case_id if user.role != "admin" and case_id in STORE._cases else None)


@app.post("/assistant/ask")
async def ask_assistant(body: Question, user: User = Depends(signed_in)):
    """Answers from the papers and records this person may see. It changes nothing."""
    model = ConnectedModel() if MODEL_CONNECTED and X.model_answers else None
    return await chat_graph.answer(user, body.question.strip(), (body.before or "").strip() or None, body.case_id, await _world(user), model, body.talk)


@app.get("/guides")
async def my_guides(user: User = Depends(signed_in)):
    """The company guides of this role, and the names of the others."""
    return {"items": [{"id": g.id, "title": g.title, "about": g.about, "mine": user.role in g.roles, "roles": g.roles,
                       "parts": [{"key": key, "title": title} for key, title, _ in g.parts] if user.role in g.roles else []} for g in guides.everything()]}


@app.get("/guides/{guide_id}")
async def one_guide(guide_id: str, user: User = Depends(signed_in)):
    g = next((g for g in guides.everything() if g.id == guide_id), None)
    if g is None:
        raise ApiError(404, "not_found", "There is no such guide.")
    if user.role not in g.roles:
        raise ApiError(403, "not_allowed", f"This guide is not for your role ({user.role}).")
    return {"id": g.id, "title": g.title, "about": g.about, "roles": g.roles, "parts": [{"key": key, "title": title, "text": text} for key, title, text in g.parts]}


@app.get("/metrics", include_in_schema=False)
async def for_prometheus():
    """Only counts and totals. The website does not pass this on, so only Prometheus inside Docker can read it."""
    m = await metrics()
    files = [STORE.case_file(c) for c in list(STORE._cases)]
    watch.cases([f["case"]["stage"] for f in files], sum(p["status"] == "pending" for f in files for p in f["proposals"]), m["recovered_minor"], m["open_recoverable_minor"],
                await asyncio.to_thread(_model_answers) if MODEL_CONNECTED else None)
    return watch.answer_of_the_api()


@app.get("/health")
async def health():
    return {"status": "ok", "model": ("connected" if X.model_answers else "set, but it does not answer") if MODEL_CONNECTED else "prepared answers for the sample cases only"}


# The chapters of the Swagger page. The first match counts.
CHAPTERS = (("Sign in", ("/login", "/logout", "/me")), ("Settlement and court", ("/cases/{case_id}/agreement", "/cases/{case_id}/court", "/cases/{case_id}/offers", "/proposals/{proposal_id}/sign")),
            ("Papers", ("/cases/{case_id}/documents", "/cases/{case_id}/papers", "/cases/{case_id}/read-again", "/documents")), ("Decisions", ("/proposals", "/cases/{case_id}/try-again", "/cases/{case_id}/fault-share")),
            ("Ask RecoverAI", ("/assistant", "/guides")), ("The other side", ("/other-side", "/webhooks", "/fonts")), ("Admin", ("/admin", "/history", "/cheat", "/health")),
            ("Numbers and reports", ("/insights", "/metrics", "/reporting", "/finder", "/my-day", "/notifications")), ("Cases", ("/cases", "/claims")))
for _route in app.routes:
    if isinstance(_route, APIRoute):
        _route.tags = [next((name for name, starts in CHAPTERS if _route.path.startswith(starts)), "Other")]
app.openapi_tags = [{"name": name} for name in ("Sign in", "Cases", "Papers", "Decisions", "Settlement and court", "The other side", "Ask RecoverAI", "Numbers and reports", "Admin")]


if __name__ == "__main__":
    import uvicorn
    _load_settings("AZURE_STORAGE_", "REMOVE_PERSON_KEY", "LOGIN_MODE", "GMAIL_", "ENTRA_", "AZURE_DOCUMENT_INTELLIGENCE_")  # only here, so a test never sends a paper to the real account
    DATA_DIR = Path(os.environ.get("DATA_DIR") or Path(__file__).parent / "data")
    LOGIN = login.mode()
    guard.start_log()
    guard.limits.on = os.environ.get("RATE_LIMITS") != "off"  # off only for speed_test.py
    print("AI model:", "connected" if MODEL_CONNECTED else "none, using prepared answers for the sample cases only")
    if not remote.on():  # in Docker the website shows this page
        print("The other side (inbox, reply, pay): http://localhost:8000/other-side")
    uvicorn.run(app, host=os.environ.get("API_HOST", "127.0.0.1"), port=int(os.environ.get("API_PORT", "8000")), log_level="warning", loop=EVENT_LOOP)
