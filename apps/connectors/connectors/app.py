"""Connectors service (port 8001). Owner: D.

The only service that reaches insurer systems (Rule 4). It refuses any
outbound action without a valid approval and never sends the same
`unique_key` twice.

    POST /actions   {"approval_id", "action_type", "unique_key", "payload"}
                 -> {"status": "sent" | "refused" | "failed", "reason": str | None}
"""

from __future__ import annotations

import os
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any, Literal

from fastapi import FastAPI, Response
from fastapi.responses import JSONResponse
from prometheus_client import CONTENT_TYPE_LATEST, Counter, generate_latest
from pydantic import BaseModel, ConfigDict

from connectors.guard import check_action
from connectors.mock_systems import MockSystems
from connectors.records import ActionLog, ActionRecord, InMemoryRecords, Records

ACTIONS = Counter("connectors_actions_total", "Outbound actions by type and result", ["action_type", "status"])


class ActionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    approval_id: str
    action_type: Literal["send_demand", "send_reminder", "send_reply", "update_claim", "post_payment"]
    unique_key: str
    payload: dict[str, Any]


class ActionResult(BaseModel):
    status: Literal["sent", "refused", "failed"]
    reason: str | None


def create_app(
    records: Records | None = None,
    systems: MockSystems | None = None,
    clock: Callable[[], datetime] = lambda: datetime.now(UTC),
    mock_endpoints: bool | None = None,
) -> FastAPI:
    records = records if records is not None else InMemoryRecords()
    systems = systems if systems is not None else MockSystems()
    log = ActionLog()
    if mock_endpoints is None:
        mock_endpoints = os.environ.get("CONNECTORS_MOCK_ENDPOINTS") == "1"

    app = FastAPI(title="RecoverAI connectors")
    app.state.records, app.state.systems, app.state.log = records, systems, log

    def reply(status: str, reason: str | None, http_status: int, action_type: str) -> JSONResponse:
        ACTIONS.labels(action_type=action_type, status=status).inc()
        return JSONResponse(ActionResult(status=status, reason=reason).model_dump(), status_code=http_status)

    @app.post("/actions")
    def post_action(req: ActionRequest) -> JSONResponse:
        previous = log.get(req.unique_key)
        if previous is not None and previous.status == "sent":
            # Already sent once: never again. Safe for workflow retries.
            return reply("sent", "already_sent", 200, req.action_type)

        verdict = check_action(records, req.approval_id, req.action_type, req.unique_key, req.payload, clock())
        record = ActionRecord(
            id=previous.id if previous else log.next_id(),
            approval_id=req.approval_id,
            action_type=req.action_type,
            unique_key=req.unique_key,
            status="queued",
            reason=None,
        )
        if not verdict.allowed:
            record.status, record.reason = "refused", verdict.reason
            log.save(record)
            return reply("refused", verdict.reason, 403, req.action_type)

        try:
            systems.for_action(req.action_type).deliver(req.action_type, req.unique_key, req.payload)
        except Exception as exc:  # the insurer system failed; the workflow may retry
            record.status, record.reason = "failed", type(exc).__name__
            log.save(record)
            return reply("failed", record.reason, 502, req.action_type)

        record.status = "sent"
        log.save(record)
        return reply("sent", None, 200, req.action_type)

    @app.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    @app.get("/metrics")
    def metrics() -> Response:
        return Response(generate_latest(), media_type=CONTENT_TYPE_LATEST)

    if mock_endpoints:
        @app.get("/mock/inbox")
        def mock_inbox() -> dict[str, Any]:
            return {"items": systems.mailbox.received, "next_cursor": None}

    return app


app = create_app()
