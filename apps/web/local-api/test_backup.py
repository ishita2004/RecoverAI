"""A backup is only worth something if the cases can go on after it is restored. This uses the real Temporal server with its own file."""

import sqlite3
import zipfile

import pytest

import backup
from test_restart import start  # noqa: F401
from test_server import as_user, decide, get, pending, wait_stage


def test_a_lost_case_comes_back_and_goes_on(start, tmp_path):  # noqa: F811
    data, out = tmp_path / "data", tmp_path / "backups"
    with start() as client:
        letter = pending(client, "demand_issue", "C-1038")
        pending(client, "fault_split")  # the other case rests now too
        before = {p: get(client, p) for p in ("/cases", "/cases/C-1038/events", "/cases/C-1038/proposals")}
        paper = get(client, "/cases/C-1038/papers")["files"][0]["id"]
        content = client.get(f"/documents/{paper}/content", headers=as_user(1)).content
        file = backup.make(data, data / "workflows.db", out)  # while the app is running
        seen = client.get("/admin/overview", headers=as_user(6)).json()
        assert next(s for s in seen["services"] if s["name"] == "Backup")["state"] == "Made"
        assert decide(client, letter).status_code == 201  # after the backup, so it is lost again
        wait_stage(client, "negotiate", "C-1038")
    for part in backup.PARTS:
        (data / part).write_bytes(b"broken disk")
    with pytest.raises(sqlite3.DatabaseError):
        backup._state(data / "cases.db")
    for part in backup.PARTS:
        (data / part).unlink()
    about = backup.restore(file, data, data / "workflows.db")
    assert about["cases"] == len(before["/cases"]["items"])
    with start() as client:
        assert {p: get(client, p) for p in before} == before
        assert client.get(f"/documents/{paper}/content", headers=as_user(1)).content == content and get(client, "/history/check")["ok"]
        assert decide(client, pending(client, "demand_issue", "C-1038")).status_code == 201  # the workflow goes on from there
        wait_stage(client, "negotiate", "C-1038")


@pytest.fixture()
def small(tmp_path):
    data = tmp_path / "data"
    data.mkdir()

    def write(version="1", cases=1):
        with sqlite3.connect(data / "cases.db") as db:
            db.execute("CREATE TABLE IF NOT EXISTS state (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
            db.execute("CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, type TEXT, data BLOB)")
            store = backup.json.dumps({"cases": {f"C-{i}": {} for i in range(cases)}, "events": []})
            db.executemany("INSERT OR REPLACE INTO state VALUES (?, ?)", [("version", f'"{version}"'), ("store", store)])
        db.close()
        with sqlite3.connect(data / "workflows.db") as db:
            db.execute("CREATE TABLE IF NOT EXISTS t (a)")
        db.close()
    write()
    return data, tmp_path / "out", write


def test_a_changed_backup_is_refused_and_nothing_is_touched(small, tmp_path):
    data, out, _ = small
    file, bad = backup.make(data, data / "workflows.db", out), tmp_path / "bad.zip"
    with zipfile.ZipFile(file) as a, zipfile.ZipFile(bad, "w") as b:
        for n in a.namelist():
            b.writestr(n, a.read(n).replace(b"C-0", b"C-9"))
    half = tmp_path / "half.zip"
    half.write_bytes(file.read_bytes()[:-200])
    was = (data / "cases.db").read_bytes()
    for wrong in (bad, half, tmp_path / "missing.zip"):
        with pytest.raises(backup.BackupError):
            backup.restore(wrong, data, data / "workflows.db")
    assert (data / "cases.db").read_bytes() == was and not list(data.glob("before-restore-*"))


def test_the_present_cases_are_put_aside_and_other_versions_are_refused(small):
    data, out, write = small
    file = backup.make(data, data / "workflows.db", out)
    write(cases=3)
    assert backup.restore(file, data, data / "workflows.db")["cases"] == 1
    aside = next(data.glob("before-restore-*"))
    assert backup._facts(aside / "cases.db")["cases"] == 3 and (aside / "workflows.db").exists() and backup._facts(data / "cases.db")["cases"] == 1
    write(version="2")
    with pytest.raises(backup.BackupError, match="another version"):
        backup.restore(file, data, data / "workflows.db")


def test_only_the_newest_backups_stay(small):
    data, out, _ = small
    out.mkdir()
    for i in range(backup.KEEP + 4):
        (out / f"recoverai-20200101-0000{i:02}.zip").touch()
    (out / "my-own-file.zip").touch()
    file = backup.make(data, data / "workflows.db", out)
    left = sorted(p.name for p in out.glob("recoverai-*.zip"))
    assert len(left) == backup.KEEP and left[-1] == file.name and (out / "my-own-file.zip").exists() and not list(out.glob("*.part"))


def test_an_empty_folder_says_so(tmp_path):
    with pytest.raises(backup.BackupError, match="nothing to back up"):
        backup.make(tmp_path, tmp_path / "workflows.db", tmp_path / "out")
