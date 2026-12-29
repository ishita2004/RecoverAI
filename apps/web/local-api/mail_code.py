"""Sign-in with a code by Gmail. PROPOSED by role A, not in contract 1.0.

This is authentication: it shows who somebody is. What a person may do (authorization) is decided by the role, in server.py.
A person picks a name, a 6-digit code goes to GMAIL_ADDRESS, and only the right code gives a token (login.py).
The people here are invented, so all codes go to that one address, and the email says who the code is for.
It is on when GMAIL_ADDRESS and GMAIL_APP_PASSWORD are in the .env file. LOGIN_MODE=choose turns it off again.
A code works once, for five minutes. Only a hash of it is kept, in memory. The code and the app password are never logged.
"""

import hashlib
import os
import re
import secrets
import smtplib
import ssl
import time
from email.message import EmailMessage

CODE_SECONDS, MAX_WRONG = 300, 5
AGAIN_SECONDS = 30                   # between two codes for one person
MAX_SENT, SENT_SECONDS = 5, 900      # codes for one person, so nobody can fill the mailbox or guess for long

_open: dict[str, dict] = {}          # hash of the ticket -> user id, hash of the code, end, wrong tries
_sent: dict[str, list[float]] = {}   # user id -> times of the last codes


class No(Exception):
    def __init__(self, status: int, code: str, message: str) -> None:
        self.status, self.code, self.message = status, code, message
        super().__init__(message)


def _settings() -> tuple[str, str]:
    """Google shows the app password in four groups, so spaces are taken out."""
    return os.environ.get("GMAIL_ADDRESS", "").strip(), re.sub(r"\s", "", os.environ.get("GMAIL_APP_PASSWORD", ""))


def ready() -> bool:
    return all(_settings())


def masked() -> str:
    name, _, place = _settings()[0].partition("@")
    return f"{name[:1]}•••@{place}"


def _hash(*parts: str) -> str:
    return hashlib.sha256("|".join(parts).encode()).hexdigest()


def new(user_id: str) -> tuple[str, str]:
    """A ticket for the browser and a code for the mailbox. Both are needed. An older code of this person stops working."""
    now = time.time()
    if not ready():
        raise No(503, "mail_not_ready", "Gmail is not set up. Fill GMAIL_ADDRESS and GMAIL_APP_PASSWORD in the .env file and start the app again.")
    times = _sent[user_id] = [t for t in _sent.get(user_id, []) if now - t < SENT_SECONDS]
    if times and now - times[-1] < AGAIN_SECONDS:
        raise No(429, "too_many_tries", f"A code was just sent. Wait {int(AGAIN_SECONDS - (now - times[-1])) + 1} seconds before you ask for a new one.")
    if len(times) >= MAX_SENT:
        raise No(429, "too_many_tries", f"Too many codes were asked for. Try again in {int((SENT_SECONDS - (now - times[0])) / 60) + 1} minutes.")
    times.append(now)
    for key in [k for k, o in _open.items() if o["user_id"] == user_id or o["end"] < now]:
        del _open[key]
    ticket, code = secrets.token_urlsafe(32), f"{secrets.randbelow(10**6):06d}"
    _open[_hash(ticket)] = {"user_id": user_id, "code": _hash(ticket, code), "end": now + CODE_SECONDS, "wrong": 0}
    return ticket, code


def forget(ticket: str) -> None:
    """The email did not go out, so this code does not count."""
    if o := _open.pop(_hash(ticket), None):
        _sent[o["user_id"]] = _sent.get(o["user_id"], [])[:-1]


def send(name: str, role: str, code: str) -> None:
    address, password = _settings()
    mail = EmailMessage()
    mail["Subject"], mail["From"], mail["To"] = f"RecoverAI sign-in code for {name}", f"RecoverAI <{address}>", address
    mail.set_content(f"Hello {name},\n\nYour code to sign in to RecoverAI is:\n\n    {code}\n\nIt works once, for {CODE_SECONDS // 60} minutes. You sign in with the role: {role}.\n\n"
                     "If you did not ask for this code, do nothing. Nobody can sign in without it.\n\nRecoverAI")
    try:
        with smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=15, context=ssl.create_default_context()) as gmail:
            gmail.login(address, password)
            gmail.send_message(mail)
    except smtplib.SMTPAuthenticationError:
        raise No(502, "mail_failed", "Gmail refused the app password. Make a new one and put it in GMAIL_APP_PASSWORD in the .env file.") from None
    except (OSError, smtplib.SMTPException):
        raise No(502, "mail_failed", "The email could not be sent. Check the internet connection and try again.") from None


def check(ticket: str, code: str) -> str:
    """The user id, if the code is right. No `await` around this, so two requests cannot both use one code."""
    key = _hash(ticket)
    o = _open.get(key)
    if not o or o["end"] < time.time():
        _open.pop(key, None)
        raise No(401, "code_too_old", "This code does not work any more. Ask for a new one.")
    if not secrets.compare_digest(_hash(ticket, code), o["code"]):
        o["wrong"] += 1
        if o["wrong"] >= MAX_WRONG:
            del _open[key]
            raise No(429, "too_many_tries", "Too many wrong codes. Ask for a new one.")
        left = MAX_WRONG - o["wrong"]
        raise No(401, "wrong_code", f"The code is wrong. You can try {left} more {'time' if left == 1 else 'times'}.")
    del _open[key]
    return o["user_id"]
