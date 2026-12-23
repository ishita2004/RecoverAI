"""The sample claim through the real Temporal workflow, with stub agents and the
real connectors app (in-process). Uses Temporal's time-skipping test server.

Skipped if the test server cannot start (it is fetched by the Temporal SDK
on first use).
"""

import asyncio
import uuid
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from temporalio.testing import WorkflowEnvironment
from temporalio.worker import Worker

from connectors.app import create_app
from connectors.mock_systems import MockSystems
from connectors.payload_hash import payload_hash
from connectors.records import Approval, InMemoryRecords, Proposal, User
from worker import activities, settings
from worker.case_store import SAMPLE_CASE_ID, STORE
from worker.workflow import RecoveryCaseWorkflow


class Harness:
    def __init__(self, env, handle):
        self.env, self.handle = env, handle
        self.records = InMemoryRecords()
        self.systems = MockSystems()
        for u in [User("U-1", "s@example.test", "Spec", "specialist", 0),
                  User("U-4", "f@example.test", "Fin", "finance", 0)]:
            self.records.users[u.id] = u
        app = create_app(self.records, self.systems, mock_endpoints=True)
        activities.CONNECTORS_TRANSPORT = httpx.ASGITransport(app=app)
        self._n = 0

    async def stage(self):
        return await self.handle.query(RecoveryCaseWorkflow.current_stage)

    async def wait_for_pending(self, decision_type, timeout=20.0):
        for _ in range(int(timeout * 20)):
            for p in STORE.case_file(SAMPLE_CASE_ID)["proposals"]:
                if p["decision_type"] == decision_type and p["status"] == "pending":
                    return p
            await asyncio.sleep(0.05)
        raise AssertionError(f"no pending {decision_type}; stage {await self.stage()}")

    async def wait_for_stage(self, stage, timeout=20.0):
        for _ in range(int(timeout * 20)):
            if await self.stage() == stage:
                return
            await asyncio.sleep(0.05)
        raise AssertionError(f"stage is {await self.stage()}, expected {stage}")

    async def decide(self, proposal, approver="U-1", decision="approve"):
        """What B's api does: store the decision and approval, then signal the workflow."""
        self._n += 1
        approval_id = f"A-{self._n}"
        STORE.record_decision(proposal["id"], decision)
        payload = STORE.proposal(proposal["id"])["output"]
        self.records.proposals[proposal["id"]] = Proposal(
            proposal["id"], SAMPLE_CASE_ID, proposal["agent"], proposal["decision_type"], payload, "approved")
        self.records.approvals[approval_id] = Approval(
            approval_id, proposal["id"], approver, decision, "ok", payload_hash(payload),
            datetime.now(UTC) + timedelta(days=7))
        await self.handle.signal(RecoveryCaseWorkflow.decision_recorded,
                                 {"proposal_id": proposal["id"], "approval_id": approval_id, "decision": decision})


@pytest.fixture
def fresh_store():
    STORE.__init__()
    yield
    activities.CONNECTORS_TRANSPORT = None


async def _start_env():
    try:
        return await WorkflowEnvironment.start_time_skipping()
    except Exception as exc:  # no network or unsupported platform
        pytest.skip(f"Temporal test server unavailable: {exc}")


def test_sample_claim_runs_from_start_to_close(fresh_store):
    async def scenario():
        env = await _start_env()
        async with env:
            queue = f"test-{uuid.uuid4()}"
            async with Worker(env.client, task_queue=queue, workflows=[RecoveryCaseWorkflow],
                              activities=activities.ALL):
                handle = await env.client.start_workflow(
                    RecoveryCaseWorkflow.run, SAMPLE_CASE_ID, id=f"case-{SAMPLE_CASE_ID}", task_queue=queue)
                h = Harness(env, handle)

                await h.decide(await h.wait_for_pending("fault_split"))        # specialist confirms 70
                await h.decide(await h.wait_for_pending("demand_issue"))       # specialist approves letter
                await h.wait_for_stage("negotiate")

                inbox = h.systems.mailbox.received
                assert len(inbox) == 1
                assert inbox[0]["payload"]["amount_minor"] == 12600000

                # No reply in time -> one reminder, using the demand's approval.
                await env.sleep(timedelta(days=settings.REPLY_WAIT_DAYS + 1))
                for _ in range(200):
                    if len(inbox) == 2:
                        break
                    await asyncio.sleep(0.05)
                assert inbox[1]["action_type"] == "send_reminder"

                # Full payment arrives -> payment agent -> closed.
                STORE.add_payment(SAMPLE_CASE_ID, {"id": "PY-1", "case_id": SAMPLE_CASE_ID,
                                                   "bank_reference": "UTR-DEMO-1", "amount_minor": 12600000,
                                                   "currency": "INR", "match_status": None})
                await handle.signal(RecoveryCaseWorkflow.payment_received, {"payment_id": "PY-1"})
                assert await handle.result() == "closed"

        case = STORE.case_file(SAMPLE_CASE_ID)["case"]
        assert case["stage"] == "closed"
        assert case["recoverable_minor"] == 12600000
        assert case["expected_net_minor"] == 6760000

    asyncio.run(scenario())


def test_refused_send_holds_the_case(fresh_store):
    async def scenario():
        env = await _start_env()
        async with env:
            queue = f"test-{uuid.uuid4()}"
            async with Worker(env.client, task_queue=queue, workflows=[RecoveryCaseWorkflow],
                              activities=activities.ALL):
                handle = await env.client.start_workflow(
                    RecoveryCaseWorkflow.run, SAMPLE_CASE_ID, id=f"case-{SAMPLE_CASE_ID}", task_queue=queue)
                h = Harness(env, handle)
                await h.decide(await h.wait_for_pending("fault_split"))
                # Finance has no authority for a demand: connectors refuse, nothing is sent.
                await h.decide(await h.wait_for_pending("demand_issue"), approver="U-4")
                for _ in range(100):
                    if any(e["action"] == "action_result" for e in STORE.events):
                        break
                    await asyncio.sleep(0.05)
                assert h.systems.mailbox.received == []
                assert await h.stage() == "demand"
                result = next(e for e in STORE.events if e["action"] == "action_result")
                assert result["details"]["status"] == "refused"
                await handle.terminate()

    asyncio.run(scenario())


class SampleModel:
    """Scripted answers (C1's fixture) for the four earlier agents; for letters, it cites
    the first sourced fact it is shown, as a well-behaved model would."""

    name = "scripted-model"

    def __init__(self):
        from agents.fixtures import sample_model_answers
        self.answers = sample_model_answers()

    async def complete_json(self, prompt_id, system, user):
        import re
        agent = prompt_id.split("-")[0]
        if agent != "negotiation":
            return self.answers[agent]
        fact_id, doc, page = re.search(r'"id": "(F-\d+)",\s*"document_id": "(D-\d+)",\s*"page": (\d+)', user).groups()
        return {"letter_body": f"The police found the third party failed to give way ({doc}, page {page}). "
                               "Please pay {{amount}}.", "fact_ids": [fact_id]}


def test_sample_claim_with_all_six_real_agents(fresh_store, monkeypatch):
    from agents.llm import set_model_client

    monkeypatch.setattr(settings, "REAL_AGENTS",
                        {"detection", "eligibility", "liability", "valuation", "negotiation", "payment"})
    set_model_client(SampleModel())

    async def scenario():
        env = await _start_env()
        async with env:
            queue = f"test-{uuid.uuid4()}"
            async with Worker(env.client, task_queue=queue, workflows=[RecoveryCaseWorkflow],
                              activities=activities.ALL):
                handle = await env.client.start_workflow(
                    RecoveryCaseWorkflow.run, SAMPLE_CASE_ID, id=f"case-{SAMPLE_CASE_ID}", task_queue=queue)
                h = Harness(env, handle)
                await h.decide(await h.wait_for_pending("fault_split"))
                await h.decide(await h.wait_for_pending("demand_issue"))
                await h.wait_for_stage("negotiate")
                letter = h.systems.mailbox.received[0]["payload"]
                assert letter["amount_minor"] == 12600000 and "₹1,26,000" in letter["letter_text"]

                STORE.add_payment(SAMPLE_CASE_ID, {"id": "PY-1", "case_id": SAMPLE_CASE_ID,
                                                   "bank_reference": "UTR-DEMO-1", "amount_minor": 12600000,
                                                   "currency": "INR", "match_status": None})
                await handle.signal(RecoveryCaseWorkflow.payment_received, {"payment_id": "PY-1"})
                assert await handle.result() == "closed"

    try:
        asyncio.run(scenario())
    finally:
        set_model_client(None)
    models = {p["agent"]: p["versions"]["model"] for p in STORE.case_file(SAMPLE_CASE_ID)["proposals"]}
    assert models == {"detection": "scripted-model", "eligibility": "scripted-model", "liability": "scripted-model",
                      "valuation": "scripted-model", "negotiation": "scripted-model", "payment": "none"}
