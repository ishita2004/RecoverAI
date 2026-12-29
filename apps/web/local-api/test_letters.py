"""The letter check, a new try for a blocked agent, and the plain letter. The model is a pretend one on this computer."""

import json

import pytest

import letters
import server
from test_server import as_user, decide, full_fault, get, pending, reject, wait_stage
from test_with_model import ASKED, MODE, REPORT, add, client, new_case, newest, normal, other  # noqa: F401  (client and normal are fixtures)

DOCS = [{"id": "D-7", "pages": [{"page": 1}, {"page": 2}]}, {"id": "D-8", "pages": []}]
GOOD = "Dear Sir or Madam,\n\nThe police found that your insured failed to stop (D-7, page 2). Your insured was responsible for 80% of the loss. We ask you to pay ₹72,000.\n\nYours faithfully,\nRecovery team"


def found(text, level="must", **more):
    given = {"kind": "demand", "amount_minor": 7200000, "fault_pct": 80, "documents": DOCS, "attached": ["D-7"], **more}
    return [i["title"] for i in letters.check(text, **given) if i["level"] == level]


def test_a_good_letter_has_no_mistakes_and_is_not_touched():
    assert letters.check(GOOD, kind="demand", amount_minor=7200000, fault_pct=80, documents=DOCS, attached=["D-7"]) == []
    assert letters.fixed(GOOD) == GOOD


@pytest.mark.parametrize("old,new,title", [
    ("Recovery team", "[Your Company Name]", "A space was never filled in"),
    ("(D-7, page 2)", "(D-7, page 2). (F-2354)", "One of our own codes is in it"),
    ("Dear Sir or Madam", "Dear Harbour Example Inurance", "A word is spelled wrong"),
    ("₹72,000", "₹70,000", "The amount is missing"),
    ("₹72,000", "₹72,000 and not ₹10,000", "Another amount is in the letter"),
    ("80%", "60%", "Another percentage is in the letter"),
    ("We ask", "We accept your view. We ask", "It gives something up"),
    ("D-7, page 2", "D-99, page 1", "It names a paper we do not have"),
    ("D-7, page 2", "D-7, page 5", "It names a page that does not exist"),
    ("We ask", "These facts clearly indicate that our driver was at fault. We ask", "It blames our own customer"),
    ("We ask", "Our customer caused the accident. We ask", "It blames our own customer"),
    ("We ask", "We respectfully disagree with your assertion that our driver was not at fault. We ask", "It says the opposite of what we mean"),
    ("We ask", "Your driver was not at fault. We ask", "It says the other side was not at fault"),
])
def test_every_mistake_is_found(old, new, title):
    assert title in found(GOOD.replace(old, new))


@pytest.mark.parametrize("words", [
    "Our driver was not at fault.", "Your driver was at fault.", "You write that your driver was not at fault.", "We do not accept this.",
    "The customers and their vehicles left the documents.", "Your insured hit our customer and caused the accident.", "The damage our customer had was caused by your insured.",
])
def test_correct_sentences_are_left_alone(words):
    assert found(GOOD.replace("We ask", words + " We ask")) == []


def test_only_repeating_the_other_side_is_a_hint_and_a_settlement_may_end_the_matter():
    text = GOOD.replace("We ask", "You say that our driver was at fault. We ask")
    assert found(text) == [] and found(text, "look") == ["It writes about the fault of our own side"]
    assert found(GOOD.replace("We ask", "This is in full and final settlement. We ask"), kind="settlement") == []


def test_the_easy_fix_corrects_only_easy_things():
    bad = "Dear Harbour Inurance,\n\n1. The van failed to stop. (F-2354)\n2. It was fined. (F-2355, F-2356)\n\nPlease pay ₹10,000.\n\nSincerely,\n[Your Name]\n[Your Company Name]"
    good = letters.fixed(bad)
    assert good == "Dear Harbour Insurance,\n\n1. The van failed to stop.\n2. It was fined.\n\nPlease pay ₹10,000.\n\nSincerely,\nRecovery team"
    assert found(good) == ["The amount is missing", "Another amount is in the letter"]  # a person must decide about money
    signed = "To,\nHarbour Example Insurance\n[Address]\n\nDear Sir/Madam,\n\nPlease pay ₹72,000.\n\nYours faithfully,\n[Name]\n[Designation]\n[Contact details]"  # written by a real model
    assert letters.fixed(signed) == signed.replace("[Name]\n[Designation]\n[Contact details]", "Recovery team")
    assert found(letters.fixed(signed)) == ["A space was never filled in"]             # the address at the top is not ours to guess
    assert found(signed, "look") == []
    assert letters.fixed("Please pay ₹72,000.") == "Dear Sir or Madam,\n\nPlease pay ₹72,000.\n\nYours faithfully,\nRecovery team"


def test_a_wrong_quotation_never_goes_out():
    text = 'Dear Sir or Madam,\nIn your letter you wrote, "To end this matter we offer a lower amount.".\n\nYou offer a lower amount. We still ask you to pay ₹72,000.\n\nYours faithfully,\nRecovery team'
    assert letters.tidy(text) == "Dear Sir or Madam,\n\nYou offer a lower amount. We still ask you to pay ₹72,000.\n\nYours faithfully,\nRecovery team"
    assert letters.tidy('Dear Sir or Madam,\n"We agree.". Thank you.') == 'Dear Sir or Madam,\n\n"We agree." Thank you.'
    assert found(GOOD.replace("We ask", "You offered to end this matter by paying ₹72,000. We ask")) == ["It says they offered what we ask for"]
    assert found(GOOD.replace("We ask", "We have noted your offer. We still ask")) == []
    assert found(GOOD.replace("We ask", "You wrote “We agree that our driver was at fault.” We ask")) == []  # their words, not ours


def again(client, p, how="agent", user=1):  # noqa: F811
    return client.post(f"/cases/{p['case_id']}/try-again", headers=as_user(user), json={"proposal_id": p["id"], "how": how})


def to_the_letter(client, claim):  # noqa: F811
    case = new_case(client, claim)
    add(client, case, "report.txt", REPORT, "text/plain", "police_report")
    assert full_fault(client, pending(client, "fault_split", case)).status_code == 201
    return case, pending(client, "demand_issue", case)


def test_the_api_refuses_a_letter_with_a_mistake_and_a_person_can_always_reject_it(client):  # noqa: F811
    case, p = to_the_letter(client, "CL-L1")
    letter = p["output"]["proposal"]
    text = letter["letter_text"] + " Our driver was at fault."
    r = client.post(f"/proposals/{p['id']}/letter-check", headers=as_user(1), json={"text": text})
    assert r.status_code == 200 and r.json()["items"][0]["title"] == "It blames our own customer" and r.json()["fixed"].startswith("Dear Sir or Madam")
    r = decide(client, p, decision="change", changed={**letter, "letter_text": text}, reason="x")
    assert r.status_code == 400 and r.json()["error"]["code"] == "letter_not_ready"
    assert client.post(f"/proposals/{p['id']}/letter-check", json={"text": text}).status_code == 401
    split = next(x for x in get(client, f"/cases/{case}/proposals")["items"] if x["decision_type"] == "fault_split")
    assert client.post(f"/proposals/{split['id']}/letter-check", headers=as_user(1), json={"text": text}).status_code == 409
    assert again(client, p).status_code == 409                                      # it waits for a decision, so there is nothing to try again
    reject(client, p, "Mention the red signal")
    assert again(client, p, user=6).status_code == 403
    assert again(client, p).status_code == 202
    assert again(client, p).status_code == 409                                      # a second click does nothing
    p2 = newest(client, case, "negotiation", 2)
    assert p2["status"] == "pending" and "A person rejected it and wrote: Mention the red signal" in ASKED[-1]
    reject(client, p2, "Still not good")
    assert again(client, p2, "plain").status_code == 202
    p3 = newest(client, case, "negotiation", 3)
    letter = p3["output"]["proposal"]
    assert p3["versions"]["prompt"] == letters.PLAIN_PROMPT and "“The van driver failed to stop” (D-" in letter["letter_text"] and "₹90,000" in letter["letter_text"]
    assert decide(client, p3).status_code == 201                                    # it passes the check as it is, and it is sent
    wait_stage(client, "negotiate", case)
    assert [m["text"] for m in client.get("/other-side/inbox").json()["items"] if m["case_id"] == case] == [letter["letter_text"]]
    assert {"agent_asked_again", "plain_letter_asked"} <= {e["action"] for e in get(client, f"/cases/{case}/events")["items"]}


def test_a_blocked_reply_gets_the_same_letter_again(client):  # noqa: F811
    case, p = to_the_letter(client, "CL-L2")
    assert decide(client, p).status_code == 201
    wait_stage(client, "negotiate", case)
    MODE["wrong_paper"] = True
    other(client, "reply", case_id=case, text="The light was green for us.")
    p = newest(client, case, "negotiation", 2)
    assert p["output"]["status"] == "blocked" and "is not the reply" in p["output"]["conflicts"][0]
    assert again(client, p).status_code == 202
    p2 = newest(client, case, "negotiation", 3)                                     # it makes the same mistake again
    assert p2["output"]["status"] == "blocked"
    asked = json.loads(ASKED[-1])["messages"][1]["content"]
    assert "Your last answer was not used" in asked and "is not the reply" in asked and "The light was green for us." in asked
    reply = [d for d in server.STORE.case_file(case)["documents"] if d["type"] == "letter"][-1]["id"]
    assert f'document_id must be "{reply}"' in asked                                 # it hears which paper is the right one
    assert again(client, p).status_code == 409                                      # only the newest one
    assert again(client, p2, "plain").status_code == 202
    p3 = pending(client, "reply_issue", case)
    assert p3["output"]["proposal"]["letter_text"].startswith("Dear Sir or Madam,\n\nThank you for your reply.")
    assert decide(client, p3).status_code == 201
    MODE["wrong_paper"] = False
    other(client, "payment", case_id=case, bank_reference="L2", amount_minor=9000000)  # and the case still ends as usual
    wait_stage(client, "closed", case)
    assert again(client, p3).status_code == 409


def test_a_missed_wake_up_is_sent_once_more(client, monkeypatch):  # noqa: F811
    case, p = to_the_letter(client, "CL-L4")
    reject(client, p, "Shorter, please")
    real, lost = server._signal, []

    async def loses_the_first(case_id, name, data):
        return await real(case_id, name, data) if lost else lost.append(name)

    monkeypatch.setattr(server, "_signal", loses_the_first)
    assert again(client, p).status_code == 202
    assert newest(client, case, "negotiation", 2)["status"] == "pending" and lost == ["decision_recorded"]


def test_a_first_agent_without_a_model_can_try_again_and_is_not_told_about_the_connection(client):  # noqa: F811
    MODE["status"] = 401
    case = new_case(client, "CL-L3")
    add(client, case, "report.txt", REPORT, "text/plain", "police_report")
    p = newest(client, case, "detection", 1)
    assert p["output"]["status"] == "blocked" and again(client, p, "plain").status_code == 400
    MODE["status"] = 200
    assert again(client, p).status_code == 202
    pending(client, "fault_split", case)
    assert not any("Your last answer was not used" in text for text in ASKED if case in text)
    assert server.X.again == {}
