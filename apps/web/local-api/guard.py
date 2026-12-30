"""A tracking number for every request, limits on how often a person may ask, and how fast the API answers. PROPOSED by role A.

Every answer has the header X-Request-ID, such as R-3f9a1c20b7. The same number is in the log of the API and of the agent container
that did the work, so one click can be followed. The log never holds a sign-in token, a name, a question or the text of a paper."""

import json
import logging
import math
import re
import secrets
import sys
import time
import traceback
from collections import defaultdict, deque
from collections.abc import Callable
from contextvars import ContextVar
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import watch

REQUEST_ID: ContextVar[str] = ContextVar("request_id", default="")
_ID = re.compile(r"R-[0-9a-f]{10}")
SLOW_MS = 2000
QUIET = ("/health", "/metrics")  # Docker and Prometheus ask these all day
MINUTE = 60.0

# name, how many in one minute for one person, method, path. The first match counts, and every request also counts for "all".
LIMITS: tuple[tuple[str, int, str, re.Pattern[str]], ...] = (
    ("AI", 12, "POST", re.compile(r"/assistant/ask|/proposals/[^/]+/before-send|/cases/[^/]+/(?:try-again|read-again)")),
    ("papers", 60, "POST", re.compile(r"/cases/[^/]+/documents(?:/[^/]+/edit)?")),
    ("reports", 20, "GET", re.compile(r"/cases/[^/]+/report")),
    ("new claims", 30, "POST", re.compile(r"/claims/import|/finder/[^/]+/open")),
    ("other side", 30, "POST", re.compile(r"/other-side/.+")),
)
ALL = 1500  # an open case asks about 6 things a second while an agent works, so this is far above normal use

log = logging.getLogger("recoverai.requests")


def start_log() -> None:
    """One JSON line for each event, on the normal output. Docker keeps it."""
    out = logging.StreamHandler(sys.stdout)
    out.setFormatter(logging.Formatter("%(message)s"))
    log.handlers[:], log.propagate = [out], False
    log.setLevel(logging.INFO)


def write(event: str, **fields: Any) -> None:
    log.info(json.dumps({"time": datetime.now(UTC).isoformat(timespec="milliseconds"), "event": event, "request_id": REQUEST_ID.get(), **fields}))


def known(number: str) -> str:
    """The number of another program of ours. Anything else is dropped, so nobody can write into the log."""
    return number if _ID.fullmatch(number) else ""


class Limits:
    def __init__(self) -> None:
        self.on = False  # server.py turns it on when the app really runs
        self._seen: dict[tuple[str, str], deque[float]] = defaultdict(deque)

    def wait(self, who: str, method: str, path: str) -> tuple[str, int] | None:
        """None if this may go on. Otherwise what was too much, and the seconds to wait. A refused request does not count."""
        if not self.on or method == "OPTIONS" or path in QUIET:
            return None
        now, groups = time.monotonic(), [("all", ALL)]
        if found := next(((name, most) for name, most, m, p in LIMITS if m == method and p.fullmatch(path)), None):
            groups.append(found)
        for name, most in groups:
            times = self._seen[who, name]
            while times and now - times[0] >= MINUTE:
                times.popleft()
            if len(times) >= most:
                return name, max(1, math.ceil(MINUTE - (now - times[0])))
        for name, _ in groups:
            self._seen[who, name].append(now)
        return None


limits = Limits()
_times: deque[tuple[float, float, int]] = deque(maxlen=50000)
_cases: dict[str, str] = {}  # the request that made a case go on, so the agent can write the same number


def about(case_id: str) -> None:
    _cases[case_id] = REQUEST_ID.get()


def continue_for(case_id: str) -> None:
    REQUEST_ID.set(_cases.get(case_id, ""))


def percentile(values: list[float], pct: int) -> float:
    return sorted(values)[max(0, math.ceil(len(values) * pct / 100) - 1)] if values else 0.0


def summary() -> dict[str, int]:
    """The last hour. A 503 is no crash: it says that the AI model does not answer, and that has its own line."""
    rows = [r for r in _times if time.monotonic() - r[0] < 3600]
    return {"requests": len(rows), "p95_ms": round(percentile([ms for _, ms, status in rows if status != 429], 95)),
            "errors": sum(status == 500 for *_, status in rows), "refused": sum(status == 429 for *_, status in rows)}


def _place(e: Exception) -> str:
    """Where it broke, without the message, because that can hold words of a paper."""
    return " < ".join(f"{Path(f.filename).name}:{f.lineno}" for f in reversed(traceback.extract_tb(e.__traceback__)[-4:]))


class Guard:
    """Plain ASGI, so it also sees the errors that nobody expected."""

    def __init__(self, app: Any, who: Callable[[str], str | None]) -> None:
        self.app, self.who = app, who

    async def __call__(self, scope: Any, receive: Any, send: Any) -> None:
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        headers = {k: v.decode("latin-1") for k, v in scope["headers"]}
        user = self.who(headers.get(b"authorization", ""))
        number = known(headers.get(b"x-request-id", "")) or f"R-{secrets.token_hex(5)}"
        REQUEST_ID.set(number)
        start, status = time.perf_counter(), 0

        async def answer(message: Any) -> None:
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
                message = {**message, "headers": [*message.get("headers", []), (b"x-request-id", number.encode())]}
            await send(message)

        async def refuse(code: int, name: str, text: str, *more: tuple[bytes, bytes]) -> None:
            body = json.dumps({"error": {"code": name, "message": text}}).encode()
            await answer({"type": "http.response.start", "status": code, "headers": [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode()), *more]})
            await answer({"type": "http.response.body", "body": body})

        broke: dict[str, str] = {}
        if too_much := limits.wait(user or f"address {(scope.get('client') or ['unknown'])[0]}", scope["method"], scope["path"]):
            broke = {"limit": too_much[0]}
            await refuse(429, "too_many_requests", f"That was too often in one minute. Wait {too_much[1]} seconds, then try again.", (b"retry-after", str(too_much[1]).encode()))
        else:
            try:
                await self.app(scope, receive, answer)
            except Exception as e:
                broke = {"error": type(e).__name__, "place": _place(e)}
                if status:  # half of the answer is already gone
                    status = 500
                else:
                    await refuse(500, "server_error", f"Something went wrong on our side. Please try again. If it happens again, tell the administrator this number: {number}.")
        ms = (time.perf_counter() - start) * 1000
        if scope["path"] in QUIET:
            return
        route = getattr(scope.get("route"), "path", "unknown")
        _times.append((time.monotonic(), ms, status))
        if scope["method"] != "OPTIONS":
            watch.request(scope["method"], route, status, ms)
        # The pages ask again every second or two. Those answers are only counted, or the log would be full of them.
        if scope["method"] not in ("GET", "OPTIONS") or status >= 400 or ms > SLOW_MS:
            write("request", method=scope["method"], route=route, status=status, ms=round(ms), user=user, **broke)
