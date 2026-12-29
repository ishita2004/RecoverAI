"""Sign-in with a code by Gmail. No test sends an email: the function that sends is replaced."""

import json
import smtplib

import pytest

import login
import mail_code
import server
from test_server import as_user, client  # noqa: F401

SENT: list[tuple[str, str, str]] = []
PASSWORD = "abcd efgh ijkl mnop"


@pytest.fixture(autouse=True)
def code_mode(monkeypatch):
    monkeypatch.setenv("GMAIL_ADDRESS", "demo.person@gmail.com")
    monkeypatch.setenv("GMAIL_APP_PASSWORD", PASSWORD)
    monkeypatch.setattr(server, "LOGIN", "code")
    monkeypatch.setattr(mail_code, "send", lambda *what: SENT.append(what))
    for old in (SENT, mail_code._open, mail_code._sent):
        old.clear()
    yield
    server.X.access.clear()


def ask(client, user="U-1"):  # noqa: F811
    return client.post("/login/code", json={"user_id": user})


def check(client, ticket, code):  # noqa: F811
    return client.post("/login/code/check", json={"ticket": ticket, "code": code})


def later(monkeypatch, seconds):
    now = mail_code.time.time()
    monkeypatch.setattr(mail_code.time, "time", lambda: now + seconds)


def test_only_the_code_opens_the_door_and_only_once(client):  # noqa: F811
    assert client.get("/login").json()["mode"] == "code"
    assert client.get("/me", headers=as_user(1)).status_code == 401                 # the invented tokens stop working
    r = ask(client, "U-3")
    name, role, code = SENT[-1]
    assert r.status_code == 201 and (name, role) == ("Leela Nair", "legal") and len(code) == 6 and code.isdigit()
    assert r.json()["sent_to"] == "d•••@gmail.com" and code not in r.text and "demo.person" not in r.text
    ticket = r.json()["ticket"]
    assert client.get("/me", headers={"Authorization": f"Bearer {ticket}"}).status_code == 401
    assert check(client, "another-ticket", code).status_code == 401
    token = {"Authorization": f"Bearer {check(client, ticket, f'{code[:3]} {code[3:]}').json()['token']}"}
    assert client.get("/me", headers=token).json()["role"] == "legal"                # authentication: who it is
    assert client.get("/admin/overview", headers=token).status_code == 403           # authorization: what the role may do
    assert check(client, ticket, code).status_code == 401                            # not a second time
    assert client.post("/logout", headers=token).status_code == 204 and client.get("/me", headers=token).status_code == 401


def test_wrong_old_and_replaced_codes(client, monkeypatch):  # noqa: F811
    ticket, code = ask(client).json()["ticket"], SENT[-1][2]
    wrong = "000000" if code != "000000" else "111111"
    assert check(client, ticket, "12345").status_code == 400
    assert "4 more times" in check(client, ticket, wrong).json()["error"]["message"]
    for _ in range(3):
        assert check(client, ticket, wrong).status_code == 401
    assert check(client, ticket, wrong).status_code == 429
    assert check(client, ticket, code).status_code == 401                            # also the right one is over now
    assert ask(client).status_code == 429 and len(SENT) == 1                         # not two emails within 30 seconds
    later(monkeypatch, 31)
    first = ask(client).json()["ticket"], SENT[-1][2]
    later(monkeypatch, 31)
    second = ask(client).json()["ticket"], SENT[-1][2]
    assert check(client, *first).status_code == 401                                  # the newer code replaced it
    later(monkeypatch, mail_code.CODE_SECONDS + 1)
    assert check(client, *second).status_code == 401
    for _ in range(2):
        assert ask(client).status_code == 201
        later(monkeypatch, 31)
    r = ask(client)
    assert r.status_code == 429 and "Too many codes" in r.json()["error"]["message"] and len(SENT) == 5


def test_a_removed_or_unknown_person_gets_no_code(client):  # noqa: F811
    assert ask(client, "U-99").status_code == 404
    ticket, code = ask(client, "U-4").json()["ticket"], SENT[-1][2]
    server.X.access.append({"user_id": "U-4", "action": "removed", "reason": "", "by": "U-6", "at": "2026-12-29T10:00:00+00:00"})
    assert check(client, ticket, code).status_code == 401
    assert ask(client, "U-4").status_code == 404 and len(SENT) == 1


def test_it_is_off_unless_it_was_asked_for(client, monkeypatch):  # noqa: F811
    assert login.mode() == "code"
    monkeypatch.setenv("LOGIN_MODE", "choose")
    assert login.mode() == "choose"
    monkeypatch.setenv("LOGIN_MODE", "")
    monkeypatch.setenv("GMAIL_APP_PASSWORD", "")
    assert login.mode() == "choose"
    assert ask(client).json()["error"]["code"] == "mail_not_ready"
    monkeypatch.setattr(server, "LOGIN", "choose")
    assert ask(client).status_code == 409 and check(client, "t", "123456").status_code == 409


def test_the_email_and_its_problems(client, monkeypatch, caplog):  # noqa: F811
    monkeypatch.undo()
    monkeypatch.setenv("GMAIL_ADDRESS", "demo.person@gmail.com")
    monkeypatch.setenv("GMAIL_APP_PASSWORD", PASSWORD)
    monkeypatch.setattr(server, "LOGIN", "code")
    mails, problem = [], []

    class Gmail:
        def __init__(self, host, port, timeout, context):
            assert (host, port) == ("smtp.gmail.com", 465) and context.check_hostname
        def __enter__(self): return self
        def __exit__(self, *_): return False
        def login(self, address, password):
            assert (address, password) == ("demo.person@gmail.com", "abcdefghijklmnop")
            if problem:
                raise problem[0]
        def send_message(self, mail): mails.append(mail)

    monkeypatch.setattr(mail_code.smtplib, "SMTP_SSL", Gmail)
    ticket = ask(client).json()["ticket"]
    text = mails[0].get_content()
    code = next(w for w in text.split() if w.isdigit() and len(w) == 6)
    assert mails[0]["To"] == "demo.person@gmail.com" and "Asha Menon" in mails[0]["Subject"] and "specialist" in text
    assert check(client, ticket, code).status_code == 201
    for problem[:] in ([smtplib.SMTPAuthenticationError(535, b"no")], [OSError("offline")]):
        for _ in range(2):                                                           # a failed email does not count, so one can try again at once
            r = ask(client, "U-2")
            assert r.status_code == 502 and "abcd" not in r.text
    assert code not in caplog.text and "abcd" not in caplog.text and code not in json.dumps(list(mail_code._open.values()))
