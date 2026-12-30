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


def test_the_samples_can_come_later_next_to_the_own_cases(tmp_path, monkeypatch):
    folder = tmp_path / "data"
    folder.mkdir()
    (folder / saving.NO_SAMPLES).touch()
    monkeypatch.setattr(server, "DATA_DIR", folder)
    monkeypatch.setattr(server, "MODEL_CONNECTED", False)
    everything = server.sample_cases.all_cases
    wanted = {"C-1038", "C-1015", server.SAMPLE_CASE_ID}
    monkeypatch.setattr(server.sample_cases, "all_cases", lambda day: [s for s in everything(day) if s.id in wanted])
    with TestClient(server.app) as client:
        new = client.post("/claims/import", json=CLAIM, headers=ASHA).json()["id"]
        own = client.get(f"/cases/{new}", headers=ASHA).json()
        history = client.get(f"/cases/{new}/events", headers=ASHA).json()["items"]
        seals = list(server.X.seals)
    (folder / saving.ADD_SAMPLES).touch()
    with TestClient(server.app) as client:
        assert set(_cases(client)) == {new, *wanted} and not (folder / saving.ADD_SAMPLES).exists()
        assert client.get(f"/cases/{new}", headers=ASHA).json() == own and client.get(f"/cases/{new}/events", headers=ASHA).json()["items"] == history
        assert server.X.seals[:len(seals)] == seals and client.get("/history/check", headers=ASHA).json()["ok"]
        claim = server.STORE._cases["C-1038"]["claim"]
        assert server.sample_cases._day(server.date.fromisoformat(claim["loss_date"])) in str(server.STORE._cases["C-1038"]["documents"])
    (folder / saving.ADD_SAMPLES).touch()  # a second time adds nothing twice
    with TestClient(server.app) as client:
        assert len(_cases(client)) == 4 and client.get(f"/cases/{new}/events", headers=ASHA).json()["items"] == history
        assert sum(e["action"] == "claim_imported" and e["case_id"] == "C-1038" for e in server.STORE.events) == 1
