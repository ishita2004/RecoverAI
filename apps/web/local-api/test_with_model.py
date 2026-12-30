"""New claims with an AI model connected, using a pretend model server on this computer (no key, no cost).
It speaks the same format as a real one, so this checks the connection, new claims and every rejection path."""

import io
import json
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw, ImageFont
import re

import server
from test_server import as_user, decide, get, keep_asking, pending, reject, wait_stage

SEEN, ASKED, MODE = [], [], {"status": 200, "busy": 0, "eligibility": "eligible"}
FORMATS: set[str] = set()  # the answer formats that were asked for


class PretendModel(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        SEEN.append(self.headers["Authorization"])
        ASKED.append(json.dumps(body))
        if MODE["busy"]:  # usage limit reached: the app must wait and try again
            MODE["busy"] -= 1
            return self.reply(429, {"error": {"message": "slow down"}})
        if MODE["status"] != 200:
            return self.reply(MODE["status"], {"error": {"message": "no"}})
        if "temperature" in body:  # like newer models
            return self.reply(400, {"error": {"message": "Unsupported value: 'temperature'"}})
        text = body["messages"][1]["content"]
        FORMATS.add(body["response_format"]["type"])
        found = re.search(r'<document id="(D-\d+)" type="[^"]+" page="1">\n[^<]*failed to stop', text)
        evidence = [{"document_id": found[1], "page": 1, "fact": "The van driver failed to stop"}] if found else []
        if "Draft a" in text or "The other side has replied" in text:
            fact = re.search(r'"id": "(F-\d+)"', text)[1]
            wrong = MODE.get("wrong_paper")
            if wrong and wrong is not True:
                MODE["wrong_paper"] -= 1
            answer = {"letter_body": "The van driver failed to stop. Please pay {{amount}}.", "fact_ids": [fact], "disputed_points": [{"point": "The light", "document_id": "D-1", "page": 1}] if wrong else []}
        elif "which would let the insurer recover" in text:
            answer = {"recovery_flag": True, "third_party_name": "K. Example", "reason": "The van driver failed to stop.", "evidence": evidence, "conflicts": []}
        elif "Decide whether the insurer may recover" in text:
            answer = {"result": MODE["eligibility"], "clause": "Clause 9", "evidence": evidence, "conflicts": []}
        elif "what share of fault" in text:
            answer = {"third_party_fault_pct": 100, "evidence": evidence, "conflicts": []}
        else:
            answer = {"risks": "The proof is clear.", "evidence": evidence, "conflicts": []}
        self.reply(200, {"choices": [{"message": {"content": json.dumps(answer)}}]})

    def reply(self, status, data):
        raw = json.dumps(data).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)


@pytest.fixture(scope="module")
def client():
    web = ThreadingHTTPServer(("127.0.0.1", 0), PretendModel)
    threading.Thread(target=web.serve_forever, daemon=True).start()
    with pytest.MonkeyPatch.context() as m:
        m.setenv("MODEL_BASE_URL", f"http://127.0.0.1:{web.server_port}/v1")
        m.setenv("MODEL_API_KEY", "pretend-key")
        m.setenv("MODEL_NAME", "pretend-model")
        m.setenv("MODEL_FOR_SAMPLES", "")
        m.setenv("MODEL_RESPONSE_FORMAT", "json_schema")
        m.setattr("model.WAITS", (0.1, 0.1, 0.1))
        server.MODEL_CONNECTED, server.START_WAIT_SECONDS = True, 0.5
        with TestClient(server.app) as c:
            yield c
    web.shutdown()


@pytest.fixture(autouse=True)
def normal():
    MODE.update(status=200, busy=0, eligibility="eligible", wrong_paper=False)


def new_case(client, claim, paid=8500000):
    r = client.post("/claims/import", headers=as_user(1), json={"id": claim, "loss_type": "motor_damage", "loss_date": "2026-11-02", "jurisdiction": "DEMO",
                                                                "paid_minor": paid, "deductible_minor": 500000, "salvage_minor": 0, "currency": "INR"})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def add(client, case, name, data, kind, doc_type):
    r = client.post(f"/cases/{case}/documents", headers=as_user(1), files={"file": (name, data, kind)}, data={"type": doc_type})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def test_sample_cases_never_use_the_model(client):
    for _ in range(200):                                                       # C-1042 does use it
        if any("C-1042" in text for text in ASKED):
            break
        time.sleep(0.05)
    assert any("C-1042" in text for text in ASKED)
    p = pending(client, "eligibility_unclear", "C-1047")
    assert decide(client, p, user=3).status_code == 201                        # also not after a click, a rejection or a new document
    reject(client, pending(client, "fault_split", "C-1047"), "Need the partner list")
    add(client, "C-1047", "partners.txt", b"Partner list. Bluebell Catering is not on it.", "text/plain", "policy")
    assert decide(client, newest(client, "C-1047", "liability", 2)).status_code == 201
    pending(client, "demand_issue", "C-1047")
    for case in server.X.samples:
        assert not any(case in text for text in ASKED), case
        assert {p["versions"]["model"] for p in get(client, f"/cases/{case}/proposals")["items"]} <= {"prepared-answers (no AI model)", "none"}


REPORT = b"Police report. The van driver failed to stop at the signal."


def scan(as_pdf):
    image = Image.new("RGB", (1500, 400), "white")
    ImageDraw.Draw(image).text((60, 120), "Police report. The van driver\nfailed to stop at the signal.", fill="black", font=ImageFont.load_default(60))
    out = io.BytesIO()
    image.save(out, "PDF" if as_pdf else "PNG", resolution=150)
    return out.getvalue()


def other(client, kind, **body):
    r = client.post(f"/other-side/{kind}", json=body)
    assert r.status_code == 202, r.text


def newest(client, case, agent, count):
    """Wait until this agent has made `count` suggestions, then return the newest."""
    for _ in range(300):
        rows = [p for p in get(client, f"/cases/{case}/proposals")["items"] if p["agent"] == agent]
        if len(rows) >= count:
            return rows[-1]
        time.sleep(0.05)
    raise AssertionError(get(client, f"/cases/{case}/events"))


@pytest.mark.parametrize("name,kind,data", [("scan.pdf", "application/pdf", scan(True)), ("scan.png", "image/png", scan(False))])
def test_new_claim_from_a_scan_to_close_with_rejections(client, name, kind, data):
    case = new_case(client, f"CL-{name}")
    add(client, case, "policy.txt", b"Policy. Clause 9: we may recover the loss.", "text/plain", "policy")
    add(client, case, name, data, kind, "police_report")                       # both are read before the agents start
    p = pending(client, "fault_split", case)
    assert p["versions"]["model"] == "pretend-model" and SEEN[-1] == "Bearer pretend-key"
    assert [c["available"] for c in p["output"]["proposal"]["checklist"] if c["item"] == "Police report"] == [True]

    reject(client, p, "Need more proof")
    add(client, case, "witness.txt", b"Witness: the van did not stop.", "text/plain", "witness_statement")
    p = newest(client, case, "liability", 2)                                   # the agent tries again with the new document
    assert decide(client, p, decision="change", changed={**p["output"]["proposal"], "third_party_fault_pct": 80}, reason="Wet road").status_code == 201
    p = pending(client, "demand_issue", case)
    assert get(client, f"/cases/{case}")["third_party_fault_pct"] == 80
    assert p["output"]["proposal"]["amount_minor"] == 7200000 and "₹72,000" in p["output"]["proposal"]["letter_text"]
    assert decide(client, p).status_code == 201
    wait_stage(client, "negotiate", case)

    other(client, "payment", case_id=case, bank_reference="X1", amount_minor=100)
    reject(client, pending(client, "payment_mismatch", case), "Not ours", user=4)
    wait_stage(client, "negotiate", case)
    assert get(client, f"/cases/{case}")["recovered_minor"] == 0               # a rejected payment is not counted
    other(client, "reply", case_id=case, text="We disagree.")                  # the case still works after the rejection
    assert decide(client, pending(client, "reply_issue", case)).status_code == 201
    other(client, "payment", case_id=case, bank_reference="X2", amount_minor=7200000)
    wait_stage(client, "closed", case)
    assert get(client, f"/cases/{case}")["recovered_minor"] == 7200000


def test_unclear_policy_goes_to_legal_and_write_off_stops_the_case(client):
    MODE["eligibility"] = "unclear"
    case = new_case(client, "CL-SMALL", paid=100000)
    add(client, case, "report.txt", REPORT, "text/plain", "police_report")
    p = pending(client, "eligibility_unclear", case)
    assert decide(client, p, user=1).status_code == 403
    assert decide(client, p, user=3).status_code == 201
    assert decide(client, pending(client, "fault_split", case)).status_code == 201
    assert decide(client, pending(client, "write_off", case)).status_code == 201  # the cost is more than the recovery
    wait_stage(client, "stopped", case)
    assert get(client, f"/cases/{case}")["stop_reason"]


def test_model_problem_is_explained_and_the_case_can_continue(client):
    MODE["status"] = 401
    case = new_case(client, "CL-KEY")
    add(client, case, "report.txt", REPORT, "text/plain", "police_report")
    p = newest(client, case, "detection", 1)
    assert p["output"]["status"] == "blocked" and "MODEL_API_KEY" in p["output"]["conflicts"][0]
    assert "pretend-key" not in json.dumps(get(client, f"/cases/{case}/events")) + json.dumps(p)
    MODE.update(status=200, busy=2)
    add(client, case, "notes.txt", b"Notes.", "text/plain", "claim_notes")
    pending(client, "fault_split", case)


def test_the_strict_answer_format_is_asked_for(client):
    FORMATS.clear()
    case = new_case(client, "CL-STRICT")
    add(client, case, "notes.txt", b"The van driver failed to stop and hit our car.", "text/plain", "claim_notes")
    pending(client, "fault_split", case)
    assert "json_schema" in FORMATS


def test_a_setting_keeps_the_samples_on_the_prepared_answers(client, monkeypatch):
    model = server.ModelForCase()
    server._current_case.set(server.SAMPLE_CASE_ID)
    assert model.name == "pretend-model"
    monkeypatch.setenv("MODEL_FOR_SAMPLES", "no")
    assert model.name == server.PreparedAnswers.name
    server._current_case.set("C-9999")
    assert model.name == "pretend-model"  # a new claim still uses the model


def letters_of(client, case):
    return get(client, f"/cases/{case}/letters")


def test_the_model_answers_what_the_other_side_really_wrote_also_in_a_sample_case(client, monkeypatch):
    monkeypatch.setenv("MODEL_FOR_SAMPLES", "no")                              # the first letters stay prepared, but an answer never is
    case = "C-1050"
    assert not any(case in text for text in ASKED)
    other(client, "reply", case_id=case, text="Please send us the police report.")
    p = pending(client, "reply_issue", case)
    asked = json.loads(ASKED[-1])["messages"][1]["content"]
    assert p["versions"]["model"] == "pretend-model" and "Please send us the police report." in asked
    assert "## How to answer" in asked and "the police report" in asked.split("Papers that can go")[1] and "Our last letter" in asked
    seen = letters_of(client, case)
    mine = next(m for m in seen["talk"] if m["document_id"] == seen["answers"][p["id"]])
    assert mine["from"] == "them" and mine["text"] == "Please send us the police report."
    step = client.get(f"/cases/{case}/next", headers=as_user(1)).json()["step"]
    assert step["they_wrote"] == "Please send us the police report." and step["title"].startswith("They replied")
    side = lambda: next(c for c in client.get("/other-side/inbox").json()["cases"] if c["case_id"] == case)  # noqa: E731
    assert side()["answering"]                                                 # they wait until a person approves our answer
    paper = p["output"]["proposal"]["attachment_ids"][0]
    letter = p["output"]["proposal"]
    assert decide(client, p, decision="change", changed={**letter, "letter_text": f"Dear Sir or Madam, it is attached ({paper}, page 1). Please pay ₹2,45,000. Yours faithfully, Recovery team"}, reason="Shorter").status_code == 201
    for _ in range(100):
        if side()["talk"][-1]["kind"] == "send_reply":
            break
        time.sleep(0.05)
    last = side()["talk"][-1]
    assert not side()["answering"] and [a["id"] for a in last["attached"]] == [paper]
    assert client.get(f"/other-side/papers/{paper}").status_code == 200        # what we sent can be opened
    others = [d["id"] for d in server.STORE.case_file(case)["documents"] if d["id"] not in {a["id"] for m in side()["talk"] for a in m["attached"]}]
    assert others and all(client.get(f"/other-side/papers/{d}").status_code == 404 for d in others)  # nothing else


def test_an_amount_of_the_other_side_never_reaches_the_model(client):
    case = "C-1050"
    other(client, "offer", case_id=case, text="We offer Rs 10,000, the fault is 50% yours.", amount_minor=1000000)
    p = pending(client, "reply_issue", case)
    asked = json.loads(ASKED[-1])["messages"][1]["content"]
    assert "10,000" not in asked and "50%" not in asked and "We offer a lower amount, the fault is another share yours." in asked
    assert "We offer Rs 10,000" in next(m["text"] for m in letters_of(client, case)["talk"] if m["kind"] == "offer")  # a person sees the real words
    keep_asking(client, case)
    reject(client, p, "x")


def test_a_blocked_letter_is_corrected_by_itself(client):
    case, before = "C-1050", len(ASKED)
    MODE["wrong_paper"] = 2                                                    # wrong twice, right the third time
    other(client, "reply", case_id=case, text="Why should we pay?")
    p = pending(client, "reply_issue", case)
    assert len(ASKED) - before >= 3 and "Your last answer was not used" in ASKED[-1] and p["output"]["status"] == "needs_review"
    reject(client, p, "x")
