"""Keeps the cases in files on this computer, so a restart does not lose them. PROPOSED by role A, for the local run only.
Role B's PostgreSQL database replaces this.

  data/cases.db      everything this API knows: cases, suggestions, decisions, history, letters and files
  data/workflows.db  the place of every case in role D's workflow, written by Temporal itself

The two belong together. cases.db is written before Temporal hears that a step is done. `done` remembers the
last step of each workflow: if the computer stops in between, Temporal asks again and gets the same answer,
so no step happens twice.

If the workflow code changed since the data was saved, old workflows cannot continue. The old folder is then
renamed, never deleted, and the sample cases are prepared again.
"""

import hashlib
import json
import sqlite3
from contextlib import closing
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any

from connectors.records import ActionRecord, Approval, Proposal

FORMAT = 1
# Temporal's own file is very slow without this. Safe when the app is closed or stops suddenly.
FAST_FILE = ["--sqlite-pragma", "journal_mode=WAL", "--sqlite-pragma", "synchronous=NORMAL"]
PLAIN = ("outputs", "created", "details", "closed", "runs", "deals", "injuries", "done", "opened", "warnings", "read", "seals", "removed", "edits", "earlier")  # kept as they are
NO_SAMPLES = "no-samples"  # a file with this name in the data folder
SETS = ("counted", "started")


def code_version(*files: Path) -> str:
    return f"{FORMAT}-" + hashlib.sha256(b"".join(f.read_bytes().replace(b"\r\n", b"\n") for f in files)).hexdigest()[:16]


class Files:
    def __init__(self, folder: Path, version: str, outside: bool = False) -> None:
        self.folder, self.version, self.outside = folder, version, outside  # outside: Temporal runs in its own container and keeps its own file
        self.cases, self.workflows = folder / "cases.db", folder / "workflows.db"
        self._saved_files: set[str] = set()
        self.empty = (folder / NO_SAMPLES).exists()  # empty-start.cmd: begin without the sample cases

    def _open(self) -> sqlite3.Connection:
        db = sqlite3.connect(self.cases, timeout=10)
        db.execute("CREATE TABLE IF NOT EXISTS state (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
        db.execute("CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, type TEXT NOT NULL, data BLOB NOT NULL)")
        return db

    def put_aside(self) -> Path:
        """Renames the folder. This fails if another copy of the API still uses it, which is what we want."""
        target = self.folder.with_name(f"{self.folder.name}-old-{datetime.now():%Y%m%d-%H%M%S}")
        self.folder.rename(target)
        return target

    def prepare(self) -> bool:
        """True if there is saved work to continue. Otherwise the folder is new and empty."""
        if self.folder.exists() and any(f.name != NO_SAMPLES for f in self.folder.iterdir()):
            if self.cases.exists() and (self.outside or self.workflows.exists()):
                with closing(self._open()) as db:
                    row = db.execute("SELECT value FROM state WHERE key = 'version'").fetchone()
                if row and json.loads(row[0]) == self.version:
                    return True
            self.put_aside()
        self.folder.mkdir(parents=True, exist_ok=True)
        if self.empty:
            (self.folder / NO_SAMPLES).touch()
        return False

    def save(self, store: Any, x: Any) -> None:
        state = {
            "version": self.version, "samples_day": x.samples_day.isoformat(), "starting": sorted(x.starting),
            "store": {"cases": store._cases, "proposals": store._proposals, "events": store.events, "counter": store._counter},
            "extra": {**{k: getattr(x, k) for k in PLAIN}, **{k: sorted(getattr(x, k)) for k in SETS}},
            "approvals": [{**a.__dict__, "expires_at": a.expires_at.isoformat()} for a in x.records.approvals.values()],
            "approved": [p.__dict__ for p in x.records.proposals.values()],
            "actions": [a.__dict__ for a in x.action_log._by_key.values()],
            "sent": {name: getattr(x.systems, name).received for name in ("mailbox", "claims", "ledger")}}
        new = [i for i in x.files if i not in self._saved_files]
        with closing(self._open()) as db, db:  # the inner `db` is one transaction: all of it or nothing
            db.executemany("INSERT OR REPLACE INTO state VALUES (?, ?)", [(k, json.dumps(v)) for k, v in state.items()])
            db.executemany("INSERT OR REPLACE INTO files VALUES (?, ?, ?)", [(i, x.files[i][1], x.files[i][0]) for i in new])
        self._saved_files.update(new)

    def load(self, store: Any, x: Any) -> list[str]:
        """Fills the store. Returns the cases that were still waiting for more documents."""
        with closing(self._open()) as db:
            state = {k: json.loads(v) for k, v in db.execute("SELECT key, value FROM state")}
            x.files = {i: (data, kind) for i, kind, data in db.execute("SELECT id, type, data FROM files")}
        self._saved_files = set(x.files)
        s, extra = state["store"], state["extra"]
        store._cases, store._proposals, store.events, store._counter = s["cases"], s["proposals"], s["events"], s["counter"]
        for k in PLAIN:
            setattr(x, k, extra.get(k, getattr(x, k)))  # data saved by an older version does not have the newest ones
        for k in SETS:
            setattr(x, k, set(extra[k]))
        x.samples_day = date.fromisoformat(state["samples_day"])
        x.records.approvals.update({a["id"]: Approval(**{**a, "expires_at": datetime.fromisoformat(a["expires_at"]).astimezone(UTC)}) for a in state["approvals"]})
        x.records.proposals.update({p["id"]: Proposal(**p) for p in state["approved"]})
        x.action_log._by_key.update({a["unique_key"]: ActionRecord(**a) for a in state["actions"]})
        for name, received in state["sent"].items():
            getattr(x.systems, name).received.extend(received)
        return state["starting"]
