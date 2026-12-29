"""Removing a person: only the admin, only with the key, and the history keeps every name."""

import json

import pytest

import people
import server
from test_server import as_user, client, decide, get, pending  # noqa: F401

KEY = "a-test-key-of-this-file"


@pytest.fixture(autouse=True)
def clean(monkeypatch):
    monkeypatch.setenv("REMOVE_PERSON_KEY", KEY)
    people._wrong.clear()
    yield
    server.X.access.clear()


def access(client, person, action="removed", key=KEY, user=6, reason=""):  # noqa: F811
    return client.post(f"/admin/people/U-{person}/access", headers=as_user(user), json={"action": action, "key": key, "reason": reason})


def test_a_removed_person_is_out_at_once_and_can_come_back(client):  # noqa: F811
    p = pending(client, "fault_split")
    r = access(client, 1, reason="Left the company")
    assert r.status_code == 200 and r.json()["removed"]["by"] == "Dev Rao" and r.json()["removed"]["reason"] == "Left the company"
    assert client.get("/me", headers=as_user(1)).json()["error"]["code"] == "removed"
    assert decide(client, p).status_code == 401
    assert client.get("/login").json()["removed"] == ["U-1"]
    step = client.get("/cases/C-1042/next", headers=as_user(2)).json()["step"]
    assert step["who"] == []                                       # nobody is told to wait for Asha
    row = next(u for u in client.get("/admin/overview", headers=as_user(6)).json()["users"] if u["id"] == "U-1")
    assert row["name"] == "Asha Menon" and row["only_one"] and row["open_cases"] >= 1
    assert access(client, 1).status_code == 409                    # already removed
    assert access(client, 1, "back").json()["removed"] is None
    assert client.get("/me", headers=as_user(1)).status_code == 200 and get(client, "/history/check")["ok"]


def test_only_the_admin_with_the_right_key(client, monkeypatch, caplog):  # noqa: F811
    for user in (1, 2, 3, 4, 5):
        assert access(client, 1 if user != 1 else 2, user=user).status_code == 403
    assert access(client, 6).json()["error"]["message"] == "You cannot remove yourself."
    assert access(client, 99).status_code == 404
    for _ in range(people.MAX_WRONG):
        assert access(client, 1, key="wrong").json()["error"]["code"] == "wrong_key"
    assert access(client, 1).status_code == 429                    # also the right key must wait now
    people._wrong.clear()
    for bad in ("", "short"):
        monkeypatch.setenv("REMOVE_PERSON_KEY", bad)
        assert access(client, 1, key=bad).json()["error"]["code"] == "no_key"
    assert not server.X.access and KEY not in caplog.text
    assert KEY not in json.dumps(client.get("/admin/overview", headers=as_user(6)).json())


def test_the_last_admin_stays():
    users, changes = dict(server.USERS), []
    other = type(users["U-6"])("U-7", "x@example.com", "Another Admin", "admin", 0)
    with pytest.raises(people.No, match="last admin"):
        people.change(users, changes, other, "U-6", "removed", "")  # U-7 has no account here any more
    people.change({**users, "U-7": other}, changes, other, "U-6", "removed", "")
    assert set(people.removed(changes)) == {"U-6"}
