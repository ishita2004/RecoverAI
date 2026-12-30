"""The order in which Ask RecoverAI works, as a LangGraph graph. The steps themselves are in assistant.py. PROPOSED by role A, not in contract 1.0.

  check_role -> understand -> find -> write -> check -> show
                               ^               |
                               +-- once more --+   when the notes did not answer it, or nothing could be proved

The graph has a memory for each talk, so "Who approved it?" knows which case it is about. The memory holds the last questions and their
cases, never the claims. It belongs to one person, lives only while the app runs, and is forgotten when the person signs out.
What a person may see is worked out again for every question and is never kept in the graph.

A drawing of the graph is in docs/chatbot.md. LangGraph makes it from this file, and a test keeps it up to date."""

import os
import re
import time
from collections import OrderedDict
from dataclasses import dataclass
from typing import Annotated, Any, TypedDict

os.environ["LANGSMITH_TRACING"] = os.environ["LANGCHAIN_TRACING_V2"] = "false"  # questions and claims never go to the makers of LangGraph

from langgraph.checkpoint.memory import InMemorySaver  # noqa: E402
from langgraph.graph import END, START, StateGraph  # noqa: E402
from langgraph.runtime import Runtime  # noqa: E402

import assistant as a  # noqa: E402
from agents.llm import ModelError  # noqa: E402

TRIES, ALL_SECONDS, MOST_TALKS, KEEP = 2, 40.0, 200, 8
_ALL_CASES = re.compile(r"\b(?:all|every|any|other|which|today|my|total|together|overall) (?:\w+ ){0,2}cases?\b|\btoday\b|\btotal\b|\ball together\b|\boverall\b", re.I)


@dataclass
class Person:
    """For this one question only. LangGraph never saves it."""
    user: Any
    world: dict[str, Any]
    model: Any
    cards: list[dict[str, Any]] | None = None


class Turn(TypedDict, total=False):
    question: str
    before: str | None       # the question before, if the page sent it
    open_case: str | None
    started: float
    asked: str               # the question, with the one before when it needs it
    about: list[str]
    only: str | None
    follow: list[str]
    notes: list[dict[str, Any]]
    tries: int
    raw: dict[str, Any]      # what the model wrote
    good: list[Any]
    unproven: list[str]
    problem: str | None
    reply: dict[str, Any] | None
    steps: list[str]
    talk: Annotated[list[dict[str, Any]], lambda old, new: (old + new)[-KEEP:]]  # the memory


def _count(n: int, one: str, many: str) -> str:
    return f"{n} {one if n == 1 else many}"


def _missing(user: Any) -> str:
    where = "the system or the guides" if user.role == "admin" else "the papers, records or guides"
    return f"I did not find this in {where}. Try other words, or choose a question below."


def _has_case(s: Turn, c: Person) -> bool:
    return c.user.role != "admin" and any(x["file"]["case"]["id"] == s["open_case"] for x in c.world["cases"])


def check_role(s: Turn, runtime: Runtime[Person]) -> dict[str, Any]:
    user = runtime.context.user
    fresh = {"started": time.monotonic(), "notes": [], "tries": 0, "raw": {}, "good": [], "unproven": [], "problem": None, "about": [], "only": None, "follow": [], "asked": s["question"]}
    if kind := a.chat(s["question"]):  # hello and thanks need no search
        return fresh | {"reply": a.chat_back(kind, user, _has_case(s, runtime.context)), "steps": []}
    return fresh | {"reply": a.refuse(user, s["question"], runtime.context.world["users"]), "steps": [f"Checked what your role may see: {user.role}"]}


def understand(s: Turn, runtime: Runtime[Person]) -> dict[str, Any]:
    """Which case, and which kind of question. The buttons are answered here, from the records and without AI."""
    c, question, users = runtime.context, s["question"], runtime.context.world["users"]
    user, fixed = c.user, a.FIXED.get(a.plain(question))
    talk = [t for t in s.get("talk", []) if t["open_case"] == s["open_case"]]  # on another page it is a new subject
    last = talk[-1] if talk else None
    before = (s["before"] if s["before"] and not a.chat(s["before"]) else None) or (last["question"] if last else None)
    about, wrong = a.scope(question, before, s["open_case"], c.world["cases"]) if user.role != "admin" else ([], None)
    named = bool(a.scope(question, None, None, c.world["cases"])[0])
    if talk and not (wrong or named or fixed or a.general(question) or _ALL_CASES.search(question)):  # the case they talked about just before
        there = {x["file"]["case"]["id"] for x in c.world["cases"]}
        about = next(([i for i in t["about"] if i in there] for t in reversed(talk[-3:]) if t["about"]), about)
    follow = [q for q in a.buttons(user, bool(about)) if a.plain(q) != a.plain(question)][:3]
    only = about[0] if len(about) == 1 else None
    out = {"about": about, "only": only, "follow": follow, "steps": [*s["steps"], f"The question is about {', '.join(about[:3])}" if about else "The question is about the rules" if a.general(question) else "The question is not about one case"]}
    if wrong:
        return out | {"reply": a.reply("not_found", [(f"There is no case {wrong}.", [])], follow)}
    if hidden := a.elsewhere(question, user.role):
        return out | {"reply": a.reply("refused", [(f"This is in the {hidden.title}, which is not part of your role. These people can help.", [])], follow, ask=a.who(users, *(r for r in hidden.roles if r != "compliance")))}
    c.cards = a.cards(user, c.world)
    if only and a.wants_overview(question):
        case = next(x for x in c.world["cases"] if x["file"]["case"]["id"] == only)
        return out | {"steps": [*out["steps"], "Put the overview together from the records, without AI"], "reply": a.reply("records", a.overview(case, c.cards, user.role), follow, case_id=only)}
    if not about and a.wants_overview(question):  # no case is named: what waits today, or how the system is doing
        got = _from_records(("broken", "system") if user.role == "admin" else ("today", "total"), about, only, follow, c.cards)
        return out | {"reply": got | ({} if user.role == "admin" else {"note": "For one case, write its number, for example “overview of C-1038”."})}
    if fixed:
        return out | {"reply": _from_records(("missing_list",) if fixed == ("missing",) and not about else fixed, about, only, follow, c.cards)}
    short = before and (a._SHORT.search(question) or len(a.terms(question)) < 2)
    return out | {"asked": f"{before} {question}" if short else question}


def _from_records(topics: tuple[str, ...], about: list[str], only: str | None, follow: list[str], cards: list[dict[str, Any]]) -> dict[str, Any]:
    found = [c for t in topics for c in cards if c["topic"] == t and (not about or c["case_id"] in about or t in ("today", "total", "seal"))]
    rows = list({c["text"]: c for c in found}.values())
    if not rows:
        return a.reply("records", [(a._NONE.get(topics[0], "There is nothing about this yet."), [])], follow, case_id=only)
    most = 8 if topics[0] in ("today", "decision", "evidence", "system", "people", "missing_list") else 5
    note = None if len(rows) <= most else f"I show {most} of {len(rows)}." + ("" if about or topics[0] in ("broken", "system", "people") else " Open a case and ask again to see the rest.")
    return a.reply("records", [(c["text"], [c]) for c in rows[:most]], follow, note, case_id=only)


def find(s: Turn, runtime: Runtime[Person]) -> dict[str, Any]:
    """The notes that fit best. The second time it looks with the words that the model asked for."""
    c, about = runtime.context, s["about"]
    # With a case in mind, other cases stay out. Cards without a case (rules, guides, agents) can always help.
    pool = [x for x in c.cards or [] if not about or x["case_id"] in about or (x["case_id"] is None and x["topic"] not in ("today", "total"))]
    if s["tries"] == 0:
        notes = a.look_up(s["asked"], pool, c.user.role)
        if len(about) == 1 and not a.general(s["question"]):
            notes = a.from_papers(s["asked"], pool) or notes
        return {"notes": notes, "steps": [*s["steps"], f"Found {_count(len(notes), 'note that fits', 'notes that fit')}"]}
    if s["unproven"]:
        return {"steps": [*s["steps"], "Asked the AI to stay closer to the notes"]}
    seen = {n["text"] for n in s["notes"]}
    new = [n for n in a.look_up(" ".join(_words(s["raw"])), pool, c.user.role) if n["text"] not in seen]
    return {"notes": [*new[:12], *s["notes"][:4]] if new else s["notes"], "tries": s["tries"] if new else TRIES, "steps": [*s["steps"], f"Looked again with other words and found {_count(len(new), 'more note', 'more notes')}"]}


def _words(raw: dict[str, Any]) -> list[str]:
    given = raw.get("search")
    return [w.strip() for w in given[:5] if isinstance(w, str) and re.fullmatch(r"\s*[\w' -]{3,30}\s*", w)] if isinstance(given, list) else []


async def write(s: Turn, runtime: Runtime[Person]) -> dict[str, Any]:
    c, left = runtime.context, ALL_SECONDS - (time.monotonic() - s["started"])
    more = {"tries": s["tries"] + 1, "raw": {}, "problem": None}
    try:
        return more | {"raw": await a.ask_model(s["question"], s["asked"] if s["asked"] != s["question"] else None, s["notes"], c.user, c.model, min(a.WAIT_SECONDS, left), s["unproven"])}
    except (ModelError, TimeoutError) as e:
        return more | {"tries": TRIES, "problem": f"The AI model did not answer, so I show the records instead. {str(e)[:160]}".strip()}


def check(s: Turn) -> dict[str, Any]:
    """Every sentence must stand on its notes. The rest is taken out."""
    if s["problem"]:
        return {"good": [], "unproven": [], "steps": [*s["steps"], "The AI model did not answer"]}
    rows = s["raw"].get("answer") if isinstance(s["raw"].get("answer"), list) else []
    good = [[" ".join(r["text"].split()), ids] for r in rows[:5] if (ids := a.believe(r, s["notes"]))]
    bad = [str(r.get("text"))[:300] if isinstance(r, dict) else str(r)[:300] for r in rows[:5] if not a.believe(r, s["notes"])]
    said = f"The AI wrote {_count(len(rows[:5]), 'sentence', 'sentences')}, and {len(good)} could be proved" if rows else "The AI said that the notes do not answer it"
    return {"good": good, "unproven": [] if good else bad, "steps": [*s["steps"], said]}


def show(s: Turn, runtime: Runtime[Person]) -> dict[str, Any]:
    c, notes, follow, only = runtime.context, s["notes"], s["follow"], s["only"]
    if s["good"]:
        used = [notes[i] for _, ids in s["good"] for i in ids]
        note = a.INVENTED if any(n["topic"] in ("past", "usual") for n in used) else None
        return {"reply": a.reply("ai", [(text, [notes[i] for i in ids]) for text, ids in s["good"]], follow, note, case_id=only)}
    if s["raw"].get("outside") is True and not s["unproven"]:
        return {"reply": a.outside(c.user, _has_case(s, c)), "steps": [*s["steps"], "The question is not about our work"]}
    if not notes:
        return {"reply": a.outside(c.user, _has_case(s, c))}
    if c.model and not s["problem"] and not s["unproven"]:
        close = [n for n in notes if len(n["text"].split()) > 5][:2] if s["about"] or a.general(s["question"]) else []
        return {"reply": a.reply("not_found", [(_missing(c.user), []), *((n["text"], [n]) for n in close)], follow, "The lines below the answer are the closest I found." if close else None, case_id=only)}
    problem = s["problem"] or ("I could not prove the answer of the AI, so I show the records instead." if c.model else "No AI model is connected, so I show the records that fit best.")
    rows = notes[:1] if notes[0]["topic"] == "guide" else notes[:3]  # a part of a guide is a whole answer already
    return {"reply": a.reply("records", [(n["text"], [n]) for n in rows], follow, problem, case_id=only)}


def remember(s: Turn) -> dict[str, Any]:
    """Only the question and its cases stay in the memory. The notes do not."""
    talk = [] if s["reply"]["kind"] in ("refused", "talk") else [{"question": s["question"], "open_case": s["open_case"], "about": s["about"]}]
    return {"talk": talk, "reply": {**s["reply"], "steps": s["steps"]}, "notes": [], "raw": {}, "good": [], "unproven": []}


# ------------------------------------------------------------------ the graph


def _answered(s: Turn) -> str:
    return "remember" if s["reply"] else "go on"


def _can_write(s: Turn, runtime: Runtime[Person]) -> str:
    return "write" if s["notes"] and runtime.context.model and s["tries"] < TRIES else "show"


def _again(s: Turn) -> str:
    """One more try, if there is something new to try and enough time."""
    if s["good"] or s["raw"].get("outside") is True or s["tries"] >= TRIES or time.monotonic() - s["started"] > ALL_SECONDS / 2:
        return "show"
    return "find" if s["unproven"] or _words(s["raw"]) else "show"


def _build() -> StateGraph:
    g = StateGraph(Turn, context_schema=Person)
    for step in (check_role, understand, find, write, check, show, remember):
        g.add_node(step.__name__, step)
    g.add_edge(START, "check_role")
    g.add_conditional_edges("check_role", _answered, {"remember": "remember", "go on": "understand"})
    g.add_conditional_edges("understand", _answered, {"remember": "remember", "go on": "find"})
    g.add_conditional_edges("find", _can_write, ["write", "show"])
    g.add_edge("write", "check")
    g.add_conditional_edges("check", _again, ["find", "show"])
    g.add_edge("show", "remember")
    g.add_edge("remember", END)
    return g


MEMORY = InMemorySaver()
WITH_MEMORY, WITHOUT = _build().compile(checkpointer=MEMORY), _build().compile()
_talks: OrderedDict[str, None] = OrderedDict()


def forget(user_id: str) -> None:
    for talk in [t for t in _talks if t.startswith(f"{user_id}|")]:
        del _talks[talk]
        MEMORY.delete_thread(talk)


async def answer(user: Any, question: str, before: str | None, open_case: str | None, world: dict[str, Any], model: Any, talk: str | None = None) -> dict[str, Any]:
    start, person = {"question": a.without_hello(question), "before": before, "open_case": open_case}, Person(user, world, model)
    if not talk:
        return (await WITHOUT.ainvoke(start, context=person))["reply"]
    key = f"{user.id}|{talk}"  # nobody can read on in the talk of somebody else
    _talks[key] = None
    _talks.move_to_end(key)
    while len(_talks) > MOST_TALKS:
        MEMORY.delete_thread(_talks.popitem(last=False)[0])
    return (await WITH_MEMORY.ainvoke(start, {"configurable": {"thread_id": key}}, context=person, durability="exit"))["reply"]
