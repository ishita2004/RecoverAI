"""Sign in with Microsoft (Entra ID). PROPOSED by role A, not in contract 1.0.

It is on when ENTRA_TENANT_ID and ENTRA_CLIENT_ID are in the .env file. Both are only names of our app, not secrets, and there is no client secret.
  1. The browser asks for a ticket and gets a random word (the nonce) for this one try.
  2. The person signs in on Microsoft's own page. We never see the password. The browser gets a signed ID token (with PKCE, src/microsoft.ts).
  3. Here the token is checked: Microsoft's signature, our directory, our app, not too old, and the nonce of this ticket.
That is authentication. The people of this demo are invented, so a person then chooses who they are, as with the code by Gmail.
If the app in Entra ID has app roles (specialist, manager, ...) and gives them to accounts, only the people with these roles can be chosen.
ENTRA_ALLOWED_ACCOUNTS (emails with commas between them) lets in only these accounts. Without it every account of the directory may sign in.
A token, a name or an email of a real account is never saved and never logged.
"""

import hashlib
import os
import re
import secrets
import time
from collections.abc import Iterable
from typing import Any

import jwt

TICKET_SECONDS, CHOOSE_SECONDS, MOST = 600, 300, 1000
_ID = re.compile(r"[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}", re.I)

_open: dict[str, dict[str, Any]] = {}     # hash of the ticket -> nonce, end
_proved: dict[str, dict[str, Any]] = {}   # hash of the pass -> roles or None, end
_keys: dict[str, jwt.PyJWKClient] = {}


class No(Exception):
    def __init__(self, status: int, code: str, message: str) -> None:
        self.status, self.code, self.message = status, code, message
        super().__init__(message)


def _settings() -> tuple[str, str]:
    return os.environ.get("ENTRA_TENANT_ID", "").strip(), os.environ.get("ENTRA_CLIENT_ID", "").strip()


def ready() -> bool:
    return all(_ID.fullmatch(s) for s in _settings())


def _hash(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()


def _keep(where: dict[str, dict[str, Any]], seconds: int, **what: Any) -> str:
    now = time.time()
    for key in [k for k, o in where.items() if o["end"] < now]:
        del where[key]
    while len(where) >= MOST:  # nobody can fill the memory
        where.pop(next(iter(where)))
    secret = secrets.token_urlsafe(32)
    where[_hash(secret)] = {**what, "end": now + seconds}
    return secret


def _take(where: dict[str, dict[str, Any]], secret: str) -> dict[str, Any]:
    """Each one works once."""
    o = where.pop(_hash(secret), None)
    if not o or o["end"] < time.time():
        raise No(401, "sign_in_too_old", "This sign-in took too long or was already used. Start again.")
    return o


def start() -> dict[str, str]:
    tenant, client = _settings()
    if not ready():
        raise No(409, "conflict", "Sign-in with Microsoft is off.")
    nonce = secrets.token_urlsafe(24)
    return {"ticket": _keep(_open, TICKET_SECONDS, nonce=nonce), "nonce": nonce, "client_id": client, "address": f"https://login.microsoftonline.com/{tenant}/oauth2/v2.0"}


def _signing_key(token: str) -> Any:
    tenant = _settings()[0]
    keys = _keys.setdefault(tenant, jwt.PyJWKClient(f"https://login.microsoftonline.com/{tenant}/discovery/v2.0/keys", timeout=10))
    return keys.get_signing_key_from_jwt(token).key


def check(ticket: str, token: str, known_roles: Iterable[str]) -> dict[str, Any]:
    """The name on the account, and a pass to choose a person with. Asks Microsoft for its public keys, so call it in a thread."""
    nonce, (tenant, client) = _take(_open, ticket)["nonce"], _settings()
    try:
        claims = jwt.decode(token, _signing_key(token), algorithms=["RS256"], audience=client, issuer=f"https://login.microsoftonline.com/{tenant}/v2.0", leeway=60,
                            options={"require": ["exp", "iat", "iss", "aud", "sub", "tid", "nonce"]})
    except jwt.PyJWKClientConnectionError:
        raise No(502, "microsoft_not_reached", "Microsoft does not answer. Check the internet connection, or use another way to sign in.") from None
    except jwt.PyJWTError:
        raise No(401, "not_signed_in", "Microsoft's answer could not be confirmed. Start again.") from None
    if claims["tid"].lower() != tenant.lower() or not secrets.compare_digest(str(claims["nonce"]).encode(), nonce.encode()):
        raise No(401, "not_signed_in", "Microsoft's answer could not be confirmed. Start again.")
    account = str(claims.get("preferred_username") or claims.get("email") or "").strip().lower()
    allowed = {a.strip().lower() for a in os.environ.get("ENTRA_ALLOWED_ACCOUNTS", "").split(",") if a.strip()}
    if allowed and account not in allowed:
        raise No(403, "account_not_allowed", "This Microsoft account may not use RecoverAI. Ask the admin.")
    given = claims.get("roles")
    roles = None if given is None else sorted({str(r).lower() for r in given} & set(known_roles))
    if roles == []:
        raise No(403, "account_not_allowed", "This Microsoft account has no role in RecoverAI. Ask the admin.")
    return {"pass": _keep(_proved, CHOOSE_SECONDS, roles=roles), "name": str(claims.get("name") or "your account")[:80], "roles": roles}


def choose(secret: str, role: str) -> None:
    """Uses up the pass. A role that Microsoft did not give is refused."""
    roles = _take(_proved, secret)["roles"]
    if roles is not None and role not in roles:
        raise No(403, "not_allowed", "Your Microsoft account does not have this role. Start again.")
