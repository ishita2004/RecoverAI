"""Sign in with Microsoft. No test talks to Microsoft: the tokens here are signed with an own key."""

import time

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa

import entra
import login
import server
from test_server import as_user, client  # noqa: F401

TENANT, APP = "11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"
MICROSOFT, SOMEBODY = (rsa.generate_private_key(public_exponent=65537, key_size=2048) for _ in range(2))


@pytest.fixture(autouse=True)
def microsoft(monkeypatch):
    monkeypatch.setenv("ENTRA_TENANT_ID", TENANT)
    monkeypatch.setenv("ENTRA_CLIENT_ID", APP)
    monkeypatch.delenv("ENTRA_ALLOWED_ACCOUNTS", raising=False)
    monkeypatch.setattr(server, "LOGIN", "code")
    monkeypatch.setattr(entra, "_signing_key", lambda token: MICROSOFT.public_key())
    entra._open.clear(), entra._proved.clear()
    yield
    server.X.access.clear()


def token(nonce, key=MICROSOFT, how="RS256", **more):
    now = int(time.time())
    said = {"iss": f"https://login.microsoftonline.com/{TENANT}/v2.0", "aud": APP, "tid": TENANT, "sub": "x", "iat": now, "exp": now + 3600, "nonce": nonce,
            "name": "Real Person", "preferred_username": "Real@School.example"} | more
    return jwt.encode({k: v for k, v in said.items() if v is not None}, key, algorithm=how)


def begin(client):  # noqa: F811
    r = client.post("/login/microsoft/start")
    assert r.status_code == 201
    return r.json()


def check(client, ticket, id_token):  # noqa: F811
    return client.post("/login/microsoft", json={"ticket": ticket, "id_token": id_token})


def choose(client, proof, user="U-3"):  # noqa: F811
    return client.post("/login/microsoft/person", json={"proof": proof, "user_id": user})


def test_the_whole_way_and_each_step_only_once(client, caplog):  # noqa: F811
    assert client.get("/login").json()["microsoft"] is True
    s = begin(client)
    assert s["client_id"] == APP and TENANT in s["address"] and s["back_to"].startswith("http")
    signed = token(s["nonce"])
    with caplog.at_level("INFO", "recoverai.requests"):
        seen = check(client, s["ticket"], signed)
        assert seen.status_code == 201 and seen.json()["name"] == "Real Person" and len(seen.json()["people"]) == 6
        for wrong in (seen.json()["proof"], signed):                                 # neither of them opens the door
            assert client.get("/me", headers={"Authorization": f"Bearer {wrong}"}).status_code == 401
        real = choose(client, seen.json()["proof"])
    head = {"Authorization": f"Bearer {real.json()['token']}"}
    assert client.get("/me", headers=head).json()["role"] == "legal"                 # authentication: who it is
    assert client.get("/admin/overview", headers=head).status_code == 403            # authorization: what the role may do
    assert client.get("/me", headers=as_user(1)).status_code == 401
    assert check(client, s["ticket"], signed).status_code == 401 and choose(client, seen.json()["proof"]).status_code == 401
    assert "Real" not in caplog.text and signed not in caplog.text                   # the account is not in the log


@pytest.mark.parametrize("wrong", [
    {"key": SOMEBODY}, {"aud": TENANT}, {"iss": "https://login.microsoftonline.com/other/v2.0"}, {"tid": APP}, {"exp": int(time.time()) - 600}, {"nonce": "another"}, {"nonce": None}, {"tid": None}, {"exp": None},
    {"key": "a-secret-that-everybody-knows-and-can-use", "how": "HS256"}, {"key": None, "how": "none"}], ids=lambda w: "-".join(map(str, w)))
def test_a_wrong_token_is_refused(client, wrong):  # noqa: F811
    s = begin(client)
    r = check(client, s["ticket"], token(**({"nonce": s["nonce"]} | wrong)))
    assert r.status_code == 401 and r.json()["error"]["code"] == "not_signed_in" and not entra._proved


def test_nonsense_and_a_token_of_another_try(client):  # noqa: F811
    a, b = begin(client), begin(client)
    assert check(client, a["ticket"], "not-a-token").status_code == 401
    assert check(client, b["ticket"], token(a["nonce"])).status_code == 401


def test_too_late(client, monkeypatch):  # noqa: F811
    s = begin(client)
    seen = check(client, s["ticket"], token(s["nonce"])).json()
    late, now = begin(client), time.time()
    monkeypatch.setattr(entra.time, "time", lambda: now + 601)
    assert check(client, late["ticket"], token(late["nonce"])).json()["error"]["code"] == "sign_in_too_old"
    assert choose(client, seen["proof"]).json()["error"]["code"] == "sign_in_too_old"


def test_only_these_accounts(client, monkeypatch):  # noqa: F811
    monkeypatch.setenv("ENTRA_ALLOWED_ACCOUNTS", "boss@school.example, real@school.example")
    s = begin(client)
    assert check(client, s["ticket"], token(s["nonce"])).status_code == 201
    s = begin(client)
    assert check(client, s["ticket"], token(s["nonce"], preferred_username="other@school.example")).json()["error"]["code"] == "account_not_allowed"


def test_the_roles_of_microsoft_count(client):  # noqa: F811
    s = begin(client)
    seen = check(client, s["ticket"], token(s["nonce"], roles=["Manager", "unknown"])).json()
    assert seen["people"] == ["U-2"] and choose(client, seen["proof"], "U-6").status_code == 403
    s = begin(client)
    assert check(client, s["ticket"], token(s["nonce"], roles=["unknown"])).status_code == 403


def test_a_removed_person_cannot_be_chosen(client):  # noqa: F811
    server.people.change(server.USERS, server.X.access, server.USERS["U-6"], "U-3", "removed", "left the company")
    s = begin(client)
    seen = check(client, s["ticket"], token(s["nonce"])).json()
    assert "U-3" not in seen["people"] and choose(client, seen["proof"], "U-3").status_code == 404


def test_microsoft_does_not_answer(client, monkeypatch):  # noqa: F811
    def no(token):
        raise jwt.PyJWKClientConnectionError("no")
    monkeypatch.setattr(entra, "_signing_key", no)
    s = begin(client)
    assert check(client, s["ticket"], token(s["nonce"])).status_code == 502


def test_when_it_is_on(client, monkeypatch):  # noqa: F811
    for name in ("LOGIN_MODE", "GMAIL_ADDRESS", "GMAIL_APP_PASSWORD"):
        monkeypatch.delenv(name, raising=False)
    assert login.mode() == "microsoft"
    monkeypatch.setenv("GMAIL_ADDRESS", "a@gmail.com"), monkeypatch.setenv("GMAIL_APP_PASSWORD", "x")
    assert login.mode() == "code"
    monkeypatch.setenv("LOGIN_MODE", "choose")
    assert login.mode() == "choose"
    monkeypatch.setattr(server, "LOGIN", "choose")
    assert client.get("/login").json()["microsoft"] is False
    assert client.post("/login/microsoft/start").status_code == 409 and check(client, "x", "y").status_code == 409 and choose(client, "x").status_code == 409
    monkeypatch.delenv("LOGIN_MODE"), monkeypatch.setattr(server, "LOGIN", "code"), monkeypatch.setenv("ENTRA_CLIENT_ID", "not an id")
    assert client.get("/login").json()["microsoft"] is False


def test_the_memory_cannot_be_filled(client, monkeypatch):  # noqa: F811
    monkeypatch.setattr(entra, "MOST", 3)
    first = begin(client)
    for _ in range(3):
        begin(client)
    assert len(entra._open) == 3 and check(client, first["ticket"], token(first["nonce"])).status_code == 401
