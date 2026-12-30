"""The company guides: what the assistant knows besides the claims. PROPOSED by role A, not in contract 1.0.

Each guide is a file in the folder guides/. Its first lines say who may read it, and every "## " starts a part. The assistant looks up
parts, never whole guides, so an answer can say exactly where it comes from. The texts are invented for this demo and follow the real rules of the app.
A copy goes to Azure Blob Storage (blobs.py). The app always reads its own files, so it works without Azure."""

import re
from dataclasses import dataclass
from functools import cache
from pathlib import Path
from typing import Any

FOLDER = Path(__file__).parent / "guides"
ONLINE = "company-guides"  # the folder in Azure
ROLES = ("specialist", "manager", "legal", "finance", "compliance", "admin")


@dataclass(frozen=True)
class Guide:
    id: str
    title: str
    roles: tuple[str, ...]
    about: str
    parts: tuple[tuple[str, str, str], ...]  # key for the address, heading, text
    file: str
    data: bytes


def _read(path: Path) -> Guide:
    data = path.read_bytes().replace(b"\r\n", b"\n")
    _, head, body = data.decode("utf-8").split("---\n", 2)
    h = dict(line.split(": ", 1) for line in head.strip().splitlines())
    parts = [p.strip().split("\n", 1) for p in re.split(r"^## ", body, flags=re.M) if p.strip()]
    roles = tuple(r.strip() for r in h["for"].split(","))
    if unknown := set(roles) - set(ROLES):
        raise ValueError(f"{path.name}: unknown role {unknown}")
    return Guide(h["id"], h["title"], roles, h["about"], tuple((re.sub(r"[^a-z0-9]+", "-", head.lower()).strip("-"), head.strip(), " ".join(text.split())) for head, text in parts), path.name, data)


@cache
def everything() -> tuple[Guide, ...]:
    return tuple(sorted((_read(p) for p in FOLDER.glob("*.md")), key=lambda g: g.id))


def of(role: str) -> list[Guide]:
    return [g for g in everything() if role in g.roles]


def parts(guides: list[Guide] | tuple[Guide, ...]) -> list[dict[str, Any]]:
    """One card for each part, in the form of assistant.py."""
    return [{"topic": "guide", "text": text, "label": f"{g.title}, {head[0].lower() + head[1:] if head.split()[0].isalpha() and not head.split()[0].isupper() else head}", "path": f"guides/{g.id}/{key}", "case_id": None, "source": None}
            for g in guides for key, head, text in g.parts]
