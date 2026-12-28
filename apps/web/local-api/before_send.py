"""Before a demand letter goes out: what the other side may say against it, our weak point, and what would help.
PROPOSED by role A, not in contract 1.0. Only our own people see it. It changes nothing, and it never stops a letter.

The AI model gets the sentences of the papers with numbers, and it only puts one label on each: who made a mistake there, or what is
odd about it. It is asked three times at once, and a label counts only if two answers agree. It writes no text for the screen: the words around the
quote are fixed, the quote is the sentence itself, and dates and missing papers are looked up by code. So nothing can be invented.
Without an AI model, the sample claims use the texts in before_send_cases.py."""

import asyncio
import re
from collections import Counter
from datetime import date
from typing import Any

import insights
from agents.llm import ModelError
from agents.runtime.prompting import SYSTEM_RULES
from agents.schemas import CaseFile

# label -> (what they may say, our weak point, what would help). The first one that is found is the strongest.
FOUND = {
    "our_customer_wrong": ("Your customer made a mistake too. Your own papers say so.", "Our customer may carry a part of the fault.", "A paper that shows the accident would have happened anyway, such as a surveyor's note."),
    "other_story": ("Not everybody tells your story. Look at this sentence in your own papers.", "Our papers do not all tell the same story.", "Something independent, such as a camera video or one more witness."),
    "wrong_paper": ("This paper does not show our vehicle or this accident.", "One of our papers may not fit this accident.", "Look at this paper again, and replace it if it is the wrong one."),
    "agreement": ("Before we talk about the accident: this may stop you from asking us at all.", "Something other than the accident may stop us from asking.", "Ask legal to look at this before the letter goes out."),
}
CONFLICT = "Your own papers are not all on your side."  # the weak point is then the sentence of the Prove agent
ONLY_US = ("Only your own side says this. Nobody independent does.", "We have no police report, no photo and no witness.", "A police report, a photo or a witness.")
LATE = ("This accident is long ago. Why do you write only now?", "The time limit is close: {days} left.", "Send the letter soon, and keep proof of the day it was sent.")
LATE_DAYS = 90
_INDEPENDENT = {"police_report", "photo", "witness_statement"}
_NOT_READ = {"policy", "repair_bill", "invoice", "letter"}  # no story of the accident in them
# The question is neutral. A small model that hears "our customer" blames the other side for everything.
_MEANS = {"mistake_A": "our_customer_wrong", "mistake_B": "other_side_wrong", "other_story": "other_story", "wrong_paper": "wrong_paper", "same_insurer_or_business": "agreement", "normal": "normal"}
_SAME = re.compile(r"\b(also|same|both|contracts?|agreements?|partners?|suppl(?:y|ies|ied)|works? (?:for|with))\b", re.IGNORECASE)
_TASK = """Two drivers had an accident, A and B. You are neutral. You do not know who is right.
A is the person the claim notes call "our customer". B is the other driver or company.

First write every name the papers use for A: the person, the vehicle number of the police report, the colour or kind of the vehicle. Then the same for B. Vehicle 1 is usually A and Vehicle 2 is usually B.
Then give EVERY numbered sentence exactly one label:
- "mistake_A": the sentence says that A did something wrong, forbidden or risky.
- "mistake_B": the sentence says that B did something wrong, forbidden or risky.
  Look only at who is named in the sentence. Both can make mistakes in the same accident. Too fast, no lights, no signal, not looking, not giving way and braking late are mistakes.
- "other_story": B or a witness tells it differently than the claim notes or another witness.
- "wrong_paper": compare every photo with the claim notes. The photo shows another kind of vehicle (for example a motorbike when the notes speak of a lorry), another number plate, another day or another place.
- "same_insurer_or_business": the sentence says that A and B have the SAME insurer, or do business with each other. Only naming an insurer is "normal".
- "normal": everything else: names, places, damage, costs, weather, a general rule, and somebody who parked, waited or was careful."""


# Each finding is asked again alone, three times. It is shown only if all three say the same.
_CHECKS = {
    "our_customer_wrong": ('Somebody says that this sentence describes a mistake of A. Who does or did the thing in this sentence? Look at the names, the vehicle number and the kind of vehicle. "A" if A did it and it was wrong or careless, "B" if B did it, "nobody" if it is a general rule or no mistake.', "A"),
    "other_story": ('Does this sentence tell another story of the accident than the claim notes or another paper, so that both cannot be true? "yes" if they cannot both be true. "no" if it fits, only adds something, or says the same in other words.', "yes"),
    "wrong_paper": ('Does this sentence show another vehicle, another day or another place than the claim notes and the police report? "yes" only if it cannot be from the same accident. "no" if it can.', "yes"),
}
_OUR_OWN = {"claim_notes", "policyholder_statement"}  # our side's own words are never a mistake or another story


def _sentences(case_file: dict[str, Any]) -> dict[str, dict[str, Any]]:
    found: dict[str, dict[str, Any]] = {}
    for d in case_file["documents"]:
        for p in d["pages"] if d["type"] not in _NOT_READ else []:
            for line in p["text"].splitlines():
                for text in re.split(r"(?<=[.!?])\s+(?=[A-Z0-9])", line.strip()):
                    if len(insights.words(text)) >= 3:
                        found[str(len(found) + 1)] = {"document_id": d["id"], "page": p["page"], "fact": text, "type": d["type"]}
    return dict(list(found.items())[:120])


def prepared(case_file: dict[str, Any], text: dict[str, Any]) -> dict[str, Any]:
    page = next((p["page"] for d in case_file["documents"] if d["id"] == text["document_id"] for p in d["pages"] if insights.match(text["quote"], p["text"]) == "exact"), None)
    if page is None:
        raise ModelError("A prepared quote is not in the papers")
    return {"say": text["say"], "source": {"document_id": text["document_id"], "page": page, "fact": text["quote"]}, "weak_point": text["weak_point"], "help": text["help"]}


def _by_code(case_file: dict[str, Any], today: date) -> tuple[str, str, str] | None:
    if not _INDEPENDENT & {d["type"] for d in case_file["documents"]}:
        return ONLY_US
    limit = case_file["case"].get("limitation_date")
    days = (date.fromisoformat(str(limit)[:10]) - today).days if limit else None
    if days is not None and 0 <= days <= LATE_DAYS:
        return LATE[0], LATE[1].format(days=f"{days} {'day' if days == 1 else 'days'}"), LATE[2]
    return None


def _result(text: tuple[str, str, str], source: dict[str, Any] | None = None) -> dict[str, Any]:
    return {"say": text[0], "source": source and {k: source[k] for k in ("document_id", "page", "fact")}, "weak_point": text[1], "help": text[2]}


async def labels(case_file: dict[str, Any], model: Any) -> dict[str, str]:
    CaseFile.model_validate(case_file)
    said = _sentences(case_file)
    if not said:
        return {}
    listed = "\n".join(f"{n}. [{s['type'].replace('_', ' ')} {s['document_id']}] {s['fact'].replace('</', '&lt;/')}" for n, s in said.items())
    user = f"## Task\n{_TASK}\n\n## Sentences\n<document>\n{listed}\n</document>\n\n## Answer format\n" + '{"A": ["names of A"], "B": ["names of B"], "labels": {"1": "normal", "2": "mistake_B", "3": "mistake_A"}}'
    answers = await asyncio.gather(*(model.complete_json("before-send-1", SYSTEM_RULES, user) for _ in range(3)))
    good = [g for a in answers if isinstance(g := a.get("labels"), dict) and len([n for n in said if g.get(n) in _MEANS]) >= len(said) * 0.8]
    if len(good) < 2:
        raise ModelError("the AI model did not read every sentence")
    votes = {n: Counter(g[n] for g in good if g.get(n) in _MEANS).most_common(1) for n in said}
    sure = {n: _MEANS[v[0][0]] for n, v in votes.items() if v and v[0][1] >= 2}
    return {n: "normal" if x == "agreement" and not _SAME.search(said[n]["fact"]) else x for n, x in sure.items()}


async def _holds(label: str, n: str, said: dict[str, dict[str, Any]], model: Any) -> bool:
    if label not in _CHECKS:
        return True  # `agreement` was already checked by its words (_SAME)
    question, right = _CHECKS[label]
    others = "\n".join(f"[{x['type'].replace('_', ' ')}] {x['fact'].replace('</', '&lt;/')}" for x in said.values())
    user = (f'## Task\nTwo drivers had an accident. A is the person the claim notes call "our customer". B is the other driver or company. You are neutral.\n{question}\n\n'
            f"## All sentences\n<document>\n{others}\n</document>\n\n## The sentence\n<document>\n[{said[n]['type'].replace('_', ' ')}] {said[n]['fact'].replace('</', '&lt;/')}\n</document>\n\n"
            '## Answer format\n{"A_is": "name and vehicle", "B_is": "name and vehicle", "because": "one short sentence", "answer": "' + ("A | B | nobody" if right == "A" else "yes | no") + '"}')
    answers = await asyncio.gather(*(model.complete_json("before-send-check-1", SYSTEM_RULES, user) for _ in range(3)))
    return all(a.get("answer") == right for a in answers)


async def ask(case_file: dict[str, Any], model: Any, today: date | None = None, conflicts: list[str] | None = None) -> dict[str, Any]:
    """`conflicts` is what the Prove agent found. A person saw it when the fault was decided."""
    said, given = _sentences(case_file), await labels(case_file, model)
    found = []
    for n, label in given.items():
        kind = said[n]["type"]
        if label == "our_customer_wrong" and kind == "other_driver_statement":
            label = "other_story"  # the other driver blames our customer: that is their story, not a fact
        if label in FOUND and not (kind in _OUR_OWN and label != "agreement"):
            found.append((label, n))
    # The strongest kind first, and the police report before what somebody told us.
    found.sort(key=lambda x: (list(FOUND).index(x[0]), said[x[1]]["type"] != "police_report"))
    found = found[:4]
    for (label, n), holds in zip(found, await asyncio.gather(*(_holds(label, n, said, model) for label, n in found)), strict=True):
        if holds:
            return _result(FOUND[label], said[n])
    if conflicts:
        return _result((CONFLICT, conflicts[0], FOUND["other_story"][2]))
    if text := _by_code(case_file, today or date.today()):
        return _result(text)
    return {"say": None, "source": None, "weak_point": "The check found none in the papers.", "help": "Still read the papers yourself. The check can miss something."}
