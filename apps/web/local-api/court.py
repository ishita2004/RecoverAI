"""The courtroom: a lawyer for us and a lawyer for the other side argue about one case, then a judge says who is stronger.
PROPOSED by role A, not in contract 1.0. It is practice before a letter goes out: it changes nothing and decides nothing.

With an AI model, these are four calls: our lawyer, their lawyer, our answer, the judge. Every argument must quote a paper.
A fixed check looks for the quote. If it is not there, the argument is struck out and the judge never hears it.
Without an AI model, the sample claims use the texts in court_cases.py, which go through the same check."""

import json
from typing import Any

import insights
from agents.llm import ModelError
from agents.runtime.money import rupee_amounts_in
from agents.runtime.prompting import SYSTEM_RULES, render_case_summary, render_documents
from agents.schemas import CaseFile

SIDES = {"us", "them", "even"}
_ARGUE = '{"arguments": [{"say": "one or two short, simple sentences", "document_id": "D-1", "page": 1, "quote": "words copied exactly from that page"}]}'
_JUDGE = '{"stronger": "us | them | even", "why": "one short sentence", "weak_point": "the weakest point of our side, one short sentence", "fix": "one paper or step that would help our side"}'
_PLAIN = "Use simple English and short sentences. No amounts of money, no percentages, no law that is not in the papers."


def _turn(case_file: dict[str, Any], side: str, part: str, a: dict[str, Any]) -> dict[str, Any]:
    pages = {(d["id"], p["page"]): p["text"] for d in case_file["documents"] for p in d["pages"]}
    source = {"document_id": str(a.get("document_id", "")), "page": a.get("page"), "fact": str(a.get("quote", "")).strip()}
    say = str(a.get("say", "")).strip()[:600]
    page = pages.get((source["document_id"], source["page"]))
    struck = None
    if not say or page is None:
        struck = "It names a paper that is not in this case."
    elif len(insights.words(source["fact"])) < 3 or insights.match(source["fact"], page) == "missing":
        struck = "The quote is not in that paper."
    elif [m for m in rupee_amounts_in(say) if m not in rupee_amounts_in(page)]:
        struck = "It names an amount that is not in that paper."
    return {"side": side, "part": part, "say": say, "source": source, "struck": struck}


def _judge(answer: dict[str, Any]) -> dict[str, str]:
    said = {k: str(answer.get(k, "")).strip()[:400] for k in ("stronger", "why", "weak_point", "fix")}
    if said["stronger"] not in SIDES or not all(said.values()):
        raise ModelError("The judge gave no clear answer. Please try again")
    return said


def prepared(case_file: dict[str, Any], text: dict[str, Any]) -> dict[str, Any]:
    pages = [(d["id"], p["page"], p["text"]) for d in case_file["documents"] for p in d["pages"]]
    turns = []
    for part, side in (("opening", "us"), ("attack", "them"), ("answer", "us")):
        for say, document, quote in text[part]:
            page = next((n for i, n, t in pages if i == document and insights.match(quote, t) == "exact"), 1)
            turns.append(_turn(case_file, side, part, {"say": say, "document_id": document, "page": page, "quote": quote}))
    return {"turns": turns, "judge": _judge(text["judge"])}


async def argue(case_file: dict[str, Any], model: Any) -> dict[str, Any]:
    papers = CaseFile.model_validate(case_file)
    turns: list[dict[str, Any]] = []

    async def ask(name: str, task: str, answer_format: str) -> dict[str, Any]:
        heard = [{"side": "our lawyer" if t["side"] == "us" else "their lawyer", "say": t["say"], "source": t["source"]} for t in turns if not t["struck"]]
        user = "\n\n".join(["## Task", f"{task} {_PLAIN}", "## Case", render_case_summary(papers), "## Documents", render_documents(papers),
                            "## Said so far", json.dumps(heard, ensure_ascii=False, indent=1), "## Answer format", answer_format])
        return await model.complete_json(f"court-{name}-1", SYSTEM_RULES, user)

    for part, side, most, task in (
        ("opening", "us", 3, "You are the lawyer of our insurance company. Say why the other side caused the accident. Give two or three arguments."),
        ("attack", "them", 3, "You are the lawyer of the other side. Attack our case as hard as the papers honestly allow: gaps, doubts, our customer's own mistakes. Give two or three arguments."),
        ("answer", "us", 1, "You are the lawyer of our insurance company. Answer the strongest attack with one argument.")):
        answer = await ask(part, task, _ARGUE)
        listed = answer.get("arguments")
        turns += [_turn(case_file, side, part, a) for a in (listed if isinstance(listed, list) else [])[:most] if isinstance(a, dict)]
    if not [t for t in turns if not t["struck"]]:
        raise ModelError("No argument had a real source, so there is nothing to judge. Please try again")
    return {"turns": turns, "judge": _judge(await ask("judge", "You are a fair judge. Look only at the papers and at what was said. Say who is stronger now.", _JUDGE))}
