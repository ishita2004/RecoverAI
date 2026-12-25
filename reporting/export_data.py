"""Saves the Power BI tables as CSV files in reporting/data. The local API must be running.

  python export_data.py                             the invented manager, Imran Shaikh
  python export_data.py --email imran@example.com   asks for the password, if password sign-in is on

The tables hold no names, letters or other personal data.
"""

import argparse
import getpass
import json
import urllib.error
import urllib.request
from pathlib import Path

TABLES = ("cases", "decisions", "payments", "agent_runs", "months")


def ask(url: str, token: str = "", body: dict | None = None) -> bytes:
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    if body is not None:
        headers["Content-Type"] = "application/json"
    request = urllib.request.Request(url, json.dumps(body).encode() if body is not None else None, headers)
    with urllib.request.urlopen(request, timeout=20) as answer:
        return answer.read()


def main() -> None:
    options = argparse.ArgumentParser(description="Save the Power BI tables as CSV files.")
    options.add_argument("--api", default="http://localhost:8000")
    options.add_argument("--email")
    o = options.parse_args()
    folder = Path(__file__).parent / "data"
    try:
        token = "mock-U-2"
        if o.email:
            token = json.loads(ask(f"{o.api}/login", body={"email": o.email, "password": getpass.getpass("Password: ")}))["token"]
        tables = {t: ask(f"{o.api}/reporting/{t}.csv", token) for t in TABLES}  # all of them first, so the files always fit together
    except urllib.error.HTTPError as e:
        raise SystemExit(f"The API refused: {json.loads(e.read())['error']['message']}") from None
    except OSError:
        raise SystemExit("The API did not answer. Start it with apps/web/start-local.cmd first.") from None
    folder.mkdir(exist_ok=True)
    for name, text in tables.items():
        (folder / f"{name}.csv").write_bytes(text)
        print(f"{name}.csv: {max(text.count(b'\n') - 1, 0)} rows")


if __name__ == "__main__":
    main()
