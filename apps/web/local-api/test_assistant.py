"""Ask RecoverAI: every role gets its own answers, and nothing it may not see. Runs without a real AI model."""

import asyncio

import pytest
from fastapi.testclient import TestClient

import assistant
import past_cases
import server
from agents.llm import ModelError

SPECIALIST, MANAGER, LEGAL, FINANCE, COMPLIANCE, ADMIN = range(1, 7)


@pytest.fixture(scope="module")
def client():
    with TestClient(server.app) as c:
        yield c


@pytest.fixture(autouse=True)
def no_model(monkeypatch):
    monkeypatch.setattr(server, "MODEL_CONNECTED", False)


class Says:
    """A pretend model with a fixed answer. It keeps what it was asked."""

    def __init__(self, *sentences, found=True):
        self.answer, self.asked = {"found": found, "answer": list(sentences)}, ""

    async def complete_json(self, _id, _system, user, _schema=None):
        self.asked = user
        if isinstance(self.answer, Exception):
            raise self.answer
        return self.answer


def ask(client, user, question, case_id=None, before=None):
    r = client.post("/assistant/ask", headers={"Authorization": f"Bearer mock-U-{user}"}, json={"question": question, "case_id": case_id, "before": before})
    assert r.status_code == 200, r.text
    return r.json()


def text(answer):
    return " ".join(a["text"] for a in answer["answer"])


def with_model(client, monkeypatch, model, *question):
    monkeypatch.setattr(server, "MODEL_CONNECTED", True)
    monkeypatch.setattr(server, "ConnectedModel", lambda: model)
    monkeypatch.setattr(server.X, "model_answers", True)
    return ask(client, *question)


def test_the_same_question_gives_every_role_its_own_answer(client):
    answers = [text(ask(client, u, "What needs my attention today?")) for u in range(1, 7)]
    assert len(set(answers)) == 6
    assert "C-1038" in answers[0] and "C-1047" in answers[2] and "C-1019" in answers[3] and "reason" in answers[4]


@pytest.mark.parametrize("user", range(1, 7))
@pytest.mark.parametrize("case_id", [None, "C-1031"])
def test_every_button_has_an_answer(client, user, case_id):
    hello = client.get("/assistant", params={"case_id": case_id} if case_id else {}, headers={"Authorization": f"Bearer mock-U-{user}"}).json()
    assert len(hello["questions"]) >= 2
    for q in hello["questions"]:
        a = ask(client, user, q, case_id)
        assert a["kind"] == "records" and a["answer"] and q not in a["follow"], q
        assert all(1 <= n <= len(a["sources"]) for x in a["answer"] for n in x["sources"])


def test_the_admin_gets_nothing_about_claims_and_the_model_does_not_either(client, monkeypatch):
    names = [p["name"] for c in server.STORE._cases for p in server.STORE.case_file(c)["parties"] if p["role"] == "third_party" and p["name"]]
    for q in ("What is the status of C-1038?", "Who pays the claim?", "Is their offer good?", "Show me the letters"):
        a = ask(client, ADMIN, q, "C-1038")
        assert a["kind"] == "refused" and a["sources"] == [] and {p["role"] for p in a["ask"]} == {"specialist", "manager"}
    model = Says({"text": "The API is running.", "from": [1]})
    a = with_model(client, monkeypatch, model, ADMIN, "is the api running, and what about Northline Logistics", "C-1038")
    notes = model.asked.split("## Question")[0]
    assert a["kind"] == "ai" and "C-1" not in notes and not any(n in notes for n in names)
    assert client.get("/assistant?case_id=C-1038", headers={"Authorization": "Bearer mock-U-6"}).json()["case_id"] is None


def test_only_who_may_search_for_missed_money_can_ask_about_it(client):
    assert ask(client, FINANCE, "Show me the missed money")["kind"] == "refused"
    assert ask(client, SPECIALIST, "Show me the missed money")["kind"] != "refused"


@pytest.mark.parametrize("order", ["Approve the letter of C-1038", "Please can you send it now", "reject the offer", "delete C-1038"])
def test_it_never_does_anything(client, order):
    before = len(server.STORE.events)
    assert ask(client, SPECIALIST, order, "C-1038")["kind"] == "refused"
    assert len(server.STORE.events) == before


def test_a_proven_answer_is_shown_with_its_sources(client, monkeypatch):
    model = Says({"text": "K. Verma offered ₹1,80,000 and the offer is open.", "from": [1, 2, 3]})
    a = with_model(client, monkeypatch, model, MANAGER, "Tell me about the offer they made", "C-1031")
    assert a["kind"] == "ai" and text(a).startswith("K. Verma") and any("1,80,000" in s["text"] for s in a["sources"])
    assert "a manager" in model.asked


@pytest.mark.parametrize("wrong", [
    {"text": "K. Verma offered ₹9,99,000.", "from": [1]},                       # an amount no note has
    {"text": "Rajesh Kapoor offered the money and the offer is open.", "from": [1]},  # a name no note has
    {"text": "The offer of Rajesh Kapoor is open.", "from": [1]},                # the same later in the sentence
    {"text": "The offer is open.", "from": []},                                  # no source
    {"text": "The offer is open.", "from": [99]},                                # a source that does not exist
    {"text": "I have approved the offer.", "from": [1]},                         # it cannot do that
    {"text": "Sunshine makes everybody happy during holidays.", "from": [1]},    # nothing to do with the note
    "just text"])
def test_a_sentence_without_proof_is_dropped(client, monkeypatch, wrong):
    a = with_model(client, monkeypatch, Says(wrong), MANAGER, "Tell me about the offer they made", "C-1031")
    assert a["kind"] == "records" and "could not prove" in a["note"] and "K. Verma" in text(a)


def test_when_the_model_does_not_answer_the_records_do(client, monkeypatch):
    model = Says()
    model.answer = ModelError("AI model error 401: the key is wrong")
    a = with_model(client, monkeypatch, model, FINANCE, "Did they pay everything in the end?", "C-1015")
    assert a["kind"] == "records" and "401" in a["note"] and "₹47,000" in text(a)


def test_it_says_when_the_papers_do_not_say_it(client, monkeypatch):
    a = with_model(client, monkeypatch, Says(found=False), SPECIALIST, "What colour was the shirt of the truck driver?", "C-1038")
    assert a["kind"] == "not_found" and a["answer"][0]["text"].startswith("I did not find this in the papers, records or guides.")
    assert ask(client, SPECIALIST, "weather tomorrow?")["kind"] == "talk"
    assert text(ask(client, SPECIALIST, "What about C-9999?")) == "There is no case C-9999."


def test_a_case_in_the_question_wins_over_the_open_one_and_why_keeps_the_case(client):
    assert ask(client, SPECIALIST, "How is C-1031 doing?", "C-1038")["case_id"] == "C-1031"
    assert ask(client, SPECIALIST, "Which papers are missing for Northline Logistics", "C-1031")["case_id"] == "C-1038"
    assert ask(client, SPECIALIST, "Why?", None, "Is the offer in C-1031 good?")["case_id"] == "C-1031"


def test_every_sentence_of_a_paper_is_really_on_that_page(client):
    user = server.USERS["U-1"]
    found = assistant.cards(user, client.portal.call(server._world, user))
    pages = {(d["id"], p["page"]): p["text"] for c in server.STORE._cases for d in server.STORE.case_file(c)["documents"] for p in d["pages"]}
    papers = [c for c in found if c["topic"] == "paper"]
    assert len(papers) > 100 and all(c["source"]["fact"] in pages[c["source"]["document_id"], c["source"]["page"]] for c in papers)


def test_similar_old_cases_are_the_same_kind_and_marked_as_invented(client):
    f = server.STORE.case_file("C-1031")
    old = past_cases.similar(f)
    assert past_cases.kind_of(f) == "side_road" and {c.kind for c in old} == {"side_road"} and "speed" in old[0].traits
    a = ask(client, MANAGER, "What happened in cases like this?", "C-1031")
    assert "invented" in text(a) and all("invented" in s["label"] for s in a["sources"])
    low, middle, high = past_cases.usual(old)
    assert low <= middle <= high and all(c.got_minor <= c.asked_minor for c in past_cases.ALL) and len({c.id for c in past_cases.ALL}) == len(past_cases.ALL)


def test_a_slow_model_does_not_block_the_answer(client, monkeypatch):
    class Slow:
        async def complete_json(self, *_):
            await asyncio.sleep(5)
    monkeypatch.setattr(assistant, "WAIT_SECONDS", 0.2)
    assert with_model(client, monkeypatch, Slow(), SPECIALIST, "What did the police say about the truck?", "C-1038")["kind"] == "records"
