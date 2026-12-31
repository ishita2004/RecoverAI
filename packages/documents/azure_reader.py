"""Reads scans and photos with Azure AI Document Intelligence (the model "prebuilt-read").

Optional. It is on when AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT and AZURE_DOCUMENT_INTELLIGENCE_KEY are set.
`read_image` returns None when it is off, or when Azure does not answer. The reader then uses Tesseract,
so a paper can always be read. After a problem Azure is left alone for a minute, so that not every page waits for it.
Only pictures of pages are sent. A PDF that already has text never leaves the computer because of this file.
The key and the text of a paper are never written to the log.
"""

import io
import logging
import os
import re
import threading
import time
from urllib.parse import urlsplit

log = logging.getLogger("recoverai.documents")

API_VERSION = "2024-11-30"
MODEL = "prebuilt-read"
SECONDS = 40           # for one page, with the waiting
REST_SECONDS = 60      # after a problem
MAX_BYTES = 4_000_000  # the free tier takes files up to 4 MB

_lock = threading.Lock()
_state = {"read": 0, "failed": 0, "rest_until": 0.0, "problem": ""}


class _Problem(Exception):
    pass


def _settings() -> tuple[str, str]:
    return (os.environ.get("AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT", "").strip().rstrip("/"),
            os.environ.get("AZURE_DOCUMENT_INTELLIGENCE_KEY", "").strip())


def ready() -> bool:
    endpoint, key = _settings()
    return endpoint.startswith("https://") and bool(key)


def note() -> str:
    """One line for the admin's page about the system."""
    if not ready():
        return "Scans are read by Tesseract."
    if _state["problem"]:
        return f"Azure Document Intelligence did not answer the last time ({_state['problem']}), so Tesseract reads the scans."
    return f"Scans are read by Azure Document Intelligence: {_state['read']} pages since the start. Tesseract helps if it does not answer."


def _small_enough(data: bytes) -> bytes:
    if len(data) <= MAX_BYTES:
        return data
    from PIL import Image, ImageOps
    image = ImageOps.exif_transpose(Image.open(io.BytesIO(data))).convert("RGB")
    image.thumbnail((3500, 3500))
    out = io.BytesIO()
    image.save(out, "JPEG", quality=85)
    return out.getvalue()


def _wait_seconds(answer, default: float) -> float:
    try:
        return min(10.0, max(0.5, float(answer.headers.get("Retry-After", default))))
    except ValueError:
        return default


def _ask(client, data: bytes) -> dict:
    endpoint, key = _settings()
    head, end = {"Ocp-Apim-Subscription-Key": key}, time.monotonic() + SECONDS
    url = f"{endpoint}/documentintelligence/documentModels/{MODEL}:analyze?api-version={API_VERSION}"
    answer = client.post(url, content=data, headers={**head, "Content-Type": "application/octet-stream"})
    while answer.status_code == 429 and time.monotonic() < end:  # the free tier allows one page a second
        time.sleep(_wait_seconds(answer, 1.5))
        answer = client.post(url, content=data, headers={**head, "Content-Type": "application/octet-stream"})
    if answer.status_code != 202:
        raise _Problem(f"code {answer.status_code}")
    place = answer.headers.get("Operation-Location", "")
    if urlsplit(place)[:2] != urlsplit(endpoint)[:2]:  # the key goes to our own resource only
        raise _Problem("unknown address")
    while time.monotonic() < end:
        time.sleep(_wait_seconds(answer, 1.0))
        answer = client.get(place, headers=head)
        if answer.status_code == 429:
            continue
        if answer.status_code != 200:
            raise _Problem(f"code {answer.status_code}")
        body = answer.json()
        if body["status"] == "succeeded":
            return body["analyzeResult"]
        if body["status"] not in ("running", "notStarted"):
            raise _Problem(re.sub(r"\W", "", str((body.get("error") or {}).get("code", "failed")))[:40])
    raise _Problem("too slow")


def read_image(data: bytes) -> tuple[str, int | None, int] | None:
    """The text, the average confidence of the words (0 to 100) and the number of words. None: use Tesseract."""
    if not ready() or time.monotonic() < _state["rest_until"]:
        return None
    try:
        import httpx
        with httpx.Client(timeout=httpx.Timeout(20, connect=5)) as client:
            result = _ask(client, _small_enough(data))
        pages = result.get("pages") or []
        words = [w for p in pages for w in p.get("words") or []]
        text = "\n".join(line["content"] for p in pages for line in p.get("lines") or [])
    except Exception as exc:  # whatever happens, Tesseract can still read the page
        why = str(exc) if isinstance(exc, _Problem) else type(exc).__name__
        with _lock:
            _state.update(failed=_state["failed"] + 1, problem=why, rest_until=time.monotonic() + REST_SECONDS)
        log.warning("Azure Document Intelligence did not read a page (%s). Tesseract reads it.", why)
        return None
    with _lock:
        _state.update(read=_state["read"] + 1, problem="")
    return text, round(100 * sum(w["confidence"] for w in words) / len(words)) if words else None, len(words)
