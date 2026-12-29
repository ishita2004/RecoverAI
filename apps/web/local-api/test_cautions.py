"""The special situations, the page marks in text files and the admin page. No AI model. Run: python -m pytest apps/web/local-api"""

from datetime import date

import pytest
from fastapi.testclient import TestClient

import cautions
import server
from test_server import as_user, decide, get, pending, wait_stage


@pytest.fixture(scope="module")
def client():
    server.MODEL_CONNECTED, server.START_WAIT_SECONDS = False, 0.2
    with TestClient(server.app) as c:
        yield c


def file(*documents, insurer=None, loss="2026-03-14", case="C-1"):
    return {"case": {"id": case}, "claim": {"loss_date": loss}, "parties": [{"role": "third_party", "name": "X", "insurer": insurer}],
            "documents": [{"id": f"D-{i}", "type": kind, "checksum": text, "pages": [{"page": 1, "text": text}]} for i, (kind, text) in enumerate(documents, start=1)]}


def keys(case_file, details=None, others=()):
    return [c["key"] for c in cautions.find(case_file, details or {}, [case_file, *others])]


POLICE = ("police_report", "Date of incident: 2026-03-14\nVehicle A registration: DM-01-AB-1043\nVehicle A insurer: Kestrel General Insurance Ltd\nVehicle B insurer: Banyan Assurance Co. Ltd\nInjuries : None")


def test_a_clean_case_has_no_special_situation():
    assert keys(file(POLICE, ("policy", "Insurer: Kestrel General Insurance Ltd"), ("repair_bill", "Vehicle DM 01 AB 1043"))) == []
    assert keys(file()) == []  # nothing to say before there is a document


def test_one_insurer_on_both_sides():
    policy = ("policy", "Insurer : KESTREL GENERAL INSURANCE LTD (demo)")
    assert keys(file(POLICE, policy, insurer="Kestrel General Insurance")) == ["same_insurer"]
    assert keys(file(("police_report", "Vehicle B insurer: Kestrel General Insurance Limited"), policy)) == ["same_insurer"]
    assert keys(file(("police_report", "x"), ("claim_notes", "The other driver is also insured with us."))) == ["same_insurer"]
    assert keys(file(("police_report", "x"), ("claim_notes", "The other driver is not also insured with us."))) == []
    assert keys(file(("police_report", "x")), {"same_company": True}) == ["same_insurer"]


@pytest.mark.parametrize("text, found", [
    ("The driver was injured.", True), ("She had a fractured wrist", True), ("He was taken to hospital.", True), ("Injury to the left arm; not serious", True),
    ("No one was injured.", False), ("Injuries : None", False), ("Customer safe, no injuries.", False), ("ROAD ACCIDENT REPORT (property damage, no injury)", False),
    ("Place: Hospital Road", False), ("There was no traffic and the driver was injured", True)])
def test_an_injury_is_found_but_not_when_it_is_denied(text, found):
    assert ("injury" in keys(file(("police_report", text)))) is found


def test_policies_do_not_count_as_an_injury():
    assert keys(file(POLICE, ("third_party_policy", "Covers an injury to other people"))) == []
    assert keys(file(POLICE), {"injury": "yes"}) == ["injury"]


@pytest.mark.parametrize("text, found", [
    ("Period of insurance: 2025-03-01 to 2026-02-28", True), ("Policy valid from 01/04/2025 until 31/03/2026", False), ("Valid from: 1 April 2026\nValid to: 31 March 2027", True),
    ("Period: 2024-03-01 to 2025-02-28. Renewed for the period 2025-03-01 to 2026-03-31", False), ("Clause 9 applies.", False), ("Printed on 2020-01-01. Page 1 to 2.", False)])
def test_a_policy_must_be_active_on_the_day(text, found):
    for kind in ("policy", "third_party_policy"):
        assert ("not_covered" in keys(file(POLICE, (kind, text)))) is found, kind


def test_only_statements_is_not_enough_proof():
    assert keys(file(("claim_notes", "a"), ("policyholder_statement", "b"))) == ["no_proof"]
    assert keys(file(("claim_notes", "a"), ("dashcam_video", "b"))) == []


def test_papers_that_do_not_match():
    wrong = cautions.find(file(POLICE, ("repair_bill", "Vehicle DM-01-AB-1034"), loss="2026-03-15"), {}, [])
    assert [c["key"] for c in wrong] == ["papers_differ"] and "DM-01-AB-1034 in D-2" in wrong[0]["text"] and "2026-03-15" in wrong[0]["text"]
    assert keys(file(("police_report", "No number here"), ("repair_bill", "DM-01-AB-1034"))) == []  # nothing to compare with
    for text in ("14/03/2026", "14-3-2026", "14 March 2026", "14th Mar 2026", "March 14, 2026", "2026-03-14"):
        assert cautions.dates_in(f"Date: {text}.") == {date(2026, 3, 14)}, text
    assert cautions.dates_in("31/02/2026 and 99-99-2026") == set()


def test_a_paper_used_twice():
    assert keys(file(POLICE, ("photo", "same"), ("photo", "same"))) == ["copied_paper"]
    assert keys(file(POLICE, ("letter", "We do not agree."), ("letter", "We do not agree."))) == []  # they may write the same thing twice
    older, newer = file(POLICE, ("photo", "same"), case="C-1"), file(("police_report", "other"), ("claim_notes", "n"), ("photo", "same"), case="C-2")
    assert keys(newer, others=[older]) == ["copied_paper"] and keys(older, others=[newer]) == []
    assert keys(file(POLICE, ("policy", "same"), case="C-1"), others=[file(("policy", "same"), case="C-2")]) == []


def test_the_insurer_is_read_from_the_documents():
    assert cautions.their_insurer(file(POLICE)) == "Banyan Assurance Co. Ltd"
    assert cautions.their_insurer(file(("claim_notes", "Third party insurer : Not known"))) is None
    assert cautions.their_insurer(file(("a", "Third party insurer: One Ltd"), ("b", "Vehicle B insurer: Two Ltd"))) is None  # two answers: a person must look


def test_a_clause_that_gives_up_our_right():
    found = lambda text, kind="policy": keys(file(POLICE, (kind, text)))  # noqa: E731
    for text in ("Clause 12 Waiver of recovery: we do not recover from named contractors.", "The company agrees to a waiver of\nsubrogation in favour of the landlord.",
                 "A knock-for-knock agreement applies.", "The insurer shall not recover the loss from the landlord."):
        assert found(text) == ["waiver"], text
    for text in ("There is no waiver of recovery rights and no knock-for-knock agreement under this policy.", "The insured must not waive any right to recover.",
                 "The deductible is waived for glass.\nSection 9 Recovery rights: we may recover."):
        assert found(text) == [], text
    assert found("I released Maple Movers from all further claims.", "policyholder_statement") == ["waiver"]


def test_each_sample_shows_its_situation(client):
    expected = {"C-1047": ["waiver"], "C-1022": ["waiver"], "C-1061": ["same_insurer"], "C-1062": ["injury"], "C-1063": ["no_proof"], "C-1064": ["papers_differ", "copied_paper"], "C-1042": []}
    for case in ["C-1038", "C-1031", "C-1019", "C-1047", "C-1026", "C-1055", "C-1050", "C-1022", "C-1015", "C-1009", *expected]:
        r = get(client, f"/cases/{case}/insights")
        assert [c["key"] for c in r["cautions"]] == expected.get(case, []), case
        for c in r["cautions"]:
            assert set(c) == {"key", "title", "text", "action", "who", "sources"}
            for s in c["sources"]:
                assert s["fact"] in client.get(f"/documents/{s['document_id']}/content", headers=as_user(1)).text


def test_papers_in_doubt_lower_the_score(client):
    score = {c: get(client, f"/cases/{c}/insights")["confidence"] for c in ("C-1038", "C-1062", "C-1063", "C-1064")}
    assert {c: s["level"] for c, s in score.items()} == {"C-1038": "high", "C-1062": "high", "C-1063": "low", "C-1064": "medium"}


def test_legal_decides_when_one_insurer_is_on_both_sides(client):
    p = pending(client, "eligibility_unclear", "C-1061")
    assert p["output"]["proposal"]["result"] == "unclear" and p["output"]["conflicts"] == [cautions.SAME_INSURER]
    assert get(client, "/cases/C-1061/insights")["reason_needed"] is True
    r = decide(client, p, user=3, reason=" ")
    assert r.status_code == 400 and "write a reason" in r.json()["error"]["message"]
    assert decide(client, p, user=3, decision="reject", reason="His policy covers it.").status_code == 201
    wait_stage(client, "stopped", "C-1061")


def test_a_plain_approval_needs_no_reason_unless_a_warning_is_serious(client):
    split, letter, unclear = ({"decision_type": t} for t in ("fault_split", "demand_issue", "eligibility_unclear"))
    small, waiver, changed = ([{"key": k}] for k in ("papers_differ", "waiver", "paper_changed"))
    for found, settled, expected in ((small, False, (False, False, True)), ([], False, (False, False, True)), (waiver, False, (True, False, True)),
                                     (waiver, True, (False, False, True)), (changed, True, (True, True, True))):
        assert tuple(cautions.needs_reason(p, found, settled) for p in (split, letter, unclear)) == expected, found
    assert get(client, "/cases/C-1038/insights")["reason_needed"] is False
    p = pending(client, "fault_split", "C-1063")  # only statements: a warning, but a small one
    assert get(client, "/cases/C-1063/insights")["cautions"] and decide(client, p, reason="").status_code == 201
    assert pending(client, "demand_issue", "C-1063")["output"]["proposal"]["amount_minor"] == 3900000


def test_text_files_with_written_page_numbers_get_real_pages():
    pages = lambda text: server._with_real_pages(text.encode()).decode().split("\f")  # noqa: E731
    assert pages("Title\n=== Page 1 of 2: A ===\none\n=== Page 2 of 2: B ===\ntwo") == ["Title\n=== Page 1 of 2: A ===\none\n", "=== Page 2 of 2: B ===\ntwo"]
    for text in ("Page 1 of 1\nx", "see page 2 of 3", "Page 1 of 3\nPage 3 of 3", "Page 1 of 2\f Page 2 of 2"):
        assert server._with_real_pages(text.encode()) == text.encode()


def test_details_are_kept_once_and_used(client):
    claim = {"id": "CL-DETAILS", "loss_type": "motor_damage", "loss_date": "2026-11-02", "jurisdiction": "DEMO", "paid_minor": 100, "deductible_minor": 0, "salvage_minor": 0, "currency": "INR"}
    case = client.post("/claims/import", headers=as_user(1), json=claim).json()["id"]
    body = {"third_party_name": "Nila Rao", "third_party_insurer": "Lotus Demo Insurance", "same_company": True, "injury": "yes"}
    assert client.post(f"/cases/{case}/details", headers=as_user(1), json=body).status_code == 201
    assert client.post(f"/cases/{case}/details", headers=as_user(1), json=body).status_code == 409
    assert [(p["name"], p["insurer"]) for p in get(client, f"/cases/{case}")["parties"]] == [("Nila Rao", "Lotus Demo Insurance")]
    assert client.post(f"/cases/{case}/documents", headers=as_user(1), files={"file": ("a.txt", b"Notes", "text/plain")}, data={"type": "police_report"}).status_code == 201
    assert [c["key"] for c in get(client, f"/cases/{case}/insights")["cautions"]] == ["same_insurer", "injury"]


def test_admin_page_shows_what_really_runs(client):
    assert client.get("/admin/overview", headers=as_user(1)).status_code == 403
    r = client.get("/admin/overview", headers=as_user(6)).json()
    assert len(r["users"]) == 6 and {s["name"]: s["ok"] for s in r["services"]} == {"API": True, "Workflow": True, "AI model": False, "Letters": True, "Documents": True}
    assert "1,095 days" in r["settings"][0]["value"] and len(r["events"]) == 100
    times = [e["created_at"] for e in r["events"]]
    assert times == sorted(times, reverse=True)


def test_the_sample_claim_works_when_the_model_is_gone(monkeypatch):
    monkeypatch.setattr(server, "MODEL_CONNECTED", True)
    for k, v in {"MODEL_BASE_URL": "http://127.0.0.1:9/v1", "MODEL_API_KEY": "none", "MODEL_NAME": "gone"}.items():
        monkeypatch.setenv(k, v)
    with TestClient(server.app) as c:
        assert "prepared" in pending(c, "fault_split")["versions"]["model"]
        assert "does not answer" in c.get("/health").json()["model"]
