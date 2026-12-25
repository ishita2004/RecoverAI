"""Cases must survive a restart, also a sudden one. Each start uses the real Temporal server with its own file."""

import sqlite3
import time

import pytest
from fastapi.testclient import TestClient

import server
from test_server import as_user, decide, get, pending, wait_stage


@pytest.fixture()
def start(tmp_path, monkeypatch):
    monkeypatch.setattr(server, "MODEL_CONNECTED", False)
    monkeypatch.setattr(server, "START_WAIT_SECONDS", 0.5)
    monkeypatch.setattr(server, "DATA_DIR", tmp_path / "data")
    # Three cases are enough here, and make every start quick.
    everything = server.sample_cases.all_cases
    monkeypatch.setattr(server.sample_cases, "all_cases", lambda day: [s for s in everything(day) if s.id in ("C-1038", "C-1031")])
    return lambda: TestClient(server.app)


def test_work_goes_on_after_a_restart(start, tmp_path):
    with start() as client:
        letter = pending(client, "demand_issue", "C-1038")
        assert decide(client, letter).status_code == 201
        wait_stage(client, "negotiate", "C-1038")
        waiting = pending(client, "fault_split")
        new = client.post("/claims/import", headers=as_user(1), json={"id": "CL-77", "loss_type": "motor_damage", "loss_date": "2026-01-02", "jurisdiction": "DEMO",
                          "paid_minor": 100, "deductible_minor": 0, "salvage_minor": 0, "currency": "INR"}).json()["id"]
        document = client.post(f"/cases/{new}/documents", headers=as_user(1), files={"file": ("a.txt", b"My own paper", "text/plain")}, data={"type": "claim_notes"}).json()["id"]
        before = {c["id"]: c for c in get(client, "/cases")["items"]}
        inbox, events = client.get("/other-side/inbox").json(), get(client, "/cases/C-1038/events")
    with start() as client:
        after = {c["id"]: c for c in get(client, "/cases")["items"]}
        assert {k: v for k, v in after.items() if k != new} == {k: v for k, v in before.items() if k != new}
        assert client.get("/other-side/inbox").json() == inbox and get(client, "/cases/C-1038/events") == events
        assert get(client, "/history/check")["ok"] and len(server.X.seals) == len(server.STORE.events)  # the seals still fit
        assert client.get(f"/documents/{document}/content", headers=as_user(1)).content == b"My own paper"
        # The person decides now what was waiting then, and the workflow goes on from there.
        assert pending(client, "fault_split")["id"] == waiting["id"] and decide(client, waiting).status_code == 201
        pending(client, "demand_issue")
        # The money of the letter sent before the restart arrives.
        amount = after["C-1038"]["recoverable_minor"]
        assert client.post("/other-side/payment", json={"case_id": "C-1038", "bank_reference": "R-1", "amount_minor": amount}).status_code == 202
        wait_stage(client, "closed", "C-1038")
        # The new claim was still waiting for documents: it starts by itself.
        for _ in range(100):
            if any(p["output"]["status"] == "blocked" for p in get(client, f"/cases/{new}/proposals")["items"]):
                break
            time.sleep(0.05)
        else:
            raise AssertionError("the new claim did not start")


def test_a_step_that_was_saved_is_not_done_twice(start):
    with start() as client:
        pending(client, "fault_split")
        steps = {k: list(v) for k, v in server.X.done.items()}
        assert set(steps) == {"case-C-1042", "case-C-1038", "case-C-1031"} and all(isinstance(v[0], str) for v in steps.values())

        class Next:
            async def execute_activity(self, _):
                raise AssertionError("this step was done again")

        run_id, _, activity_id = steps["case-C-1042"][0].rpartition(":")
        info = type("Info", (), {"workflow_id": "case-C-1042", "workflow_run_id": run_id, "activity_id": activity_id})()
        old, server.temporal_activity.info = server.temporal_activity.info, lambda: info
        try:
            assert client.portal.call(server._Saved(Next()).execute_activity, None) == steps["case-C-1042"][1]
        finally:
            server.temporal_activity.info = old


def test_old_data_of_another_version_is_put_aside(start, tmp_path):
    with start():
        pass
    with sqlite3.connect(tmp_path / "data" / "cases.db") as db:
        db.execute("UPDATE state SET value = '\"other\"' WHERE key = 'version'")
    db.close()
    with start() as client:
        assert len(get(client, "/cases")["items"]) == 3
    old = list(tmp_path.glob("data-old-*"))
    assert len(old) == 1 and (old[0] / "cases.db").exists()
