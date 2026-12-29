"""Makes, checks and restores a backup of all cases. PROPOSED by role A. In Docker use ..\\backup-docker.cmd and ..\\restore-docker.cmd.

  python backup.py make             one zip file, also while the app is running
  python backup.py check FILE       is everything in it whole?
  python backup.py restore FILE     stop the app first. The present cases are put aside, not deleted.

The file cases.db has everything that PostgreSQL has, so a backup needs no copy of PostgreSQL.
A backup holds claims, letters and papers and is NOT encrypted, so keep it where only the team can read it. It never holds keys or the .env file."""

import hashlib
import json
import os
import sqlite3
import sys
import tempfile
import time
import uuid
import zipfile
from contextlib import closing
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

HERE = Path(__file__).parent
KEEP = 20  # the oldest ones above this are removed
PARTS = ("cases.db", "workflows.db")


class BackupError(Exception):
    pass


def _state(cases: Path) -> dict[str, str]:
    with closing(sqlite3.connect(cases, timeout=10)) as db:
        return dict(db.execute("SELECT key, value FROM state"))


def _copy(source: Path, target: Path) -> None:
    """SQLite's own online copy: it is whole, also while another program writes."""
    with closing(sqlite3.connect(source, timeout=10)) as a, closing(sqlite3.connect(target)) as b:
        a.backup(b)
        b.execute("PRAGMA journal_mode=DELETE")  # one single file


def _facts(cases: Path) -> dict[str, Any]:
    state = _state(cases)
    with closing(sqlite3.connect(cases)) as db:
        files = db.execute("SELECT count(*) FROM files").fetchone()[0]
    store = json.loads(state["store"])
    return {"version": json.loads(state["version"]), "cases": len(store["cases"]), "events": len(store["events"]), "files": files}


def _sum(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def make(cases_dir: Path, workflows: Path, out: Path, tries: int = 20) -> Path:
    cases = cases_dir / "cases.db"
    if not cases.exists() or not workflows.exists():
        raise BackupError("There are no saved cases yet, so there is nothing to back up.")
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as folder:
        a, b = (Path(folder) / n for n in PARTS)
        for _ in range(tries):  # the two files belong together, so nothing may be saved between the two copies
            before = _state(cases)
            _copy(workflows, b)
            _copy(cases, a)
            if _state(a) == before:
                break
            time.sleep(1)
        else:
            raise BackupError("The app was saving all the time. Try again when no agent is working.")
        now = datetime.now(UTC)
        about = {"made_at": now.isoformat(timespec="seconds"), **_facts(a), "sha256": {p.name: _sum(p) for p in (a, b)}}
        target = out / f"recoverai-{now:%Y%m%d-%H%M%S}.zip"
        part = target.with_suffix(".part")
        with zipfile.ZipFile(part, "w", zipfile.ZIP_DEFLATED) as z:
            z.write(a, a.name)
            z.write(b, b.name)
            z.writestr("about.json", json.dumps(about, indent=1))
        check(part)
        part.replace(target)
    (cases_dir / "last-backup.json").write_text(json.dumps({"made_at": about["made_at"], "cases": about["cases"], "file": target.name}), encoding="utf-8")
    for old in sorted(out.glob("recoverai-????????-??????.zip"))[:-KEEP]:
        old.unlink()
    return target


def _unpack(file: Path, folder: Path) -> dict[str, Any]:
    """The parts of a backup, only if every one is whole."""
    try:
        with zipfile.ZipFile(file) as z:
            about = json.loads(z.read("about.json"))
            for name in PARTS:
                (folder / name).write_bytes(z.read(name))
        for name in PARTS:
            if _sum(folder / name) != about["sha256"][name]:
                raise BackupError(f"{name} in this backup was changed or damaged.")
            with closing(sqlite3.connect(folder / name)) as db:
                if db.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                    raise BackupError(f"{name} in this backup is damaged.")
        facts = _facts(folder / PARTS[0])
    except (OSError, KeyError, ValueError, zipfile.BadZipFile, sqlite3.Error) as e:
        raise BackupError(f"This file is not a whole backup ({type(e).__name__}).") from None
    if any(about[k] != v for k, v in facts.items()):
        raise BackupError("The cases in this backup are not the ones it says.")
    return about


def check(file: Path) -> dict[str, Any]:
    with tempfile.TemporaryDirectory() as folder:
        return _unpack(file, Path(folder))


def restore(file: Path, cases_dir: Path, workflows: Path) -> dict[str, Any]:
    cases = cases_dir / "cases.db"
    with tempfile.TemporaryDirectory() as temp:
        folder = Path(temp)
        about = _unpack(file, folder)
        if cases.exists() and json.loads(_state(cases)["version"]) != about["version"]:
            raise BackupError("This backup was made with another version of the workflow, so its cases could not go on. Nothing was changed.")
        name, moved = f"before-restore-{datetime.now():%Y%m%d-%H%M%S}", []
        try:
            for old in [*workflows.parent.glob("workflows.db*"), *cases_dir.glob("cases.db*")]:  # the workflow first: Windows refuses this while the app runs
                aside = old.parent / name / old.name
                aside.parent.mkdir(exist_ok=True)
                old.rename(aside)
                moved.append((old, aside))
            cases_dir.mkdir(parents=True, exist_ok=True)
            workflows.parent.mkdir(parents=True, exist_ok=True)
            for source, target in ((folder / "workflows.db", workflows), (folder / "cases.db", cases)):
                target.write_bytes(source.read_bytes())
            with closing(sqlite3.connect(cases)) as db, db:  # a new line, so PostgreSQL takes these cases and puts its own aside
                db.execute("INSERT OR REPLACE INTO state VALUES ('line', ?)", (json.dumps(uuid.uuid4().hex),))
        except OSError:
            for old, aside in moved:
                aside.replace(old)
            raise BackupError("The app is still running, or the files cannot be written. Everything was put back as it was.") from None
    return about


def last(cases_dir: Path) -> dict[str, Any] | None:
    try:
        return json.loads((cases_dir / "last-backup.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def main(args: list[str]) -> int:
    cases_dir = Path(os.environ.get("DATA_DIR") or HERE / "data")
    workflows = Path(os.environ.get("WORKFLOWS_FILE") or cases_dir / "workflows.db")
    out = Path(os.environ.get("BACKUP_DIR") or HERE.parent / "backups")
    say = lambda a: f"{a['cases']} cases, {a['files']} papers, {a['events']} history records"  # noqa: E731
    try:
        if args == ["make"]:
            file = make(cases_dir, workflows, out)
            print(f"Backup made and checked: {file.name} ({say(check(file))}).")
        elif len(args) == 2 and args[0] in ("check", "restore"):
            file = Path(args[1]) if Path(args[1]).exists() else out / Path(args[1]).name
            if args[0] == "check":
                print(f"This backup is whole: {say(check(file))}.")
            else:
                print(f"Restored: {say(restore(file, cases_dir, workflows))}. The cases from before were put aside in a folder before-restore-...")
        else:
            print(__doc__)
            return 2
    except BackupError as e:
        print(e)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
