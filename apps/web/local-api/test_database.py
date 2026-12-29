"""PostgreSQL: every case comes back exactly the same, and the website goes on without it. Needs an empty PostgreSQL that may be used for tests:

  docker run -d --name recoverai-pgtest -e POSTGRES_PASSWORD=test -p 127.0.0.1:55432:5432 pgvector/pgvector:pg16"""

import json
import os
import time
import uuid

import psycopg
import pytest
from fastapi.testclient import TestClient

import backup
import database
import server
from test_server import as_user, decide, get, pending, wait_stage

SERVER = os.environ.get("TEST_DATABASE_SERVER", "postgresql://postgres:test@127.0.0.1:55432/")
NOWHERE = "postgresql://postgres:test@127.0.0.1:9/none"
USERS = [u.__dict__ for u in server.USERS.values()]


def _reachable() -> bool:
    try:
        psycopg.connect(SERVER + "postgres", connect_timeout=2).close()
        return True
    except psycopg.Error:
        return False


pytestmark = pytest.mark.skipif(not _reachable(), reason="no PostgreSQL for tests, see the top of this file")


@pytest.fixture()
def url():
    name = f"test_{uuid.uuid4().hex[:12]}"
    with psycopg.connect(SERVER + "postgres", autocommit=True) as db:
        db.execute(f"CREATE DATABASE {name}")
    yield SERVER + name
    with psycopg.connect(SERVER + "postgres", autocommit=True) as db:
        db.execute(f"DROP DATABASE {name} WITH (FORCE)")


@pytest.fixture()
def start(tmp_path, monkeypatch, url):
    monkeypatch.setattr(server, "MODEL_CONNECTED", False)
    monkeypatch.setattr(server, "START_WAIT_SECONDS", 0.5)
    monkeypatch.setattr(server, "DATA_DIR", tmp_path / "data")
    monkeypatch.setenv("CASES_DATABASE_URL", url)
    everything = server.sample_cases.all_cases
    monkeypatch.setattr(server.sample_cases, "all_cases", lambda day: [s for s in everything(day) if s.id in ("C-1038", "C-1031")])
    return lambda: TestClient(server.app)


def health(client, name="Database"):
    return next(s for s in client.get("/admin/overview", headers=as_user(6)).json()["services"] if s["name"] == name)


def same_as_file(client):
    """Asked in the program of the API itself, so nothing is saved between the two."""
    return client.portal.call(lambda: server.X.disk.db.read() == server.X.disk._read_file())


def sql(url, text, *more):
    with psycopg.connect(url, autocommit=True, options="-c search_path=recoverai") as db:
        return db.execute(text, more or None).fetchall()


def test_both_places_have_the_same_and_the_tables_can_be_asked(start, url):
    with start() as client:
        letter = pending(client, "demand_issue", "C-1038")
        assert decide(client, letter).status_code == 201
        wait_stage(client, "negotiate", "C-1038")
        assert same_as_file(client) and health(client)["ok"]
        assert sql(url, "SELECT stage, recoverable_minor FROM cases WHERE id = 'C-1038'") == [("negotiate", get(client, "/cases/C-1038")["recoverable_minor"])]
        assert ("C-1038", "demand_issue", "approve", "specialist") in sql(url, "SELECT case_id, decision_type, decision, decided_by FROM report_decisions")
        columns = {c for c, in sql(url, "SELECT column_name FROM information_schema.columns WHERE table_schema = 'recoverai' AND table_name LIKE 'report_%'")}
        assert not columns & {"name", "email", "contact", "reason", "output"}


def test_everything_comes_back_from_the_database_when_the_file_is_lost(start, tmp_path):
    with start() as client:
        letter = pending(client, "demand_issue", "C-1038")
        pending(client, "fault_split")
        pages = ("/cases", "/cases/C-1038", "/cases/C-1038/events", "/cases/C-1038/proposals", "/cases/C-1031/letters")
        before = {p: get(client, p) for p in pages}
    (tmp_path / "data/cases.db").unlink()
    with start() as client:
        assert {p: get(client, p) for p in pages} == before and get(client, "/history/check")["ok"]
        assert decide(client, letter).status_code == 201  # the work goes on
        wait_stage(client, "negotiate", "C-1038")
        assert same_as_file(client)


def test_the_website_goes_on_when_the_database_stops_and_catches_up_later(start, url, tmp_path):
    with start() as client:
        letter = pending(client, "demand_issue", "C-1038")
        db = server.X.disk.db
        sql(url, "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid()")
        db.url = NOWHERE
        assert decide(client, letter).status_code == 201
        wait_stage(client, "negotiate", "C-1038")
        assert not health(client)["ok"] and "safe in the file" in health(client)["note"]
        assert sql(url, "SELECT stage FROM cases WHERE id = 'C-1038'") == [("demand",)]  # it does not know yet
    with start() as client:  # the database is back, but it is older than the file
        assert get(client, "/cases/C-1038")["stage"] == "negotiate"
        assert health(client)["ok"] and same_as_file(client)
        db = server.X.disk.db
        db._failed(RuntimeError())
        end = time.monotonic() + 15  # it comes back while the website is running, and nobody does anything
        while db.problem:
            assert time.monotonic() < end
            time.sleep(0.1)
        assert same_as_file(client)


def test_the_website_starts_without_any_database(start, monkeypatch):
    monkeypatch.setenv("CASES_DATABASE_URL", NOWHERE)
    with start() as client:
        assert decide(client, pending(client, "demand_issue", "C-1038")).status_code == 201
        assert not health(client)["ok"]


def test_nobody_can_change_the_history_not_even_the_owner(start, url):
    with start() as client:
        pending(client, "demand_issue", "C-1038")
        for text in ("UPDATE events SET actor = 'U-2'", "DELETE FROM events", "TRUNCATE events"):
            with pytest.raises(psycopg.errors.RaiseException, match="history cannot be changed"):
                sql(url, text)
            with pytest.raises(psycopg.errors.InsufficientPrivilege):
                client.portal.call(server.X.disk.db._db.execute, text)


def test_a_restored_backup_wins_over_the_database(start, url, tmp_path):
    data = tmp_path / "data"
    with start() as client:
        letter = pending(client, "demand_issue", "C-1038")
        pending(client, "fault_split")
        file = backup.make(data, data / "workflows.db", tmp_path / "out")
        assert decide(client, letter).status_code == 201
        wait_stage(client, "negotiate", "C-1038")
    backup.restore(file, data, data / "workflows.db")
    with start() as client:
        assert get(client, "/cases/C-1038")["stage"] == "demand" and same_as_file(client)
        old = [n for n, in sql(url, "SELECT nspname FROM pg_namespace WHERE nspname LIKE 'recoverai_old_%'")]
        assert len(old) == 1 and sql(url, f"SELECT stage FROM {old[0]}.cases WHERE id = 'C-1038'") == [("negotiate",)]  # put aside, not deleted


def test_only_one_program_saves_into_a_database(url):
    a, b = database.Database(url, USERS), database.Database(url, USERS)
    assert a.facts() is None and a.problem is None
    assert b.facts() is None and b.problem == "RuntimeError"
    a.close()
    b._next_try = 0
    assert b.facts() is None and b.problem is None
    b.close()


def test_the_migrations_can_be_undone(url):
    tables = lambda: {t for t, in sql(url, "SELECT table_name FROM information_schema.tables WHERE table_schema = 'recoverai'")}  # noqa: E731
    database.migrate(url)
    all_of_them = tables()
    assert set(database.TABLES) | {"users", "document_files", "app_state", "report_cases"} <= all_of_them
    for _ in range(3):
        database.migrate(url, "-1")
    assert tables() == {"alembic_version"}
    database.migrate(url)
    assert tables() == all_of_them


def _state(**more):
    case = {"claim": {"id": "CL-1", "loss_type": "motor_damage", "loss_date": "2026-01-02", "jurisdiction": "DEMO", "paid_minor": 1, "deductible_minor": 0, "salvage_minor": 0, "currency": "INR"},
            "case": {"id": "C-1", "claim_id": "CL-1", "stage": "detect", "owner_id": "U-1", "limitation_date": None, "third_party_fault_pct": None, "recoverable_minor": None,
                     "expected_net_minor": None, "recovered_minor": 0, "currency": "INR", "stop_reason": None}, **{k: [] for k in ("parties", "documents", "facts", "proposals", "demands", "offers", "payments")}, **more}
    event = {"id": "E-1", "case_id": "C-1", "actor": "U-1", "action": "x", "details": {}, "created_at": "2026-01-02T03:04:05Z"}  # another way to write the time
    return {"version": "1", "line": "a", "revision": 1, "store": {"cases": {"C-1": case}, "proposals": {}, "events": [event], "counter": 5}, "approvals": [], "actions": [], "extra": {}}


def test_strange_values_are_kept_and_never_stop_the_saving(url):
    db = database.Database(url, USERS)
    party = {"id": "PT-1", "case_id": "C-1", "role": "third_party", "name": "Zoë 店", "insurer": None, "contact": None, "new_field": [1, {"a": None}]}
    state = _state(parties=[party, {**party, "name": "the same id again"}])
    files = {"D-1": (bytes(range(256)), "application/pdf")}
    assert db.write(state, files, {}) and db.read() == (state, files)
    broken = _state(parties=[{**party, "name": "a\x00b\ud800c \\u0000"}])
    assert db.write(broken, files, {"D-1": "papers/x"})  # signs that PostgreSQL cannot store
    assert db.read()[0]["store"]["cases"]["C-1"]["parties"][0]["name"] == "a\ufffdb\ufffdc \\u0000"
    assert sql(url, "SELECT blob_name FROM document_files") == [("papers/x",)]
    wrong = json.loads(json.dumps(state))
    wrong["store"]["cases"]["C-1"]["case"]["stage"] = "no such step"
    assert not db.write(wrong, files, {}) and "23514" in db.problem  # the rule of the table. All or nothing: the parties are as before
    db._next_try = 0
    assert db.read()[0]["store"]["cases"]["C-1"]["case"]["stage"] == "detect"
    db.close()
