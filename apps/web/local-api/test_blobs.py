"""The online copy of the papers. The first tests need no Azure at all. The last one uses Microsoft's emulator, if it runs:

  docker run -d --name recoverai-aztest -p 127.0.0.1:55100:10000 mcr.microsoft.com/azure-storage/azurite azurite-blob --blobHost 0.0.0.0 --skipApiVersionCheck"""

import base64
import os
import time

import httpx
import pytest
from fastapi.testclient import TestClient

import blobs
import guides
import server
from test_database import NOWHERE
from test_server import as_user

PORT = 55100
# The name and the key of the emulator are public and the same for everybody: https://learn.microsoft.com/azure/storage/common/storage-use-azurite
KEY = "Eby8vdM02xNOcqFlqUwJPLlmEtlCDXJ1OUzFT50uSRZ6IFsuFq2UVErCz4I6tq/K1SZFPTOtr/KBHBeksoGMGw=="
WRONG = base64.b64encode(b"a wrong key" * 6).decode()


def setting(key, port=PORT):
    return f"DefaultEndpointsProtocol=http;AccountName=devstoreaccount1;AccountKey={key};BlobEndpoint=http://127.0.0.1:{port}/devstoreaccount1;"


@pytest.fixture()
def start(tmp_path, monkeypatch):
    monkeypatch.setattr(server, "MODEL_CONNECTED", False)
    monkeypatch.setattr(server, "DATA_DIR", tmp_path / "data")
    monkeypatch.setenv("CASES_DATABASE_URL", NOWHERE)
    monkeypatch.setattr(server.sample_cases, "all_cases", lambda day: [])
    return lambda: TestClient(server.app)


def add_paper(client):
    case = client.post("/claims/import", headers=as_user(1), json={"id": "CL-B-1", "loss_type": "motor_damage", "loss_date": "2026-01-02", "jurisdiction": "DEMO",
                       "paid_minor": 100, "deductible_minor": 0, "salvage_minor": 0, "currency": "INR"}).json()["id"]
    return client.post(f"/cases/{case}/documents", headers=as_user(1), files={"file": ("a.txt", b"My own paper", "text/plain")}, data={"type": "claim_notes"}).json()["id"]


def line(client):
    return next(s for s in client.get("/admin/overview", headers=as_user(6)).json()["services"] if s["name"] == "Online copy of papers")


def wait_for(check, seconds=25):
    end = time.monotonic() + seconds
    while not check():
        assert time.monotonic() < end
        time.sleep(0.2)


@pytest.mark.parametrize(("claim", "kind", "wanted"), [("CL-2009", "application/pdf", "CL-2009/police_report_D-7.pdf"), ("CL-../../x y", "image/jpeg", "CL-..-..-x-y/police_report_D-7.jpg"), ("CL-1", "odd/kind", "CL-1/police_report_D-7")])
def test_every_claim_has_its_own_folder(claim, kind, wanted):
    assert blobs.place(claim, "police_report", "D-7", kind) == wanted


@pytest.mark.parametrize("value", ["", "this is no connection string", setting(WRONG, port=9)])
def test_the_website_works_without_azure(start, monkeypatch, value):
    monkeypatch.setenv("AZURE_STORAGE_CONNECTION_STRING", value)
    with start() as client:
        begin = time.monotonic()
        paper = add_paper(client)
        assert time.monotonic() - begin < 3  # nobody waits for Azure
        assert client.get(f"/documents/{paper}/content", headers=as_user(1)).content == b"My own paper"
        if value:
            wait_for(lambda: line(client)["state"] == "Not answering")
            assert not server.X.online and WRONG not in str(line(client))
        else:
            assert line(client) == {"name": "Online copy of papers", "ok": True, "state": "Off", "note": line(client)["note"]}


def _emulator():
    try:
        return httpx.get(f"http://127.0.0.1:{PORT}/devstoreaccount1", timeout=2).status_code > 0
    except httpx.HTTPError:
        return False


@pytest.mark.skipif(not _emulator(), reason="the Azure storage emulator does not run, see the top of this file")
def test_papers_are_copied_and_stay_private(start, monkeypatch, capsys):
    monkeypatch.setenv("AZURE_STORAGE_CONNECTION_STRING", setting(KEY))
    monkeypatch.setenv("AZURE_STORAGE_CONTAINER", f"test-{os.urandom(4).hex()}")
    assert blobs.main(["check"]) == 0 and KEY not in capsys.readouterr().out
    with start() as client:
        paper = add_paper(client)
        wait_for(lambda: paper in server.X.online)
        name = server.X.online[paper]
        assert name == f"CL-B-1/claim_notes_{paper}.txt"
        assert blobs.Blobs().get(name) == b"My own paper" and line(client)["note"].startswith("1 of 1 papers")
        address = f"http://127.0.0.1:{PORT}/devstoreaccount1/{blobs.container_name()}/{name}"
        assert httpx.get(address).status_code in (401, 403, 404, 409)  # no key, no paper
        for g in guides.everything():  # the guides are there too, and an older copy is replaced
            assert blobs.Blobs().get(f"{guides.ONLINE}/{g.file}") == g.data
        assert "7 of 7 guides" in line(client)["note"]
    old = f"{guides.ONLINE}/{guides.everything()[0].file}"
    blobs.Blobs()._open().upload_blob(old, b"an old text", overwrite=True, metadata={"sha256": "old"})
    with start() as client:
        wait_for(lambda: len(server.X.guides_online) == 7)
        assert blobs.Blobs().get(old) == guides.everything()[0].data
        assert server.X.online == {paper: name}  # it is not sent again after a restart
    # A copy with a name of the first version moves to the folder of its claim, and a paper with the same name is never overwritten.
    box = blobs.Blobs()
    first = f"papers/{paper}-abc"
    box._open().upload_blob(first, b"My own paper")
    box._open().delete_blob(name)
    box._open().upload_blob(name, b"Somebody else's paper")
    with start() as client:
        server.X.online[paper] = first
        wait_for(lambda: server.X.online[paper] != first)
        moved = server.X.online[paper]
        names = {b.name for b in box._open().list_blobs()}
        assert moved.startswith(f"CL-B-1/claim_notes_{paper}_") and moved.endswith(".txt") and {n for n in names if not n.startswith(guides.ONLINE)} == {name, moved}
        assert box.get(moved) == b"My own paper" and box.get(name) == b"Somebody else's paper"
        assert client.get(f"/documents/{paper}/content", headers=as_user(1)).content == b"My own paper"
    assert box.send(moved, b"My own paper", "text/plain") == moved  # the same paper again changes nothing
    monkeypatch.setenv("AZURE_STORAGE_CONNECTION_STRING", setting(WRONG))
    assert blobs.main(["check"]) == 1 and WRONG not in capsys.readouterr().out
