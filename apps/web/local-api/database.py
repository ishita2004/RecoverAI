"""Keeps the cases in PostgreSQL, in the tables of ../../../migrations. Used when CASES_DATABASE_URL is set, as in Docker.

The file cases.db is written too, at the same moment. So if the database stops, the website goes on with the file, and the
database gets everything it missed when it is back. saving.py decides at the start which of the two is newer.

  python database.py status | up | down     see migrations/README.md"""

import json
import logging
import os
import re
import sys
import time
from dataclasses import dataclass
from datetime import UTC, date, datetime
from hashlib import sha256
from pathlib import Path
from typing import Any

import psycopg
from psycopg import sql
from psycopg.types.json import Json, Jsonb

MIGRATIONS = Path(__file__).resolve().parents[3] / "migrations"
RETRY = 15.0  # seconds before a database that did not answer is asked again
LOCK = 7_301_042  # only one program may save into this database
log = logging.getLogger("recoverai.database")
_NOT_ALLOWED = re.compile(r"(?<!\\)((?:\\\\)*)\\u0000|[\ud800-\udfff]")  # PostgreSQL cannot store these signs, and a broken PDF can have them


@dataclass(frozen=True)
class Table:
    columns: dict[str, str]                   # name -> text, int, date, time or json
    parents: tuple[tuple[str, str], ...] = ()  # column -> table that must have this id
    can_go: bool = False                      # rows that the app takes away are deleted here too


MONEY = {"amount_minor": "int", "currency": "text"}
TABLES = {  # parents come before their children
    "claims": Table({"loss_type": "text", "loss_date": "date", "jurisdiction": "text", "paid_minor": "int", "deductible_minor": "int", "salvage_minor": "int", "currency": "text"}),
    "cases": Table({"claim_id": "text", "owner_id": "text", "stage": "text", "limitation_date": "date", "third_party_fault_pct": "int", "recoverable_minor": "int", "expected_net_minor": "int",
                    "recovered_minor": "int", "currency": "text", "stop_reason": "text", "probability_pct": "int", "remaining_cost_minor": "int"}, (("claim_id", "claims"),)),
    "parties": Table({"case_id": "text", "role": "text", "name": "text", "insurer": "text", "contact": "text"}, (("case_id", "cases"),), True),
    "documents": Table({"case_id": "text", "storage_key": "text", "type": "text", "checksum": "text", "pages": "json"}, (("case_id", "cases"),), True),
    "facts": Table({"case_id": "text", "document_id": "text", "page": "int", "value": "text", "confidence_pct": "int"}, (("case_id", "cases"), ("document_id", "documents")), True),
    "proposals": Table({"case_id": "text", "agent": "text", "decision_type": "text", "output": "json", "versions": "json", "evidence": "json", "status": "text"}, (("case_id", "cases"),)),
    "approvals": Table({"proposal_id": "text", "approver_id": "text", "decision": "text", "reason": "text", "payload_hash": "text", "expires_at": "time"}, (("proposal_id", "proposals"),)),
    "demands": Table({"case_id": "text", **MONEY, "status": "text", "sent_at": "time"}, (("case_id", "cases"),), True),
    "offers": Table({"demand_id": "text", **MONEY, "terms": "text", "status": "text", "document_id": "text"}, (("demand_id", "demands"),), True),
    "payments": Table({"case_id": "text", "bank_reference": "text", **MONEY, "match_status": "text"}, (("case_id", "cases"),), True),
    "actions": Table({"approval_id": "text", "action_type": "text", "unique_key": "text", "status": "text", "reason": "text"}, (("approval_id", "approvals"),)),
    "events": Table({"case_id": "text", "actor": "text", "action": "text", "details": "json"}, (("case_id", "cases"),)),
}
LISTS = ("parties", "documents", "facts", "demands", "offers", "payments")  # the lists of a case that are a table

Rows = dict[str, dict[str, tuple[int, dict[str, Any]]]]  # table -> id -> place in its list, row


# ------------------------------------------------------------------ from the state of the app to rows, and back

def split(state: dict[str, Any]) -> tuple[Rows, dict[str, Any]]:
    """Everything that has a table, and the rest of the state. `join` makes the same state again."""
    rows: Rows = {t: {} for t in TABLES}
    left: list[list[Any]] = []

    def put(table: str, place: int, row: dict[str, Any], case_id: str | None = None) -> None:
        if row["id"] in rows[table] or any(row.get(column) not in rows[parent] for column, parent in TABLES[table].parents):
            left.append([table, place, row, case_id])  # it does not fit into the table, but it is not lost
        else:
            rows[table][row["id"]] = (place, row)
    store, other = state["store"], {}
    for n, (case_id, c) in enumerate(store["cases"].items()):
        put("claims", n, c["claim"])
        put("cases", n, c["case"])
        if more := {k: v for k, v in c.items() if k not in ("claim", "case", "proposals", *LISTS)}:
            other[case_id] = more
        for table in LISTS:
            for i, row in enumerate(c[table]):
                put(table, i, row, case_id)
    open_ones = {p["id"]: p for c in store["cases"].values() for p in c["proposals"]}
    for n, (key, row) in enumerate(store["proposals"].items()):
        here = open_ones.get(key)
        put("proposals", n, {**row, "replaced": here is None, **({"in_case": here} if here is not None and here != row else {})})
    for table, items in (("approvals", state["approvals"]), ("actions", state["actions"]), ("events", store["events"])):
        for n, row in enumerate(items):
            put(table, n, row)
    rest = {k: v for k, v in state.items() if k not in ("store", "approvals", "actions")}
    return rows, {**rest, "counter": store["counter"], "case_more": other, "left": left}


def join(rows: Rows, rest: dict[str, Any]) -> dict[str, Any]:
    rest = dict(rest)
    lists = {t: list(found.values()) for t, found in rows.items()}
    demand_case = {r["id"]: r["case_id"] for _, r in lists["demands"]}
    of_case = {t: [(place, r, demand_case[r["demand_id"]] if t == "offers" else r["case_id"]) for place, r in lists[t]] for t in LISTS}
    for table, place, row, case_id in rest.pop("left"):
        if table in LISTS:
            of_case[table].append((place, row, case_id))
        else:
            lists[table].append((place, row))
    for found in lists.values():
        found.sort(key=lambda x: x[0])
    claims, other = {r["id"]: r for _, r in lists["claims"]}, rest.pop("case_more")
    cases = {r["id"]: {"claim": claims[r["claim_id"]], "case": r, **{t: [] for t in ("proposals", *LISTS)}, **other.get(r["id"], {})} for _, r in lists["cases"]}
    for table in LISTS:
        for _, r, case_id in sorted(of_case[table], key=lambda x: x[0]):
            cases[case_id][table].append(r)
    proposals = {}
    for _, r in lists["proposals"]:
        row = {k: v for k, v in r.items() if k not in ("replaced", "in_case")}
        proposals[row["id"]] = row
        if not r["replaced"]:
            cases[row["case_id"]]["proposals"].append(r.get("in_case", json.loads(json.dumps(row))))
    store = {"cases": cases, "proposals": proposals, "events": [r for _, r in lists["events"]], "counter": rest.pop("counter")}
    return {**rest, "store": store, "approvals": [r for _, r in lists["approvals"]], "actions": [r for _, r in lists["actions"]]}


def _to(kind: str, value: Any) -> Any:
    if value is None:
        return None
    return {"date": date.fromisoformat, "time": datetime.fromisoformat, "json": Jsonb}.get(kind, lambda v: v)(value)


def _back(kind: str, value: Any) -> Any:
    return value if value is None or kind not in ("date", "time") else value.isoformat() if kind == "date" else value.astimezone(UTC).isoformat()


def _kinds(table: str) -> dict[str, str]:
    return {"id": "text", **TABLES[table].columns, "created_at": "time", **({"replaced": "bool"} if table == "proposals" else {})}


def pack(table: str, place: int, row: dict[str, Any]) -> list[Any]:
    """The values of one row. What a column cannot hold exactly also goes to `more`, because the seals of the history need the same text again."""
    values, more, kinds = [], {k: v for k, v in row.items() if k not in _kinds(table)}, _kinds(table)
    missing = [k for k in kinds if k not in row]
    for name, kind in kinds.items():
        value = _to(kind, row.get(name))
        if kind in ("date", "time") and name in row and _back(kind, value) != row[name]:
            more[name] = row[name]
        values.append(value)
    if missing:
        more["-"] = missing
    return [*values, place, Jsonb(more)]


def unpack(table: str, found: tuple[Any, ...]) -> tuple[int, dict[str, Any]]:
    *values, place, more = found
    row = {name: _back(kind, value) for (name, kind), value in zip(_kinds(table).items(), values, strict=True)}
    for name in more.pop("-", ()):
        del row[name]
    return place, {**row, **more}


# ------------------------------------------------------------------ the database

def migrate(url: str, step: str = "head") -> None:
    from alembic import command
    from alembic.config import Config
    config = Config()
    config.set_main_option("script_location", str(MIGRATIONS).replace("%", "%%"))
    config.attributes["url"] = url
    (command.downgrade if step.startswith("-") else command.upgrade)(config, step)


class Database:
    def __init__(self, url: str, users: list[dict[str, Any]]) -> None:
        self.url, self.users = url, users
        self.problem: str | None = "It was not asked yet."
        self._db: psycopg.Connection | None = None
        self._next_try = 0.0
        self._seen: dict[str, dict[str, str]] | None = None  # what the database has. None: not sure, so everything is written
        self._files: dict[str, str | None] = {}  # document_id -> the name of its online copy

    def _failed(self, e: Exception) -> None:
        # Only the kind of the error: the text can hold the address or words of a paper.
        code = getattr(e, "sqlstate", None)
        self.problem = f"{type(e).__name__}{f' {code}' if code else ''}"
        log.warning("The database did not work (%s). The cases are saved in the file, and the database gets them later.", self.problem)
        self._next_try, self._seen = time.monotonic() + RETRY, None
        self.close()

    def close(self) -> None:
        if self._db:
            try:
                self._db.close()
            except psycopg.Error:
                pass
        self._db = None

    def answers(self) -> bool:
        """Only a short question on its own connection, so it can run beside everything else."""
        self._next_try = time.monotonic() + RETRY
        try:
            psycopg.connect(self.url, connect_timeout=3).close()
        except psycopg.Error:
            return False
        self._next_try = 0.0
        return True

    def _open(self) -> psycopg.Connection:
        if self._db and not self._db.closed:
            return self._db
        migrate(self.url)
        db = psycopg.connect(self.url, connect_timeout=3, autocommit=True, options="-c search_path=recoverai -c statement_timeout=15000 -c lock_timeout=5000")
        if not db.execute("SELECT pg_try_advisory_lock(%s)", (LOCK,)).fetchone()[0]:
            db.close()
            raise RuntimeError("Another program already saves into this database.")
        db.execute("SET ROLE recoverai_app")  # from here on the history can only grow
        self._db, self._seen = db, None
        return db

    def facts(self) -> dict[str, Any] | None:
        """Which state the database has: version of the workflow, line and revision. None if it is empty or does not answer."""
        try:
            found = dict(self._open().execute("SELECT key, value FROM app_state WHERE key IN ('version', 'line', 'revision')").fetchall())
            self.problem = None
            return found or None
        except Exception as e:  # whatever is wrong with the database, the website must start
            self._failed(e)
            return None

    def put_aside(self) -> None:
        """Another set of cases begins. The old tables keep their data under another name."""
        self.close()
        with psycopg.connect(self.url, connect_timeout=3, autocommit=True) as db:
            db.execute(sql.SQL("ALTER SCHEMA recoverai RENAME TO {}").format(sql.Identifier(f"recoverai_old_{datetime.now():%Y%m%d_%H%M%S_%f}")))
        self._open()

    def read(self) -> tuple[dict[str, Any], dict[str, tuple[bytes, str]]]:
        db = self._open()
        with db.transaction():
            db.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
            rows = {}
            for table in TABLES:
                names = sql.SQL(", ").join(map(sql.Identifier, [*_kinds(table), "position", "more"]))
                found = [unpack(table, r) for r in db.execute(sql.SQL("SELECT {} FROM {}").format(names, sql.Identifier(table)))]
                rows[table] = {row["id"]: (place, row) for place, row in found}
            rest = dict(db.execute("SELECT key, value FROM app_state").fetchall())
            files = {i: (data, kind) for i, kind, data in db.execute("SELECT document_id, content_type, data FROM document_files")}
        return join(rows, rest), files

    def write(self, state: dict[str, Any], files: dict[str, tuple[bytes, str]], online: dict[str, str]) -> bool:
        """Writes what changed, all of it or nothing. False if the database does not work now: nothing is lost, the file has it."""
        if self._db is None and time.monotonic() < self._next_try:
            return False
        try:
            db = self._open()
            if self._seen and self._seen["app_state"]["line"] != json.dumps(state["line"]):
                self._seen = None
            if self._seen is None:
                there = dict(db.execute("SELECT key, value FROM app_state WHERE key IN ('line', 'revision')").fetchall())
                if there and there.get("line") != state["line"]:
                    self.put_aside()
                    db = self._open()
            seen, done = self._write(db, state, files, online)
            self._seen, self._files, self.problem = seen, done, None
            return True
        except Exception as e:
            self._failed(e)
            return False

    def _write(self, db: psycopg.Connection, state: dict[str, Any], files: dict[str, tuple[bytes, str]], online: dict[str, str]) -> tuple[dict[str, dict[str, str]], dict[str, bool]]:
        text = json.dumps(state, ensure_ascii=False)
        rows, rest = split(json.loads(_NOT_ALLOWED.sub(lambda m: (m[1] or "") + "\ufffd", text)))
        old, seen = self._seen, {}
        with db.transaction():
            if old is None:
                with db.cursor() as cur:
                    cur.executemany("INSERT INTO users (id, email, name, role, authority_limit_minor) VALUES (%(id)s, %(email)s, %(name)s, %(role)s, %(authority_limit_minor)s) "
                                    "ON CONFLICT (id) DO UPDATE SET email = excluded.email, name = excluded.name, role = excluded.role, authority_limit_minor = excluded.authority_limit_minor", self.users)
            for table, found in rows.items():
                seen[table] = {i: json.dumps([place, row], sort_keys=True) for i, (place, row) in found.items()}
                known = (old or {}).get(table, {})
                changed = [pack(table, *found[i]) for i, now in seen[table].items() if known.get(i) != now]
                if changed:
                    names = [*_kinds(table), "position", "more"]
                    values = sql.SQL(", ").join(sql.SQL("COALESCE(%s, now())") if n == "created_at" else sql.Placeholder() for n in names)
                    same = "unique_key" if table == "actions" else "id"  # a refused action that is tried again has a new id and the same key
                    again = sql.SQL("NOTHING") if table == "events" else sql.SQL("UPDATE SET {}").format(
                        sql.SQL(", ").join(sql.SQL("{0} = excluded.{0}").format(sql.Identifier(n)) for n in names if n not in (same, "created_at")))
                    with db.cursor() as cur:
                        cur.executemany(sql.SQL("INSERT INTO {} ({}) VALUES ({}) ON CONFLICT ({}) DO {}").format(
                            sql.Identifier(table), sql.SQL(", ").join(map(sql.Identifier, names)), values, sql.Identifier(same), again), changed)
            for table in reversed(TABLES):
                if TABLES[table].can_go and (old is None or old[table].keys() - seen[table].keys()):
                    db.execute(sql.SQL("DELETE FROM {} WHERE id <> ALL(%s)").format(sql.Identifier(table)), (list(rows[table]),))
            seen["app_state"] = {k: json.dumps(v) for k, v in rest.items()}
            known = (old or {}).get("app_state", {})
            with db.cursor() as cur:
                cur.executemany("INSERT INTO app_state (key, value) VALUES (%s, %s) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = now()",
                                [(k, Json(rest[k])) for k, now in seen["app_state"].items() if known.get(k) != now])
            there = self._files if old is not None else {i: b for i, b in db.execute("SELECT document_id, blob_name FROM document_files")}
            for i, (data, kind) in files.items():
                if i not in there:
                    db.execute("INSERT INTO document_files (document_id, content_type, data, sha256, blob_name) VALUES (%s, %s, %s, %s, %s)", (i, kind, data, sha256(data).hexdigest(), online.get(i)))
                elif i in online and there[i] != online[i]:
                    db.execute("UPDATE document_files SET blob_name = %s WHERE document_id = %s", (online[i], i))
        return seen, {**there, **{i: online.get(i) for i in files}}

    def summary(self) -> tuple[bool, str]:
        if self.problem:
            return False, "It does not answer. The cases are safe in the file, and the database gets them when it is back."
        counts = ", ".join(f"{len(self._seen[t]):,} {name}" for t, name in (("cases", "cases"), ("documents", "papers"), ("events", "history records"))) if self._seen else "nothing yet"
        return True, f"PostgreSQL has {counts}, the same as the file."


def main(args: list[str]) -> int:
    url = os.environ.get("CASES_DATABASE_URL")
    if not url or args not in (["status"], ["up"], ["down"]):
        print(__doc__ if url else "Set CASES_DATABASE_URL first.")
        return 2
    if args != ["status"]:
        migrate(url, "head" if args == ["up"] else "-1")
    with psycopg.connect(url, connect_timeout=5) as db:
        has = db.execute("SELECT to_regclass('recoverai.alembic_version')").fetchone()[0]
        now = db.execute("SELECT version_num FROM recoverai.alembic_version").fetchone() if has else None
    files = sorted(p.stem for p in (MIGRATIONS / "versions").glob("*.py"))
    for name in files:
        print("done   " if now and name[:4] <= now[0] else "not yet", name)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
