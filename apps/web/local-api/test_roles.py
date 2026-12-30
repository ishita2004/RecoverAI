"""What each role may do. The menu of the website is only a help: these are the checks that count."""

import re

import pytest
from fastapi.testclient import TestClient

import server
from packages.rules import settings

SPECIALIST, MANAGER, LEGAL, FINANCE, COMPLIANCE, ADMIN = range(1, 7)
CLAIM = {"id": "CL-9100", "loss_type": "motor_damage", "loss_date": "2026-11-10", "jurisdiction": "DEMO", "paid_minor": 100, "deductible_minor": 0, "salvage_minor": 0, "currency": "INR"}


@pytest.fixture(scope="module")
def client():
    with TestClient(server.app) as c:
        yield c


def ask(client, user, method, path, **more):
    return client.request(method, path, headers={"Authorization": f"Bearer mock-U-{user}"}, **more).status_code


def test_only_the_specialist_adds_a_claim(client):
    assert [ask(client, u, "POST", "/claims/import", json=CLAIM) for u in (MANAGER, LEGAL, FINANCE, COMPLIANCE, ADMIN)] == [403] * 5
    assert ask(client, SPECIALIST, "POST", "/claims/import", json=CLAIM) == 201


def test_the_search_for_missed_money_is_for_the_specialist_and_the_manager(client):
    assert [ask(client, u, "GET", "/finder") for u in range(1, 7)] == [200, 200, 403, 403, 403, 403]


def test_the_admin_sees_no_claims(client):
    for path in ("/cases", "/cases/C-1038", "/cases/C-1038/events", "/cases/C-1038/report", "/documents/D-313/content", "/insights", "/metrics/portfolio", "/my-day", "/reporting/cases.csv"):
        assert ask(client, ADMIN, "GET", path) == 403, path
    assert [ask(client, ADMIN, "GET", p) for p in ("/me", "/admin/overview", "/history/check")] == [200] * 3


def test_compliance_reads_everything_and_changes_only_settlements(client):
    assert [ask(client, COMPLIANCE, "GET", p) for p in ("/cases", "/cases/C-1038", "/cases/C-1038/report", "/admin/overview", "/history/check")] == [200] * 5
    before = client.get("/cases/C-1038/events", headers={"Authorization": "Bearer mock-U-5"}).json()
    for path in {r.path for r in server.app.routes if "POST" in getattr(r, "methods", ()) and not r.path.startswith(("/login", "/logout", "/cheat", "/webhooks", "/other-side"))}:
        assert ask(client, COMPLIANCE, "POST", re.sub(r"\{\w+\}", "C-1038", path), json={}) in (400, 403), path
    assert ask(client, COMPLIANCE, "POST", "/cases/C-1038/documents", files={"file": ("a.txt", b"x", "text/plain")}, data={"type": "photo"}) == 403
    assert client.get("/cases/C-1038/events", headers={"Authorization": "Bearer mock-U-5"}).json() == before


def test_nobody_gets_in_without_signing_in(client):
    assert client.get("/cases").status_code == 401 and client.post("/claims/import", json=CLAIM).status_code == 401


def test_the_website_shows_the_same_approvers_as_the_rule():
    """The website hides the buttons with its own copy of the rule, so the two must not drift apart."""
    text = (server.ROOT / "apps/web/src/roles.ts").read_text(encoding="utf-8")
    line = next(x for x in text.splitlines() if x.strip().startswith("eligibility_unclear:"))
    shown = {name: set(re.findall(r"'(\w+)'", roles)) for name, roles in re.findall(r"(\w+): \[([^\]]*)\]", line)}
    assert shown == {name: set(roles) for name, roles in settings.APPROVER_ROLES.items()}
