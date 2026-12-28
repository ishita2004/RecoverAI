"""empty-start.cmd: the app begins without the sample cases, and stays like that."""

import saving
import server
from fastapi.testclient import TestClient

ASHA = {"Authorization": "Bearer mock-U-1"}
CLAIM = {"id": "CL-9200", "loss_type": "motor_damage", "loss_date": "2026-11-10", "jurisdiction": "DEMO", "paid_minor": 100, "deductible_minor": 0, "salvage_minor": 0, "currency": "INR"}


def _cases(client):
    return [c["id"] for c in client.get("/cases", headers=ASHA).json()["items"]]


def test_no_samples_a_new_claim_works_and_a_restart_brings_nothing_back(tmp_path, monkeypatch):
    folder = tmp_path / "data"
    folder.mkdir()
    (folder / saving.NO_SAMPLES).touch()
    monkeypatch.setattr(server, "DATA_DIR", folder)
    with TestClient(server.app) as client:
        assert _cases(client) == [] and client.get("/notifications", headers=ASHA).json()["items"] == []
        new = client.post("/claims/import", json=CLAIM, headers=ASHA).json()["id"]
    with TestClient(server.app) as client:
        assert _cases(client) == [new]
    assert not list(tmp_path.glob("data-old-*"))


def test_after_a_change_of_the_workflow_it_is_still_empty(tmp_path):
    folder = tmp_path / "data"
    folder.mkdir()
    (folder / saving.NO_SAMPLES).touch()
    (folder / "cases.db").touch()
    files = saving.Files(folder, "new version")
    assert files.prepare() is False and [f.name for f in folder.iterdir()] == [saving.NO_SAMPLES]
    assert len(list(tmp_path.glob("data-old-*"))) == 1
