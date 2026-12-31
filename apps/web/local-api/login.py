"""Sign-in with a password, and the tokens for every real sign-in (see also mail_code.py). PROPOSED by role A, for the local run only, until the team's company sign-in exists.

It is off by default: the login page then shows the invented people to choose from. To turn it on:
  1. double-click set-password.cmd and give each person a password;
  2. add the line LOGIN_MODE=password to the .env file, and start the app again.
Only a salted hash of a password is kept, in data-login/. Tokens are random, last eight hours and are lost on a restart.
"""

import hashlib
import json
import os
import secrets
import time
from pathlib import Path

import entra
import mail_code

FILE = Path(__file__).parent / "data-login" / "passwords.json"
TOKEN_SECONDS = 8 * 3600
MAX_WRONG, WAIT_SECONDS = 5, 300
MIN_LENGTH = 10

_tokens: dict[str, tuple[str, float]] = {}  # hash of the token -> user id, end time
_wrong: dict[str, list[float]] = {}         # email -> times of wrong passwords


class TooManyTries(Exception):
    pass


def _hash(password: str, salt: bytes) -> str:
    return hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1).hex()


def _key(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _read() -> dict[str, dict[str, str]]:
    return json.loads(FILE.read_text("utf-8")) if FILE.exists() else {}


def set_password(email: str, password: str) -> None:
    if len(password) < MIN_LENGTH:
        raise ValueError(f"Use at least {MIN_LENGTH} characters.")
    salt, saved = secrets.token_bytes(16), _read()
    saved[email.lower()] = {"salt": salt.hex(), "hash": _hash(password, salt)}
    FILE.parent.mkdir(exist_ok=True)
    FILE.write_text(json.dumps(saved, indent=1), encoding="utf-8")


def sign_in(email: str, password: str, user_id: str | None) -> str | None:
    """A new token, or None. An unknown person takes as long as a wrong password, so nobody can find out who exists."""
    email, now = email.strip().lower(), time.time()
    recent = _wrong[email] = [t for t in _wrong.get(email, []) if now - t < WAIT_SECONDS]
    if len(recent) >= MAX_WRONG:
        raise TooManyTries
    saved = _read().get(email, {"salt": "00" * 16, "hash": ""})
    right = secrets.compare_digest(_hash(password, bytes.fromhex(saved["salt"])), saved["hash"])
    if not right or user_id is None:
        recent.append(now)
        return None
    _wrong.pop(email, None)
    return give_token(user_id)


def give_token(user_id: str) -> str:
    """Only after somebody has shown who they are."""
    now = time.time()
    for old in [k for k, (_, end) in _tokens.items() if end < now]:
        del _tokens[old]
    token = secrets.token_urlsafe(32)
    _tokens[_key(token)] = (user_id, now + TOKEN_SECONDS)
    return token


def mode() -> str:
    """choose, password, code or microsoft. With the Gmail lines in .env a code is needed, unless LOGIN_MODE says something else.
    Sign in with Microsoft is a second way beside a password or a code, and the only one without them. `choose` turns every check off."""
    asked = os.environ.get("LOGIN_MODE", "").strip().lower()
    return asked if asked in ("choose", "password", "code") or asked == "microsoft" and entra.ready() else "code" if mail_code.ready() else "microsoft" if entra.ready() else "choose"


def user_of(token: str) -> str | None:
    user_id, end = _tokens.get(_key(token), (None, 0.0))
    return user_id if end > time.time() else None


def sign_out(token: str) -> None:
    _tokens.pop(_key(token), None)


if __name__ == "__main__":
    import getpass
    who = input("Email, for example asha@example.com: ")
    first = getpass.getpass("New password (it is not shown while you type): ")
    if first != getpass.getpass("The same password again: "):
        raise SystemExit("The two passwords are different. Nothing was changed.")
    try:
        set_password(who.strip(), first)
    except ValueError as e:
        raise SystemExit(str(e)) from None
    print("Saved. Add LOGIN_MODE=password to the .env file, then start the app again.")
