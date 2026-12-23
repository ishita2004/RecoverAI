"""TEMPORARY local API, so the web app can run against the team's real code before
role B's apps/api exists. Not the final API. Local use only. Written by role A.

One process runs everything, with no Docker:
  - this API (contract 1.0, port 8000)
  - a local Temporal server and role D's real worker and workflow
  - role D's real connectors app, called in-process, with its mock inbox
  - role C's six real agents
All records are kept in memory (role D's CaseStore) and are lost on restart.

Cases at the start:
  - C-1042, the team's shared sample claim, starts from the beginning
  - ten more invented cases from sample_cases.py, already at different stages.
    They went through the same workflow, rules, agents and connectors. Only then
    their times are moved into the past, before the first request is answered.

AI model: if MODEL_BASE_URL is set, C-1042 and imported claims use that model. If
not, C-1042 uses role C's prepared answers, and imported claims are blocked with a
clear message. The ten sample cases always use prepared answers, never the model.

Delete this folder when apps/api is ready.
"""

import asyncio
import contextvars
import copy
import logging
import os
import re
import secrets
import sys
from contextlib import asynccontextmanager
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any, Literal

ROOT = Path(__file__).resolve().parents[3]
sys.path[:0] = [str(Path(__file__).parent), str(ROOT), str(ROOT / "packages"), str(ROOT / "apps/worker"), str(ROOT / "apps/connectors")]


def _load_model_settings() -> None:
    """Read only the MODEL_* lines of the git-ignored .env file. Values are never printed."""
    env = ROOT / ".env"
    if env.exists():
        for line in env.read_text(encoding="utf-8-sig").splitlines():
            key, sep, value = line.strip().partition("=")
            if sep and key.startswith("MODEL_") and value.strip():
                os.environ.setdefault(key, value.strip().strip("\"'"))


_load_model_settings()
os.environ["REAL_AGENTS"] = "detection,eligibility,liability,valuation,negotiation,payment"

import httpx  # noqa: E402
from fastapi import Depends, FastAPI, File, Form, Header, Request, UploadFile  # noqa: E402
from fastapi.exceptions import RequestValidationError  # noqa: E402
from fastapi.middleware.cors import CORSMiddleware  # noqa: E402
from fastapi.responses import HTMLResponse, JSONResponse, Response  # noqa: E402
from pydantic import BaseModel, ConfigDict, Field  # noqa: E402
from temporalio.testing import WorkflowEnvironment  # noqa: E402
from temporalio.worker import Worker  # noqa: E402

from agents.fixtures import sample_model_answers  # noqa: E402
from agents.llm import ModelError, set_model_client  # noqa: E402
from connectors.app import create_app  # noqa: E402
from connectors.mock_systems import MockSystems  # noqa: E402
from connectors.payload_hash import payload_hash  # noqa: E402
from connectors.records import Approval, InMemoryRecords, Proposal, User  # noqa: E402
from documents.reader import OcrNotAvailable, UnsupportedDocumentType, checksum, read_pages  # noqa: E402
from packages.rules import may_approve, percent_of, recoverable  # noqa: E402
import sample_cases  # noqa: E402
import team_fixes  # noqa: E402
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
log = logging.getLogger("recoverai.local_api")

# Authority limits are undecided, so all are 0.
USERS = {u.id: u for u in (User(f"U-{i}", f"{name.split()[0].lower()}@example.com", name, role, 0) for i, (name, role) in enumerate(
    [("Asha Menon", "specialist"), ("Imran Shaikh", "manager"), ("Leela Nair", "legal"),
     ("Tom Dsouza", "finance"), ("Priya Das", "compliance"), ("Dev Rao", "admin")], start=1))}

# ------------------------------------------------------------------ the agents' model

_current_case: contextvars.ContextVar[str] = contextvars.ContextVar("current_case", default="")
_current_run: contextvars.ContextVar[dict[str, Any] | None] = contextvars.ContextVar("current_run", default=None)


class PreparedAnswers:
    """Role C's prepared answers for C-1042, and ours for the sample cases. Any other case needs a real model."""

    name = "prepared-answers (no AI model)"

    def __init__(self) -> None:
        self.answers = sample_model_answers()

    async def complete_json(self, prompt_id: str, system: str, user: str) -> dict[str, Any]:
        if sample := X.samples.get(_current_case.get()):
            return sample_cases.answer(sample, prompt_id, user)
        if _current_case.get() != SAMPLE_CASE_ID:
            raise ModelError("No AI model is connected. Set MODEL_BASE_URL, MODEL_NAME and MODEL_API_KEY in .env")
        agent = prompt_id.split("-")[0]
        if agent != "negotiation":
            return copy.deepcopy(self.answers[agent])
        found = re.search(r'"id": "(F-\d+)",\s*"document_id": "(D-\d+)",\s*"page": (\d+)', user)
        if not found:
            raise ModelError("No fact to use in the letter")
        fact, document, page = found.groups()
        opening = ("Thank you for your reply. We have read it and our position has not changed."
                   if "reply" in prompt_id else "We have paid our customer for the damage caused in this accident.")
        return {"fact_ids": [fact], "disputed_points": [], "letter_body": (
            f"Dear Sir or Madam,\n\n{opening}\n\nThe police found that your insured failed to give way at the junction "
            f"({document}, page {page}). Your insured was responsible for {{{{fault_pct}}}} of the loss. "
            "We ask you to pay {{amount}}.\n\nYours faithfully,\nRecovery team")}


class ModelForCase:
    """The connected model, if there is one, for every case except the sample cases."""

    def __init__(self) -> None:
        self.prepared = PreparedAnswers()
        self.connected = ConnectedModel() if MODEL_CONNECTED else None

    def _choose(self) -> Any:
        return self.connected if self.connected and _current_case.get() not in X.samples else self.prepared

    @property
    def name(self) -> str:
        return self._choose().name

    async def complete_json(self, prompt_id: str, system: str, user: str) -> dict[str, Any]:
        return await self._choose().complete_json(prompt_id, system, user)


_run_agent = agent_calls.run_agent


def _documents_read(agent: str, data: dict[str, Any]) -> list[dict[str, str]]:
    """What this agent is given to read. It follows role C's agents."""
    case_file, rules = data["case_file"], data["rule_results"]
    ids = {d["id"] for d in case_file["documents"]}
    if agent == "payment" or (agent == "eligibility" and (rules["limitation_date"] is None or rules["limitation_passed"])):
        ids = set()  # these answers come from the fixed rules alone
    elif agent == "negotiation":  # it gets the approved facts, and the letter it must answer
        ids = {f["document_id"] for f in case_file["facts"]} | {case_file.get("reply_document_id")}
    return [{"id": d["id"], "type": d["type"]} for d in case_file["documents"] if d["id"] in ids]


async def _run_agent_with_case(agent: str, data: dict[str, Any]) -> dict[str, Any]:
    """Also notes who is working now. _save_full_proposal, called next in the same task, notes the end."""
    case_id = data["case_id"]
    run = {"agent": agent, "started_at": datetime.now(UTC).isoformat(), "documents": _documents_read(agent, data)}
    _current_case.set(case_id)
    _current_run.set(run)
    X.running[case_id] = run
    try:
        return await _run_agent(agent, data)
    finally:  # also when the agent fails or is stopped
        X.running.pop(case_id, None)


# ------------------------------------------------------------------ records the worker's store does not keep

class Extra:
    """Kept beside role D's CaseStore: full agent outputs, files and approvals."""

    def __init__(self) -> None:
        self.outputs: dict[str, dict[str, Any]] = {}      # proposal_id -> full AgentOutput
        self.files: dict[str, tuple[bytes, str]] = {}     # document_id -> bytes, content type
        self.created: dict[str, str] = {}                 # case_id -> time
        self.closed: dict[str, str] = {}
        self.samples: dict[str, sample_cases.Sample] = {s.id: s for s in sample_cases.all_cases(date.today())}
        self.running: dict[str, dict[str, Any]] = {}      # case_id -> the agent run going on now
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
_save_proposal, _update_case = STORE.save_proposal, STORE.update_case


def _save_full_proposal(case_id: str, agent: str, decision_type: str | None, output: dict[str, Any]) -> str:
    pid = _save_proposal(case_id, agent, decision_type, output)
    X.outputs[pid] = copy.deepcopy(output)
    if run := _current_run.get():
        X.runs.setdefault(case_id, []).append({"agent": agent, "proposal_id": pid, "status": output["status"], "started_at": run["started_at"],
                                               "finished_at": datetime.now(UTC).isoformat(), "documents": run["documents"]})
    proposal = output["proposal"]
    case_file = STORE._cases[case_id]
    if agent == "payment" and proposal:
        _row(case_file["payments"], proposal["payment_id"])["match_status"] = proposal["match"]
        if proposal["match"] == "full" and output["status"] == "ready":
            _count_payment(case_id, proposal["payment_id"])
    if agent == "detection" and proposal.get("third_party_name") and not any(p["role"] == "third_party" for p in case_file["parties"]):
        # OPEN (Q-O1): an imported claim has no party details, so the name the Find agent found is used.
        case_file["parties"].append({"id": STORE._next("PT"), "case_id": case_id, "role": "third_party",
                                     "name": proposal["third_party_name"], "insurer": None, "contact": None})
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
    X.started.add(case_id)
    await X.temporal.start_workflow(RecoveryCaseWorkflow.run, case_id, id=f"case-{case_id}", task_queue=X.queue)


async def _start_after_wait(case_id: str) -> None:
    await asyncio.sleep(START_WAIT_SECONDS)
    while X.reading.get(case_id):  # a scan can take longer than the wait
        await asyncio.sleep(0.2)
    X.starting.pop(case_id, None)
    await _start_workflow(case_id)


async def _signal(case_id: str, name: str, data: dict[str, Any]) -> None:
    await X.temporal.get_workflow_handle(f"case-{case_id}").signal(name, data)


# ------------------------------------------------------------------ the ten sample cases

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
        "claim": {"id": f"CL-{number}", "loss_type": "motor_damage", "loss_date": (date.today() - timedelta(days=s.loss_days_ago)).isoformat(),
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
            await record_decision(event["details"]["proposal_id"], DecisionRequest(decision="approve", reason=step.text, changed_output=None),
                                  USERS[DECIDES.get(step.decision_type, "U-1")])
        else:
            await _newest_event(s.id, _other_sides_turn)
            if step.action == "reply":
                await receive_reply(ReplyIn(case_id=s.id, text=step.text))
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


@asynccontextmanager
async def lifespan(_: FastAPI):
    STORE.__init__()
    STORE._counter = FIRST_ID
    X.__init__()
    team_fixes.apply()
    STORE.save_proposal, STORE.update_case = _save_full_proposal, _update_case_and_time
    agent_calls.run_agent = _run_agent_with_case
    set_model_client(ModelForCase())
    activities.CONNECTORS_TRANSPORT = httpx.ASGITransport(app=create_app(X.records, X.systems))
    async with await WorkflowEnvironment.start_local() as env:
        X.temporal = env.client
        async with Worker(env.client, task_queue=X.queue, workflows=[RecoveryCaseWorkflow], activities=activities.ALL):
            await asyncio.gather(*(_prepare_or_drop(s) for s in X.samples.values()))
            await _start_workflow(SAMPLE_CASE_ID)
            yield
            for task in X.starting.values():
                task.cancel()


app = FastAPI(title="RecoverAI temporary local API", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173"], allow_methods=["GET", "POST"],
                   allow_headers=["Authorization", "Content-Type"])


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


def signed_in(authorization: str = Header("")) -> User:
    """Mock login: the token is 'mock-<user id>'. Anyone on this computer can use it."""
    user = USERS.get(authorization.removeprefix("Bearer mock-"))
    if user is None or not authorization.startswith("Bearer mock-"):
        raise ApiError(401, "not_signed_in", "Please sign in again.")
    return user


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


@app.get("/me")
async def me(user: User = Depends(signed_in)):
    return {"id": user.id, "email": user.email, "name": user.name, "role": user.role,
            "authority_limit_minor": user.authority_limit_minor, "created_at": _z(STARTED)}


@app.get("/cases")
async def list_cases(_: User = Depends(signed_in)):
    # Q-O10 is open: highest expected net first, then nearest time limit; unknown last.
    cases = [_case(STORE.case_file(c)) for c in list(STORE._cases)]
    cases.sort(key=lambda c: (c["expected_net_minor"] is None, -(c["expected_net_minor"] or 0), c["limitation_date"] or "9999"))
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


@app.get("/cases/{case_id}/proposals")
async def list_proposals(case_id: str, _: User = Depends(signed_in)):
    rows = []
    for p in _case_file(case_id)["proposals"]:
        # Q-O6 is open: `output` is the full AgentOutput, with the approved proposal inside it.
        rows.append({k: p[k] for k in ("id", "case_id", "agent", "decision_type", "versions", "status")}
                    | {"output": {**X.outputs[p["id"]], "proposal": p["output"]}, "created_at": _z(p["created_at"])})
    return _page(rows)


# The next two are PROPOSED by role A, not in contract 1.0. Their fields are in src/api/types.ts.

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
            "runs": [{**r, "started_at": _z(r["started_at"]), "finished_at": _z(r["finished_at"])} for r in X.runs.get(case_id, [])]}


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


def _add_document(case_id: str, data: bytes, content_type: str, doc_type: str, actor: str) -> dict[str, Any]:
    doc_id = STORE._next("D")
    try:
        pages = [p.model_dump() for p in read_pages(doc_id, data, content_type)]
    except (UnsupportedDocumentType, OcrNotAvailable) as e:
        raise ApiError(400, "invalid_request", str(e)) from None
    except Exception:  # a broken or fake file
        raise ApiError(400, "invalid_request", "This file could not be read.") from None
    row = {"id": doc_id, "case_id": case_id, "storage_key": f"local/{case_id}/{doc_id}", "type": doc_type, "checksum": checksum(data)}
    X.files[doc_id] = (data, content_type)
    STORE.add_document(case_id, {**row, "pages": pages})
    STORE.add_event(case_id, actor, "document_added", {"document_id": doc_id, "type": doc_type})
    return row


@app.post("/cases/{case_id}/documents", status_code=201)
async def add_document(case_id: str, file: UploadFile = File(), type: str = Form(min_length=1, max_length=60), user: User = Depends(signed_in)):
    _case_file(case_id)
    data = await file.read(MAX_FILE_BYTES + 1)
    if len(data) > MAX_FILE_BYTES:
        raise ApiError(400, "invalid_request", "The file is larger than 10 MB.")
    # Reading a scan can take a few seconds, so it runs outside the main loop.
    X.reading[case_id] = X.reading.get(case_id, 0) + 1
    try:
        row = await asyncio.to_thread(_add_document, case_id, data, (file.content_type or "").split(";")[0].lower(), type, user.id)
    finally:
        X.reading[case_id] -= 1
    if case_id not in X.started:
        if waiting := X.starting.pop(case_id, None):
            waiting.cancel()
        X.starting[case_id] = asyncio.create_task(_start_after_wait(case_id))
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
    raise ApiError(404, "not_found", "This document does not exist.")


EDITABLE = {"liability": "third_party_fault_pct", "negotiation": "letter_text"}


@app.post("/proposals/{proposal_id}/decision", status_code=201)
async def record_decision(proposal_id: str, body: DecisionRequest, user: User = Depends(signed_in)):
    # No `await` before the decision is stored, so two clicks cannot both be accepted.
    p = _find_proposal(proposal_id)
    if p["status"] != "pending":
        raise ApiError(409, "conflict", "A decision was already recorded for this suggestion.")
    payload = p["output"]
    if not may_approve(user.role, user.authority_limit_minor, p["decision_type"], payload.get("amount_minor", 0)):
        raise ApiError(403, "not_allowed", f"Your role ({user.role}) cannot decide this. Nothing was changed.")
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
        elif p["decision_type"] == "payment_mismatch" and payload["match"] in ("partial", "full"):
            _count_payment(case_id, payload["payment_id"])
    STORE.add_event(case_id, user.id, "decision_recorded", {"proposal_id": proposal_id, "decision": body.decision, "reason": body.reason})
    await _signal(case_id, "decision_recorded", {"proposal_id": proposal_id, "approval_id": approval.id, "decision": body.decision})
    return {**approval.__dict__, "expires_at": _z(approval.expires_at.isoformat()), "created_at": _z(now.isoformat())}


OPEN_STAGES = ("detect", "check", "prove", "value", "demand", "negotiate", "payment")


def _last_months(count: int) -> list[str]:
    """The last months as YYYY-MM in UTC, oldest first."""
    now = datetime.now(UTC)
    this_month = now.year * 12 + now.month - 1
    return [f"{m // 12}-{m % 12 + 1:02d}" for m in range(this_month - count + 1, this_month + 1)]


@app.get("/metrics/portfolio")
async def metrics(_: User = Depends(signed_in)):
    # Q-O2 is open. These names are role A's proposal, see src/api/types.ts.
    files = [STORE.case_file(c) for c in list(STORE._cases)]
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


# ------------------------------------------------------------------ the pretend other side, for demos

@app.get("/other-side", response_class=HTMLResponse)
async def other_side():
    return HTMLResponse((Path(__file__).parent / "other_side.html").read_text(encoding="utf-8"),
                        headers={"X-Frame-Options": "DENY"})


def _letter_case(message: dict[str, Any]) -> str:
    approval = X.records.approvals[message["unique_key"].split(":")[1]]
    return X.records.proposals[approval.proposal_id].case_id


@app.get("/other-side/inbox")
async def inbox():
    letters = [{"case_id": _letter_case(m), "type": m["action_type"], "text": m["payload"]["letter_text"],
                "amount_minor": m["payload"]["amount_minor"], "received_at": _z(m["received_at"])} for m in X.systems.mailbox.received]
    return _page(sorted(letters, key=lambda x: x["received_at"], reverse=True))


# Same actions as the webhooks, without the secret, so the demo page never holds it.
# Browsers on other sites cannot call these: JSON needs CORS, which only allows the web app.
@app.post("/other-side/reply", status_code=202)
async def demo_reply(body: ReplyIn):
    return await receive_reply(body)


@app.post("/other-side/payment", status_code=202)
async def demo_payment(body: PaymentIn):
    # The rules have no answer yet for a payment above the balance (role D), so the demo page refuses it.
    _waiting_for_other_side(body.case_id)
    f = STORE.case_file(body.case_id)
    waiting = {p["output"].get("payment_id") for p in f["proposals"] if p["status"] == "pending" and p["decision_type"] == "payment_mismatch"}
    unsettled = sum(p["amount_minor"] for p in f["payments"] if p["match_status"] == "not_checked" or p["id"] in waiting)
    room = (f["case"]["recoverable_minor"] or 0) - unsettled
    if body.amount_minor > room:
        raise ApiError(409, "conflict", f"This is too much. Only Rs {room // 100:,} is still open on this case.")
    return await receive_payment(body)


@app.get("/health")
async def health():
    return {"status": "ok", "model": "connected" if MODEL_CONNECTED else "prepared answers for the sample cases only"}


if __name__ == "__main__":
    import uvicorn
    print("AI model:", "connected" if MODEL_CONNECTED else "none, using prepared answers for the sample cases only")
    print("The other side (inbox, reply, pay): http://localhost:8000/other-side")
    uvicorn.run(app, host="127.0.0.1", port=8000, log_level="warning")
