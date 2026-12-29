"""The evidence score, the notes and the PDF report. No AI model. Run: python -m pytest apps/web/local-api"""

import io
from datetime import date

import pytest
from fastapi.testclient import TestClient
from pypdf import PdfReader

import insights
from model import says_nothing
import report
import server
from test_server import as_user, get, pending


@pytest.fixture(scope="module")
def client():
    server.MODEL_CONNECTED, server.START_WAIT_SECONDS = False, 0.2
    with TestClient(server.app) as c:
        yield c


PAGE = "Vehicle B jumped the red signal\nand hit Vehicle A. The driver paid ₹2,00,000."


def test_a_source_is_checked_against_its_page():
    assert insights.match("vehicle B jumped the red signal and hit Vehicle A", PAGE) == "exact"     # line breaks and capitals do not matter
    assert insights.match("The driver of Vehicle B jumped a red signal.", PAGE) == "close"
    assert insights.match("The driver paid ₹3,00,000.", PAGE) == "missing"                          # a wrong number is never close
    assert insights.match("The report says of Vehicle B: 'Vehicle B jumped the red signal'.", PAGE) == "exact"  # a real quote with a few words before it
    assert insights.match("The weather was sunny that afternoon.", PAGE) == "missing"
    assert insights.match("", PAGE) == "missing" and insights.match("Vehicle B", "") == "missing"


def test_a_line_that_says_there_is_no_conflict_is_not_a_conflict():
    for line in ("No material conflicts found on fault or third-party identity.", "None", "None found.", "There are no contradictions between the documents."):
        assert says_nothing(line), line
    for line in ("D-1 says red, D-2 says green", "No witness agrees with the police report.", "No conflict on fault, but the dates differ.",
                 "No conflicts on fault. The dates differ.", "D-1 says 5 pm, D-2 says 6 pm, but this does not conflict with the fault.", "No insurer was found", "", None):
        assert not says_nothing(line), line


def made(agent, facts, conflicts=(), status="ready", **proposal):
    return {"id": f"P-{agent}", "agent": agent, "status": "pending", "decision_type": None,
            "output": {"status": status, "proposal": proposal, "conflicts": list(conflicts), "evidence": [{"document_id": d, "page": 1, "fact": f} for d, f in facts]}}


CASE = {"case": {"id": "C-1", "stage": "prove", "limitation_date": "2027-01-31", "recoverable_minor": None, "expected_net_minor": None, "recovered_minor": 0},
        "documents": [{"id": d, "type": t, "pages": [{"page": 1, "text": PAGE}]} for d, t in (("D-1", "police_report"), ("D-2", "claim_notes"), ("D-3", "photo"))]}
PAPERS = [{"item": "Police report", "available": True}, {"item": "Photos of the damage", "available": False}]
GOOD = [("D-1", "Vehicle B jumped the red signal"), ("D-2", "hit Vehicle A")]


def build(*proposals):
    return insights.build(CASE, list(proposals), date(2027, 1, 1))


def test_the_score_is_the_sum_of_its_checks():
    r = build(made("detection", GOOD), made("liability", GOOD, checklist=PAPERS, third_party_fault_pct=100))
    points = {c["key"]: c["points"] for c in r["confidence"]["checks"]}
    assert points == {"sources": 40, "agreement": 30, "papers": 10, "support": 10}
    assert (r["confidence"]["score"], r["confidence"]["level"]) == (90, "high")
    notes = [n["text"] for n in r["notes"]]
    assert "Not here yet: photos of the damage. Adding them would make the case stronger." in notes
    assert "Read, but not used as a source: Photo D-3." in notes
    assert {"tone": "warn", "text": "30 days left until the time limit, 2027-01-31."} in r["notes"]


def test_a_disagreement_or_an_invented_source_lowers_the_score():
    assert build(made("detection", GOOD, ["D-1 says red, D-2 says green"]))["confidence"]["level"] == "medium"
    r = build(made("detection", [("D-1", "The weather was sunny that afternoon")]))["confidence"]
    assert (r["score"], r["level"]) == (38, "low") and "1 not found on the page" in r["checks"][0]["detail"]    # 30 of 80 points
    unclear = build(made("eligibility", GOOD, result="unclear", clause=None))["confidence"]
    assert next(c for c in unclear["checks"] if c["key"] == "agreement")["points"] == 0


def test_no_score_without_a_finished_agent():
    assert build()["confidence"] is None and build()["no_score_reason"] == "No agent has finished yet."
    r = build(made("detection", [], ["blocked: attempt 1"], "blocked"))
    assert r["confidence"] is None and "Find agent could not finish" in r["no_score_reason"] and r["agents"][0]["conflicts"] == []


def test_every_case_has_insights_and_a_report(client):
    pending(client, "fault_split")  # C-1042 has settled, so its score does not change below
    cases = get(client, "/cases")["items"]
    scores = {r["case_id"]: r for r in get(client, "/insights")["items"]}
    assert set(scores) == {c["id"] for c in cases}
    for c in cases:
        r = get(client, f"/cases/{c['id']}/insights")
        if s := r["confidence"]:
            assert 0 <= s["score"] <= 100 and scores[c["id"]]["score"] == s["score"]
            assert all(0 <= x["points"] <= x["max_points"] for x in s["checks"])
        pdf = client.get(f"/cases/{c['id']}/report", headers=as_user(1))
        assert pdf.status_code == 200 and pdf.headers["content-type"] == "application/pdf"
        assert f'RecoverAI-report-{c["id"]}.pdf' in pdf.headers["content-disposition"]
        text = " ".join("\n".join(p.extract_text() for p in PdfReader(io.BytesIO(pdf.content)).pages).split())
        assert c["id"] in text and c["claim_id"] in text and "Decisions by people" in text
        if s:
            assert f"{s['score']} out of 100" in text
        if c["recovered_minor"]:
            assert report.format_inr(c["recovered_minor"]) in text
    assert client.get("/cases/C-9999/report", headers=as_user(1)).status_code == 404
    assert client.get("/cases/C-1042/report").status_code == 401


def test_the_report_works_without_a_font_for_the_rupee_sign(client, monkeypatch):
    monkeypatch.setattr(report, "FONTS", [])
    pdf = client.get("/cases/C-1009/report", headers=as_user(1))
    assert pdf.status_code == 200 and "Rs " in "".join(p.extract_text() for p in PdfReader(io.BytesIO(pdf.content)).pages)


@pytest.mark.parametrize("text", [
    'D-2007 says "Vehicle 1 was driving a little above the speed limit." while D-2011 does not mention any speeding by Vehicle 1 (only that the pickup "suddenly came out of a driveway").',
    "Witness 2 says our customer was going fast. Witness 1 does not mention it.",
    'D-2338 p1 says "Vehicle 1 was driving a little above the speed limit." while D-2340 p1 and D-2342 p1 do not mention any speeding by Vehicle 1.',
    'D-7 page 1 says "Vehicle 1 was a little above the speed limit." while D-11 page 1 does not mention any speed issue (it only says "I was going straight.").'])
def test_leaving_something_out_is_not_a_contradiction(text):
    assert insights.only_left_out(text)


@pytest.mark.parametrize("text", [
    "Our customer says she had stopped. The other driver says he had stopped.",
    "Our customer says the car behind was too close, but the police report says our customer did not signal",
    "The police report says our customer had his lights off at dusk",
    "Witness 2 gives a different signal colour",
    "The police say the light was red, the witness says it was green, and the notes do not mention it.",
    "The police report contradicts the driver, who does not mention the red light.",
    "D-1 says red. D-2 does not say red, it states green.",
    "D-1 says red. D-2 does not say red, it only says green."])
def test_everything_else_counts_as_a_real_disagreement(text):
    assert not insights.only_left_out(text)


def test_the_score_explains_itself():
    silent = 'D-1 says "He was fast." while D-2 does not mention it.'
    r = build(made("detection", GOOD), made("liability", GOOD, [silent], checklist=PAPERS, third_party_fault_pct=100))["confidence"]
    why = {c["key"]: c["why"] for c in r["checks"]}
    assert all(why.values()) and "costs 20 points" in why["agreement"] and "photos of the damage" in why["papers"]
    assert r["summary"].endswith("It lost the most, 20 points, on \u201cDo the papers agree?\u201d.") and "80 or more is high, 55 to 79" in r["scale"]
    real = build(made("detection", GOOD, ["D-1 says red, D-2 says green"]))["confidence"]
    assert "contradict" in next(c for c in real["checks"] if c["key"] == "agreement")["why"]


# ------------------------------------------------------------------ the fault share depends on the confidence

def prove(pct, status="needs_review"):
    return {"status": status, "proposal": {"third_party_fault_pct": pct, "checklist": []}, "evidence": [], "conflicts": []}


@pytest.mark.parametrize(("limit", "said", "wanted"), [(100, 100, 100), (80, 100, 80), (80, 80, 80), (80, 60, 60), (50, 100, 50), (50, 0, 0)])
def test_the_share_is_only_ever_lowered(limit, said, wanted):
    out = prove(said)
    assert insights.limit_fault(out, {"pct": limit})["proposal"]["third_party_fault_pct"] == wanted and out["proposal"]["third_party_fault_pct"] == said
    assert insights.limit_fault(out, None) is out
    blocked = {**out, "status": "blocked", "proposal": {}}
    assert insights.limit_fault(blocked, {"pct": limit}) is blocked


def test_the_ai_cannot_say_100_with_weak_papers_but_a_person_can_with_a_reason(client):
    look = lambda c: get(client, f"/cases/{c}/insights")  # noqa: E731
    p = pending(client, "fault_split", "C-1064")                                   # this agent says 100%, and the papers do not match
    limit = look("C-1064")["fault_limit"]
    assert limit["proposal_id"] == p["id"] and limit["pct"] == p["output"]["proposal"]["third_party_fault_pct"] == 80
    assert limit["lowered"] == {"said_pct": 100, "pct": 80, "score": look("C-1064")["confidence"]["score"], "level": "medium"}
    assert any("first said 100%" in n["text"] for n in look("C-1064")["notes"])
    assert all("lowered" not in r for r in get(client, "/cases/C-1064/activity")["runs"])
    strong = pending(client, "fault_split", "C-1062")
    assert strong["output"]["proposal"]["third_party_fault_pct"] == 100 and look("C-1062")["fault_limit"]["lowered"] is None
    assert look("C-1022")["fault_limit"] is None                                  # the Prove agent never worked on it

    url, changed = f"/proposals/{p['id']}/decision", {**p["output"]["proposal"], "third_party_fault_pct": 95}
    r = client.post(url, headers=as_user(1), json={"decision": "change", "reason": " ", "changed_output": changed})
    assert r.status_code == 400 and "supports 80% at most" in r.json()["error"]["message"]
    r = client.post(url, headers=as_user(1), json={"decision": "change", "reason": "Dashcam video seen", "changed_output": changed})
    assert r.status_code == 201 and get(client, "/cases/C-1064")["third_party_fault_pct"] == 95


def test_every_lost_point_says_where_the_problem_is():
    def made(agent, conflicts, fact, **proposal):
        return {"id": agent, "agent": agent, "status": "approved", "decision_type": None, "output": {"status": "ready", "proposal": proposal, "conflicts": conflicts, "evidence": [{"document_id": "D-1", "page": 1, "fact": fact}]}}
    f = {"case": {"id": "C-1", "stage": "check", "stop_reason": None, "recovered_minor": 0, "recoverable_minor": None, "expected_net_minor": None, "limitation_date": None},
         "documents": [{"id": "D-1", "type": "police_report", "pages": [{"page": 1, "text": "The van hit the car from behind."}]}]}
    found = [{"key": "papers_differ", "title": "The papers do not match", "text": "The accident date is not in the police report.", "action": "Compare them.", "who": "specialist", "sources": []}]
    rows = [made("detection", ['Documents name the third party as "Maple Movers" but the claim record has "98x"'], "The van hit the car from behind"),
            made("eligibility", ["Witness 1 says green, witness 2 says red"], "The driver was drunk", result="unclear")]
    rows[1]["status"] = "pending"
    checks = {c["key"]: c for c in insights.build(f, rows, date(2026, 12, 29), found)["confidence"]["checks"]}
    agree = checks["agreement"]
    assert agree["points"] == 0 and agree["detail"] == "4 points to look at."
    assert [i["title"] for i in agree["issues"]] == ["The name of the other side is different", "The evidence disagrees", "The papers do not match", "It is not clear if we may recover"]
    assert agree["issues"][0]["text"] == "The papers say “Maple Movers”, but the claim says “98x”."
    assert [i["text"] for i in checks["sources"]["issues"]] == ["“The driver was drunk”"] and "D-1, page 1" in checks["sources"]["issues"][0]["action"]
    clean = insights.build(f, [made("detection", [], "The van hit the car from behind")], date(2026, 12, 29))["confidence"]["checks"]
    assert all(c["issues"] == [] for c in clean)
