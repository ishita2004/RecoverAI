"""The company guides and the graph of the assistant. Runs without a real AI model and without Azure."""

import asyncio
import re
from pathlib import Path

import pytest

import assistant
import chat_graph
import guides
import server
from agents.llm import ModelError
from test_assistant import ADMIN, COMPLIANCE, FINANCE, LEGAL, MANAGER, SPECIALIST, Says, ask, client, no_model, text, with_model  # noqa: F401

ROLE = {u: server.USERS[f"U-{u}"].role for u in range(1, 7)}
AUTH = {u: {"Authorization": f"Bearer mock-U-{u}"} for u in ROLE}


class Talks(Says):
    """A pretend model that gives one answer after the other."""

    def __init__(self, *answers):
        self.answers, self.prompts = list(answers), []

    async def complete_json(self, _id, _system, user, _schema=None):
        self.prompts.append(user)
        a = self.answers.pop(0)
        if isinstance(a, Exception):
            raise a
        return a


def test_the_guides_can_be_read_and_every_role_has_some():
    assert [g.id for g in guides.everything()] == [f"G-{i}" for i in range(1, 8)]
    assert {r: len(guides.of(r)) for r in guides.ROLES} == {"specialist": 4, "manager": 6, "legal": 5, "finance": 4, "compliance": 6, "admin": 4}
    for g in guides.everything():
        assert len({key for key, *_ in g.parts}) == len(g.parts) and all(len(t.split()) >= 8 for *_, t in g.parts)
        assert not re.search(r"[A-Z]:\\|password\s*=|AccountKey", g.data.decode())


def test_what_the_guides_say_about_the_rules_is_true():
    """Numbers in a guide must be the numbers of the app."""
    import insights, mail_code, people  # noqa: E401
    from packages.rules import settings
    said = {g.id: g.data.decode() for g in guides.everything()}
    assert f"{settings.LIMITATION_DAYS['DEMO']:,} days" in said["G-5"] and f"good for {settings.APPROVAL_EXPIRY_DAYS} days" in said["G-3"]
    assert f"score of {insights.HIGH} or more" in said["G-3"] and f"from {insights.MEDIUM} to {insights.HIGH - 1}" in said["G-3"] and all(f"{insights.FAULT_LIMIT[k]}%" in said["G-3"] for k in insights.FAULT_LIMIT)
    assert all(server.sample_cases.format_inr(v) in said["G-3"] for v in server.SETTLEMENT_LIMITS.values())
    assert f"up to {insights.POINTS['agreement']} points" in said["G-4"] and f"{server.MAX_FILE_BYTES // 1024 // 1024} MB" in said["G-1"]
    assert f"After {people.MAX_WRONG} wrong keys" in said["G-7"] and f"at least {people.MIN_KEY} characters" in said["G-7"] and f"get {mail_code.MAX_SENT} codes in {mail_code.SENT_SECONDS // 60} minutes" in said["G-7"]


@pytest.mark.parametrize("user", ROLE)
def test_a_role_only_opens_its_own_guides(client, user):
    items = client.get("/guides", headers=AUTH[user]).json()["items"]
    for g in items:
        r = client.get(f"/guides/{g['id']}", headers=AUTH[user])
        assert r.status_code == (200 if g["mine"] else 403) and g["mine"] == (ROLE[user] in g["roles"]) and bool(g["parts"]) == g["mine"]
    assert client.get("/guides/G-99", headers=AUTH[user]).status_code == 404 and client.get("/guides").status_code == 401


@pytest.mark.parametrize("user, question, guide", [
    (SPECIALIST, "What does subrogation mean?", "Word list, subrogation"), (ADMIN, "What is a waiver?", "Word list, waiver"), (FINANCE, "What is salvage?", "Word list, salvage"),
    (SPECIALIST, "What do I do if the other side does not reply?", "Recovery guide, if the other side does not reply"), (SPECIALIST, "Why do we need a witness statement?", "Evidence guide, witness statement"),
    (LEGAL, "When should we go to court?", "Court and time limit guide, when we should go to court"), (FINANCE, "What if they pay only a part?", "Payment guide, if they pay only a part"),
    (COMPLIANCE, "Who may approve going to court?", "Approval rules, going to court"), (ADMIN, "How do I remove a person?", "Website help, how to remove a person"), (SPECIALIST, "How do I escalate a case to court?", "Recovery guide, how to ask for court")])
def test_a_question_about_the_rules_finds_the_right_part(client, user, question, guide):
    a = ask(client, user, question)
    assert a["kind"] == "records" and a["sources"][0]["label"] == guide and a["sources"][0]["path"].startswith("guides/G-"), a


@pytest.mark.parametrize("user, question, title, helpers", [
    (FINANCE, "When should we go to court?", "Court and time limit guide", {"legal", "manager"}), (SPECIALIST, "How do I remove a person?", "Website help", {"admin"}),
    (LEGAL, "What if they pay too much?", "Payment guide", {"finance", "manager"})])
def test_a_guide_of_another_role_is_named_but_not_told(client, monkeypatch, user, question, title, helpers):
    model = Talks()
    a = with_model(client, monkeypatch, model, user, question)
    assert a["kind"] == "refused" and title in text(a) and a["sources"] == [] and {p["role"] for p in a["ask"]} == helpers and not model.prompts


def test_the_model_never_gets_a_guide_of_another_role(client, monkeypatch):
    for user, role in ROLE.items():
        model = Talks({"found": False, "answer": []}, {"found": False, "answer": []})
        with_model(client, monkeypatch, model, user, "Tell me the rules about payment, court, backup, police report and a person")
        for g in guides.everything():
            assert role in g.roles or not any(t[:60] in p for *_, t in g.parts for p in model.prompts), (role, g.title)


def test_facts_of_the_case_come_before_the_guides(client):
    told = ask(client, SPECIALIST, "Explain what happened in this accident", "C-1038")["sources"]
    assert told and all(s["source"] for s in told) and any("from behind" in s["text"] for s in told) and told[0]["label"].startswith("Claim notes")  # sentences of the papers
    for q in ("What did the police say?", "Who approved the fault?", "What is the status of this case?"):
        a = ask(client, SPECIALIST, q, "C-1038")
        assert a["kind"] == "records" and not a["sources"][0]["path"].startswith("guides/"), q


def test_one_paper_can_be_asked_and_a_guide_wins_for_how_to(client, monkeypatch):
    model = Talks({"found": True, "answer": []}, {"found": True, "answer": []})
    with_model(client, monkeypatch, model, SPECIALIST, "What did the police say?", "C-1038")
    notes = model.prompts[0].split("</document>")[0]
    assert "[Police report, page 2] Vehicle 1 was standing still" in notes and "[Claim notes" not in notes and "[Word list" not in notes
    world = {"question": "How do I make a backup?", "pool": [{"topic": "broken", "text": "The backup is not working. Run a backup.", "label": "System health"}, *guides.parts(guides.of("admin"))]}
    assert assistant.look_up(world["question"], world["pool"], "admin")[0]["label"].startswith("Website help, backup")
    assert not assistant.general("How is the API doing?") and assistant.general("How is the amount calculated?")


def test_it_looks_again_with_other_words_and_only_once(client, monkeypatch):
    model = Talks({"found": False, "answer": [], "search": ["bystander", "<b>x</b>", 7]}, {"found": True, "answer": [{"text": "Nobody saw it, so a witness statement is missing.", "from": [1]}]})
    a = with_model(client, monkeypatch, model, SPECIALIST, "Did somebody on the street see the truck?", "C-1038")
    assert len(model.prompts) == 2 and any("Looked again with other words" in x for x in a["steps"]) and "witness" in model.prompts[1].lower()
    never = Talks(*[{"found": False, "answer": [], "search": ["bystander"]}] * 5)
    assert with_model(client, monkeypatch, never, SPECIALIST, "Did somebody on the street see the truck?", "C-1038")["kind"] == "not_found"
    assert len(never.prompts) == chat_graph.TRIES


def test_an_answer_without_proof_gets_one_more_try(client, monkeypatch):
    model = Talks({"answer": [{"text": "K. Verma offered ₹9,99,000.", "from": [1]}]}, {"answer": [{"text": "K. Verma offered ₹1,80,000.", "from": [1, 2, 3]}]})
    a = with_model(client, monkeypatch, model, MANAGER, "Tell me about the offer they made", "C-1031")
    assert a["kind"] == "ai" and "1,80,000" in text(a) and "9,99,000" not in str(a) and "9,99,000" in model.prompts[1]
    broken = Talks({"answer": [{"text": "K. Verma offered ₹9,99,000.", "from": [1]}]}, ModelError("gone"))
    assert with_model(client, monkeypatch, broken, MANAGER, "Tell me about the offer they made", "C-1031")["kind"] == "records"


def talk(client, user, question, number, case_id=None):
    r = client.post("/assistant/ask", headers=AUTH[user], json={"question": question, "case_id": case_id, "talk": number})
    assert r.status_code == 200, r.text
    return r.json()


def test_a_talk_remembers_its_case_and_belongs_to_one_person(client):
    assert talk(client, SPECIALIST, "How is C-1031 doing?", "talk-number-1")["case_id"] == "C-1031"
    assert talk(client, SPECIALIST, "Who approved it?", "talk-number-1")["case_id"] == "C-1031"
    assert talk(client, SPECIALIST, "Which papers does it still need?", "talk-number-1")["case_id"] == "C-1031"
    assert talk(client, SPECIALIST, "What does waiver mean?", "talk-number-1")["case_id"] is None
    assert talk(client, SPECIALIST, "Is that enough, or should we ask for more?", "talk-number-1")["case_id"] == "C-1031"
    assert talk(client, SPECIALIST, "Which of all my cases has an offer?", "talk-number-1")["case_id"] is None
    assert talk(client, SPECIALIST, "And how is C-1038 doing?", "talk-number-1")["case_id"] == "C-1038"
    assert talk(client, SPECIALIST, "Who approved it?", "talk-number-2")["case_id"] is None      # another talk
    assert talk(client, MANAGER, "Who approved it?", "talk-number-1")["case_id"] is None         # the same number, another person
    assert talk(client, SPECIALIST, "Is their offer good?", "talk-number-1", "C-1038")["case_id"] == "C-1038"  # the page that is open now
    client.post("/logout", headers=AUTH[SPECIALIST])
    assert talk(client, SPECIALIST, "Who approved it?", "talk-number-1")["case_id"] is None      # forgotten after signing out


@pytest.mark.parametrize("user, first", [(SPECIALIST, "What happens next"), (MANAGER, "money"), (LEGAL, "fault"), (FINANCE, "money"), (COMPLIANCE, "history")])
def test_an_overview_of_one_case_fits_the_role_and_needs_no_ai(client, monkeypatch, user, first):
    model = Talks()
    monkeypatch.setattr(server, "MODEL_CONNECTED", True)
    monkeypatch.setattr(server, "ConnectedModel", lambda: model)
    same = [ask(client, user, q, case) for q, case in (("Give me an overview of C-1038", None), ("overview", "C-1038"), ("Give me an overview of this case", "C-1038"), ("Tell me about C-1038", None))]
    assert all(a["kind"] == "records" and a["answer"] == same[0]["answer"] and a["case_id"] == "C-1038" for a in same) and model.prompts == []
    lines = same[0]["answer"]
    assert "What happened: " in lines[0]["text"] and "from behind" in lines[0]["text"] and all(x["sources"] for x in lines) and 5 <= len(lines) <= 9
    assert first.lower() in same[0]["sources"][lines[1]["sources"][0] - 1]["label"].lower()


def test_an_overview_of_every_case_works_and_the_admin_gets_none(client):
    for c in list(server.STORE._cases):
        a = ask(client, SPECIALIST, f"overview of {c}")
        assert a["case_id"] == c and a["answer"][0]["text"].startswith(c) and len(a["answer"]) >= 3
    assert ask(client, ADMIN, "Give me an overview of C-1038")["kind"] == "refused"
    assert "write its number" in ask(client, SPECIALIST, "Give me an overview")["note"]
    assert ask(client, ADMIN, "Give me an overview")["kind"] == "records"
    for q in ("Give me a summary of the police report", "Explain the offer in this case", "Tell me about the payments of C-1038", "What does waiver mean?"):
        assert not assistant.wants_overview(q)


def test_the_memory_holds_no_claims_and_stays_small(client, monkeypatch):
    monkeypatch.setattr(chat_graph, "MOST_TALKS", 3)
    for i in range(6):
        talk(client, SPECIALIST, "What did the police say about the truck?", f"many-talks-{i}", "C-1038")
    assert len(chat_graph._talks) == 3 and len(chat_graph.MEMORY.storage) == 3
    for _ in range(12):
        talk(client, SPECIALIST, "What did the police say about the truck?", "many-talks-5", "C-1038")
    kept = chat_graph.WITH_MEMORY.get_state({"configurable": {"thread_id": "U-1|many-talks-5"}}).values
    assert len(kept["talk"]) == chat_graph.KEEP and set(kept["talk"][0]) == {"question", "open_case", "about"} and kept["notes"] == [] and "world" not in kept
    assert client.post("/assistant/ask", headers=AUTH[1], json={"question": "Hello there", "talk": "../x"}).status_code == 400


def test_many_questions_at_the_same_time_do_not_mix(client):
    world = {u: client.portal.call(server._world, server.USERS[f"U-{u}"]) for u in (SPECIALIST, FINANCE, ADMIN)}

    async def together():
        return await asyncio.gather(*(chat_graph.answer(server.USERS[f"U-{u}"], "What needs my attention today?", None, None, world[u], None, "the-same-number") for u in (SPECIALIST, FINANCE, ADMIN) * 5))
    got = [text(a) for a in client.portal.call(together)]
    assert got[:3] == got[3:6] == got[12:] and len(set(got)) == 3


def test_the_drawing_shows_the_real_graph():
    drawing = (Path(server.__file__).parents[1] / "docs/chatbot.md").read_text(encoding="utf-8")
    assert chat_graph.WITHOUT.get_graph().draw_mermaid().strip() in drawing
    assert assistant.KNOW.keys() == set(guides.ROLES)


@pytest.mark.parametrize("said, kind", [
    ("hi", "hello"), ("Hiii!", "hello"), ("Hello there", "hello"), ("good morning", "hello"), ("Hey, how are you?", "how"), ("what's up", "how"), ("who are you?", "who"), ("Hi, what can you do?", "who"), ("help", "who"), ("Are you a bot?", "who"),
    ("thanks", "thanks"), ("Ok thank you so much!", "thanks"), ("that is great", "thanks"), ("ok", "ok"), ("You are wrong", "wrong"), ("that's not correct", "wrong"), ("What is wrong with C-1038?", None), ("bye", "bye"), ("Thank you, bye!", "bye"),
    ("Ok, who approved it?", None), ("Hi, which papers are missing?", None), ("Is their offer good?", None), ("no reason", None), ("What can you do about the missing papers?", None), ("Help me with C-1038", None), ("How is C-1031 doing?", None), ("Who are they?", None), ("", None)])
def test_it_knows_small_talk_from_a_question(said, kind):
    assert assistant.chat(said) == kind


@pytest.mark.parametrize("user", ROLE)
def test_it_says_hello_without_ai_and_offers_questions_of_the_role(client, monkeypatch, user):
    model = Talks()
    for said in ("hi", "what can you do?", "thanks"):
        a = with_model(client, monkeypatch, model, user, said, None if user == ADMIN else "C-1038")
        assert a["kind"] == "talk" and a["sources"] == [] and a["steps"] == [] and a["follow"] == assistant.buttons(server.USERS[f"U-{user}"], user != ADMIN)
        assert "find" not in text(a) and (said == "what can you do?" or server.USERS[f"U-{user}"].name.split()[0] in text(a))
    assert not model.prompts and assistant.ROLES[ROLE[user]]["about"] in text(ask(client, user, "hi"))


def test_a_question_after_hello_is_the_same_question(client):
    for q in ("What needs my attention today?", "Which papers are missing?"):
        assert ask(client, SPECIALIST, f"Hello, {q}")["answer"] == ask(client, SPECIALIST, q)["answer"]
    assert ask(client, SPECIALIST, "hi approve the letter", "C-1038")["kind"] == "refused"


def test_thanks_in_between_does_not_change_the_subject(client):
    first = talk(client, SPECIALIST, "What did the police say about C-1038?", "thanks-talk")
    assert first["case_id"] == "C-1038" and talk(client, SPECIALIST, "thanks", "thanks-talk")["kind"] == "talk"
    a = client.post("/assistant/ask", headers=AUTH[1], json={"question": "Who approved it?", "talk": "thanks-talk", "before": "thanks"}).json()
    assert a["case_id"] == "C-1038"


def test_a_question_about_something_else_is_answered_kindly_and_only_asked_once(client, monkeypatch):
    model = Talks({"found": False, "outside": True, "answer": [], "search": ["rain"]})
    a = with_model(client, monkeypatch, model, SPECIALIST, "Will the police see rain tomorrow?")
    assert a["kind"] == "talk" and "I can only help with our claims" in text(a) and a["follow"] and a["sources"] == [] and len(model.prompts) == 1
    nothing = Talks()
    assert with_model(client, monkeypatch, nothing, SPECIALIST, "Tell me a joke")["answer"] == a["answer"] and not nothing.prompts
    proved = Talks({"found": True, "outside": True, "answer": [{"text": "K. Verma offered ₹1,80,000.", "from": [1, 2, 3]}]})
    assert with_model(client, monkeypatch, proved, MANAGER, "Tell me about the offer they made", "C-1031")["kind"] == "ai"  # a proved answer always wins
