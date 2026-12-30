"""Keeps the cases, so a restart does not lose them: always in files on this computer, and also in PostgreSQL if there is one (database.py).
Both get the same state in the same moment. At the start the newer one is used, so the app also works when the database is gone.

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
import logging
import sqlite3
import uuid
from contextlib import closing
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any

from connectors.records import ActionRecord, Approval, Proposal

from database import Database

log = logging.getLogger("recoverai.saving")
FORMAT = 1
# Temporal's own file is very slow without this. Safe when the app is closed or stops suddenly.
FAST_FILE = ["--sqlite-pragma", "journal_mode=WAL", "--sqlite-pragma", "synchronous=NORMAL"]
PLAIN = ("outputs", "created", "details", "closed", "runs", "deals", "injuries", "done", "opened", "warnings", "read", "seals", "removed", "edits", "earlier", "online", "courts", "access", "agreements")  # kept as they are
NO_SAMPLES = "no-samples"  # a file with this name in the data folder
ADD_SAMPLES = "add-samples"  # the same, from add-samples.cmd: the next start adds the sample cases that are not there
SETS = ("counted", "started")


def code_version(*files: Path) -> str:
    return f"{FORMAT}-" + hashlib.sha256(b"".join(f.read_bytes().replace(b"\r\n", b"\n") for f in files)).hexdigest()[:16]


class Files:
    def __init__(self, folder: Path, version: str, outside: bool = False, db: Database | None = None) -> None:
        self.folder, self.version, self.outside = folder, version, outside  # outside: Temporal runs in its own container and keeps its own file
        self.cases, self.workflows = folder / "cases.db", folder / "workflows.db"
        self._saved_files: set[str] = set()
        self.db, self._from_db = db, False
        self.line, self.revision = uuid.uuid4().hex, 0  # one line for each new set of cases, and a number for each save
        self.empty = (folder / NO_SAMPLES).exists()  # empty-start.cmd: begin without the sample cases
        self.add = (folder / ADD_SAMPLES).exists()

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

    def _facts(self) -> dict[str, Any] | None:
        """Version, line and revision of the file, or None if there is no file that can be used."""
        if not self.cases.exists() or not (self.outside or self.workflows.exists()):
            return None
        try:
            with closing(self._open()) as db:
                found = {k: json.loads(v) for k, v in db.execute("SELECT key, value FROM state WHERE key IN ('version', 'line', 'revision')")}
        except sqlite3.DatabaseError:
            log.error("The file cases.db is damaged.")
            return None
        return found if found.get("version") == self.version else None

    def prepare(self) -> bool:
        """True if there is saved work to continue. Otherwise the folder is new and empty."""
        mine, theirs = self._facts(), self.db.facts() if self.db else None
        if theirs and theirs.get("version") == self.version and (self.outside or self.workflows.exists()):
            if mine is None or (mine.get("line") == theirs.get("line") and theirs["revision"] >= mine["revision"]):
                self._from_db = True
        if mine or self._from_db:
            if mine is None and self.cases.exists():  # damaged, or of an older version
                self.cases.rename(self.cases.with_name(f"cases-old-{datetime.now():%Y%m%d-%H%M%S}.db"))
            self.folder.mkdir(parents=True, exist_ok=True)
            return True
        if self.folder.exists() and any(f.name not in (NO_SAMPLES, ADD_SAMPLES) for f in self.folder.iterdir()):
            self.put_aside()
        self.folder.mkdir(parents=True, exist_ok=True)
        if self.empty:
            (self.folder / NO_SAMPLES).touch()
        return False

    def samples_added(self) -> None:
        """After the first save, so a stop in between only means that the next start tries again."""
        self.add = False
        (self.folder / ADD_SAMPLES).unlink(missing_ok=True)

    def _state(self, store: Any, x: Any) -> dict[str, Any]:
        return {
            "version": self.version, "line": self.line, "revision": self.revision, "samples_day": x.samples_day.isoformat(), "starting": sorted(x.starting),
            "store": {"cases": store._cases, "proposals": store._proposals, "events": store.events, "counter": store._counter},
            "extra": {**{k: getattr(x, k) for k in PLAIN}, **{k: sorted(getattr(x, k)) for k in SETS}},
            "approvals": [{**a.__dict__, "expires_at": a.expires_at.isoformat()} for a in x.records.approvals.values()],
            "approved": [p.__dict__ for p in x.records.proposals.values()],
            "actions": [a.__dict__ for a in x.action_log._by_key.values()],
            "sent": {name: getattr(x.systems, name).received for name in ("mailbox", "claims", "ledger")}}

    def save(self, store: Any, x: Any) -> None:
        self.revision += 1
        state = self._state(store, x)
        new = [i for i in x.files if i not in self._saved_files]
        with closing(self._open()) as db, db:  # the inner `db` is one transaction: all of it or nothing
            db.executemany("INSERT OR REPLACE INTO state VALUES (?, ?)", [(k, json.dumps(v)) for k, v in state.items()])
            db.executemany("INSERT OR REPLACE INTO files VALUES (?, ?, ?)", [(i, x.files[i][1], x.files[i][0]) for i in new])
        self._saved_files.update(new)
        if self.db:
            self.db.write(state, x.files, x.online)

    def _read_file(self) -> tuple[dict[str, Any], dict[str, tuple[bytes, str]]]:
        with closing(self._open()) as db:
            return ({k: json.loads(v) for k, v in db.execute("SELECT key, value FROM state")},
                    {i: (data, kind) for i, kind, data in db.execute("SELECT id, type, data FROM files")})

    def load(self, store: Any, x: Any) -> list[str]:
        """Fills the store. Returns the cases that were still waiting for more documents."""
        in_file = self._read_file() if self.cases.exists() else ({}, {})
        state, x.files = in_file
        if self._from_db:
            try:
                state, x.files = self.db.read()
            except Exception as e:
                if not state:
                    raise
                log.error("The database could not be read (%s), so the file is used.", type(e).__name__)
        self._saved_files = set(in_file[1])
        self.line, self.revision = state.get("line") or self.line, state.get("revision", 0)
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
