"""The check of a letter before a person approves it, and a plain letter without AI. PROPOSED by role A, not in contract 1.0.

Fixed checks, no AI. Amounts, percentages and words that give something up are found by role C2's own checks, which
the Ask agent already uses on its drafts. Here they also cover what a person types, and the mistakes a model makes in a letter."""

import re
from typing import Any

from agents.negotiation import checks

CLOSING = "Yours faithfully,\nRecovery team"
PLAIN_PROMPT, PLAIN_MODEL = "plain-letter-1", "none, made by fixed rules"

_EMPTY = re.compile(r"\[[^\]\n]*[A-Za-z][^\]\n]*\]|\{\{.*?\}\}")            # [Your Company Name], {{name}}
_OUR_NAME = re.compile(r"\[[^\]\n]*\b(name|company|insurer|signature|team)\b[^\]\n]*\]", re.IGNORECASE)
_CODE = re.compile(r"[ \t]*\(\s*F-\d+(?:(?:\s*,\s*|\s+and\s+)F-\d+)*\s*\)|\bF-\d+\b")
_PAPER = re.compile(r"\bD-\d+\b(?:,?\s*page\s+(\d+))?", re.IGNORECASE)
_NUMBER = re.compile(r"\d+(?:,\d+)*(?:\.\d+)?")
_GREETING = re.compile(r"^\s*(dear|to whom|to\s*:|hello|good (morning|afternoon|day))\b", re.IGNORECASE | re.MULTILINE)  # an address may stand above it
_QUOTED = re.compile(r"“[^”\n]*”|\"[^\"\n]*\"")
_SIGNED = re.compile(r"\b(faithfully|sincerely|regards)\b", re.IGNORECASE)
_ENDING = re.compile(r"\b(faithfully|sincerely|regards|recovery team|thank you\W*$)", re.IGNORECASE)

_FAULT = (r"\s+(?P<driver>(?:driver|customer|insured|client|policyholder)(?:['’]s\s+driver)?)\s+(?:was|is|were)\s+"
          r"(?P<not>(?:not|never|in no way)\s+)?(?:(?:\w+ly)\s+)?(?:at\s+fault|responsible|liable|to\s+blame|negligent)\b")
_OURS, _THEIRS = re.compile(r"\bour" + _FAULT, re.IGNORECASE), re.compile(r"\byour" + _FAULT, re.IGNORECASE)
_OURS_CAUSED = re.compile(r"\bour\s+(?:driver|customer|insured|client|policyholder)\s+(?:has\s+)?caused\s+the\s+(?:accident|collision|crash|damage|loss)\b", re.IGNORECASE)
_WE_DISAGREE = re.compile(r"\bwe\b[^.!?]*\b(?:disagree|do\s+not\s+agree|cannot\s+agree|dispute|deny|reject)\b", re.IGNORECASE)
_THEY_SAY = re.compile(r"\b(?:you|they|your)\b[^.!?]*\b(?:say|state|claim|believe|think|write|wrote|argue|assert\w*|allege|agree|disagree|dispute|deny|letter|reply|view)\b"
                       r"|\b(?:disagree|not\s+agree|dispute|deny|reject|whether|if)\b", re.IGNORECASE)

# Long words with no other English word one letter away, so a hit is always a typing mistake.
WORDS = ("insurance", "accident", "vehicle", "customer", "evidence", "negligence", "faithfully", "sincerely", "document", "statement")
_KNOWN = {*WORDS, *(w + "s" for w in WORDS), "accidental", "custom", "customs", "evident", "evidenced", "negligent", "documented", "insurances"}


def _one_slip(word: str, good: str) -> bool:
    """One letter missing, added, wrong, or two letters the wrong way round."""
    if abs(len(word) - len(good)) > 1 or word == good:
        return False
    i = next((n for n, (a, b) in enumerate(zip(word, good)) if a != b), min(len(word), len(good)))
    a, b = word[i:], good[i:]
    return a[1:] == b or a == b[1:] or a[1:] == b[1:] or (len(a) > 1 and len(b) > 1 and a[0] == b[1] and a[1] == b[0] and a[2:] == b[2:])


def _our_signature(text: str) -> list[str]:
    """Empty spaces for our own name, and everything left empty under the last greeting, such as [Designation]."""
    signed = max((m.end() for m in _SIGNED.finditer(text)), default=len(text))
    return list(dict.fromkeys(m[0] for m in _EMPTY.finditer(text) if _OUR_NAME.fullmatch(m[0]) or (m.start() >= signed and m[0][0] == "[")))


def _spelling(text: str) -> list[tuple[str, str]]:
    found = {}
    for word in re.findall(r"[A-Za-z]{6,}", text):
        low = word.lower()
        good = None if low in _KNOWN else next((g + s for g in WORDS for s in ("", "s") if _one_slip(low, g + s)), None)
        if good:
            found[word] = good.upper() if word.isupper() else good.capitalize() if word[0].isupper() else good
    return list(found.items())


def _minor(words: str) -> int | None:
    number = _NUMBER.search(words)
    if not number:
        return None
    whole, _, part = number[0].replace(",", "").partition(".")
    return int(whole) if words.lower().rstrip().endswith("paise") else int(whole) * 100 + int((part + "00")[:2])


def _sentences(text: str) -> list[str]:
    return [s.strip() for s in re.split(r"(?<=[.!?])\s+|\n+", text) if s.strip()]


def check(text: str, *, kind: str, amount_minor: int, fault_pct: int | None, documents: list[dict[str, Any]], attached: list[str]) -> list[dict[str, Any]]:
    """What is wrong with this letter. `must`: nobody can approve it like this. `look`: a person should read it once more."""
    items: list[dict[str, Any]] = []

    def add(level: str, title: str, help: str, quote: str | None = None, easy: bool = False) -> None:
        item = {"level": level, "title": title, "help": help, "quote": quote, "easy": easy}
        if item not in items:
            items.append(item)

    # Our own side is blamed. This is the worst mistake, so it comes first. Words in quotation marks belong to somebody else.
    for s in _sentences(_QUOTED.sub("“…”", text)):
        ours, theirs = _OURS.search(s), _THEIRS.search(s)
        if ours and ours["not"] and _WE_DISAGREE.search(s[:ours.start()]):
            add("must", "It says the opposite of what we mean", "We disagree that our side was not at fault, so this blames our own customer. Turn it around.", s)
        elif (ours and not ours["not"]) or _OURS_CAUSED.search(s):
            if _THEY_SAY.search(s):
                add("look", "It writes about the fault of our own side", "This is fine if it only repeats what the other side says. Read it once more.", s)
            else:
                add("must", "It blames our own customer", "“Our” and “your” may be mixed up. The other side can use this sentence against us.", s)
        if theirs and theirs["not"] and not _THEY_SAY.search(s):
            add("must", "It says the other side was not at fault", "That is the opposite of what we claim.", s)

    # Money and shares.
    right = checks.format_inr(amount_minor)
    for s in _sentences(text):
        if re.search(r"\byou\s+(?:have\s+)?offer(?:ed)?\b(?:(?!\bwe\b).)*" + re.escape(right), s, re.IGNORECASE):
            add("must", "It says they offered what we ask for", f"{right} is our amount, not their offer.", s)
    amounts = checks.money_in_text(text)
    if not any(_minor(a) == amount_minor for a in amounts):
        add("must", "The amount is missing", f"The letter must ask for {right}.")
    for a in amounts:
        if _minor(a) != amount_minor:
            add("must", "Another amount is in the letter", f"Only {right} may be in it, also when the other side wrote a different one.", a)
    if fault_pct is not None:
        for p in checks.wrong_percentages(text, fault_pct):
            add("must", "Another percentage is in the letter", f"A person approved {fault_pct}% for the other side. Leave out other percentages.", p)
    if kind != "settlement":
        for words in checks.concessions(text):
            add("must", "It gives something up", "A demand or a reply may not accept less. Use an offer of the other side for that, so the right person approves it.", words)

    # Papers.
    pages = {d["id"]: {p["page"] for p in d["pages"]} for d in documents}
    for found in _PAPER.finditer(text):
        paper, page = found[0][:re.match(r"D-\d+", found[0], re.IGNORECASE).end()].upper(), found[1]
        if paper not in pages:
            add("must", "It names a paper we do not have", f"{paper} is not on this case.", found[0])
        elif page and pages[paper] and int(page) not in pages[paper]:
            add("must", "It names a page that does not exist", f"{paper} has no page {page}.", found[0])
        elif paper not in attached:
            add("look", "It names a paper that is not attached", f"{paper} does not go out with this letter.", found[0])

    # Left over from the model.
    ours = _our_signature(text)
    for words in dict.fromkeys(_EMPTY.findall(text)):
        easy = words in ours
        add("must", "A space was never filled in", "Our name goes here, or nothing." if easy else "Write what belongs here, or take it out.", words, easy)
    for words in dict.fromkeys(w.strip() for w in _CODE.findall(text)):
        add("must", "One of our own codes is in it", "The other side does not know this number.", words, True)
    for wrong, good in _spelling(text):
        add("must", "A word is spelled wrong", f"It should be “{good}”.", wrong, True)

    if not _GREETING.search(text[:600]):
        add("look", "There is no greeting", "A formal letter starts with one, such as “Dear Sir or Madam”.", None, True)
    if not _ENDING.search(text[-220:]):
        add("look", "There is no ending", "The other side cannot see who wrote it.", None, True)
    return sorted(items, key=lambda i: i["level"] != "must")


def fixed(text: str) -> str:
    """The same letter with the easy mistakes corrected. What it says about the accident or the money never changes."""
    for wrong, good in _spelling(text):
        text = re.sub(rf"\b{wrong}\b", good, text)
    text = re.sub(r"[ \t]+\n", "\n", _CODE.sub("", text))
    named = "Recovery team" in text
    for words in _our_signature(text):
        text = text.replace(words, "" if named else "Recovery team", 1).replace(words, "")
        named = True
    text = re.sub(r"\n{3,}", "\n\n", text).strip()
    if text and not _GREETING.search(text[:600]):
        text = "Dear Sir or Madam,\n\n" + text
    if text and not _ENDING.search(text[-220:]):
        text += f"\n\n{CLOSING}"
    return text


# ------------------------------------------------------------------ help for the Ask agent, so it answers what the other side really wrote

KNOWN = {"witness_statement": "a witness statement, from a person who saw the accident", "police_report": "the police report", "photo": "a photo", "repair_bill": "the repair bill",
         "policyholder_statement": "the statement of our customer", "claim_notes": "our claim notes"}


HIDDEN = ("a lower amount", "another share")


def without_numbers(question: str) -> str:
    """The model never sees an amount or a share that the other side wrote, so it cannot repeat one. The people see the full letter."""
    return checks._PERCENT.sub(HIDDEN[1], checks._MONEY.sub(HIDDEN[0], question))


def tidy(text: str) -> str:
    """A quotation of hidden words is not what they wrote, so it goes. Also a double full stop after a quotation, and an empty line after the greeting."""
    lines = []
    for line in text.split("\n"):
        if any(h in q for q in _QUOTED.findall(line) for h in HIDDEN):
            if not checks.money_in_text(line) and not _PAPER.search(line):
                continue
            line = _QUOTED.sub(lambda q: q[0].strip("“”\"") if any(h in q[0] for h in HIDDEN) else q[0], line)
        lines.append(line)
    text = re.sub(r"\n{3,}", "\n\n", "\n".join(lines))
    return re.sub(r"\A(\s*Dear [^\n]*,)\n(?=\S)", r"\1\n\n", re.sub(r"([.?!])([”\"])\.", r"\1\2", text)).strip()


def named_papers(text: str, case_file: dict[str, Any]) -> set[str]:
    """Papers of the approved facts that the letter names. They must go with it."""
    used = {f["document_id"] for f in case_file["facts"]}
    return {i for i in re.findall(r"\bD-\d+\b", text) if i in used}


def how_to_answer(case_file: dict[str, Any], sent: list[str]) -> str:
    """Added to role C2's question for a reply. `sent` are our letters so far, oldest first. All rules of C2 stay in force."""
    reply, used = case_file.get("reply_document_id"), {f["document_id"] for f in case_file["facts"]}
    papers = "\n".join(f"- {d['id']}: {KNOWN.get(d['type'], d['type'].replace('_', ' '))}" for d in case_file["documents"] if d["id"] in used)
    before = f"\n\nOur last letter, so you do not send the same words again:\n<document id=\"our-last-letter\" type=\"letter\" page=\"1\">\n{checks._PERCENT.sub('{{fault_pct}}', checks._MONEY.sub('{{amount}}', sent[-1][:2000])).replace('</document', '&lt;/document')}\n</document>" if sent else ""
    return f"""

## How to answer
Answer what they really wrote in {reply}, not a standard case. Start with "Dear Sir or Madam," and in the first sentence say what they told or asked us. If their sentence is short, repeat it word for word in “quotation marks”, so nobody is mixed up. Never put an amount of theirs in the letter. Then choose what fits:
- They agree or say they will pay: begin with "Thank you for agreeing." Then ask them to pay {{{{amount}}}} soon. Two or three short, friendly sentences. Do not argue. Mention only one fact with its source. disputed_points is empty.
- They ask for "the file", "the papers" or "proof" and do not say which one: every paper in the list below is attached. Name each one and use one fact from each.
- They need more time: say that we note it and that a person at our company looks at it. Promise nothing.
- They ask for a paper: say that it is attached and name it, if it is in the list below, and use a fact from it, because that attaches it. If it is not in the list, say that we do not have it. disputed_points is empty.
- They ask a question: answer it from the facts and from the kinds of papers below. A witness statement means that there is a witness. Only if both do not say it, write that our papers do not show it.
- They disagree: answer each of their points, one by one, with the fact that speaks against it. If no fact speaks against a point, say that they gave no proof of it.
- They offer less: write "You offer a lower amount to end this matter." without a number, because {{{{amount}}}} is what WE ask and never what they offer. Do not quote their sentence. Say that this letter is not an acceptance (only write this for an offer), that a person at our company looks at the offer, and that we still ask for {{{{amount}}}}.
"Our customer" is the person we insure. "Your driver" or "your insured" is the other side, who caused the loss. Never mix them up.
Call their letter "your letter". Never cite {reply} in the letter. Every disputed_points item has document_id "{reply}".
Every letter has {{{{amount}}}} in it exactly once, in the sentence where we ask for the money, and at least one fact with its source. Never write a fact id such as F-12, and leave no empty spaces in [brackets]. End with "Yours faithfully," and "Recovery team" on the next line.

Papers that can go with the letter:
{papers}{before}"""


# ------------------------------------------------------------------ a letter without AI

OPENING = {"demand": "We have paid our customer for the damage caused in this accident.",
           "reply": "Thank you for your reply. We have read it, and our position has not changed.",
           "settlement": "Thank you for your offer."}
ASK = {"demand": "We ask you to pay {}.", "reply": "We still ask you to pay {}.", "settlement": "We propose to resolve this claim for {}, subject to a written agreement."}
AMOUNT = {"demand": "recoverable_minor", "reply": "recoverable_minor", "settlement": "settlement_minor"}


def _usable_facts(case_file: dict[str, Any]) -> list[dict[str, Any]]:
    """Approved facts that can stand in a letter as they are: from a paper on this case, and with no amount, share or blame of our side."""
    pages = {d["id"]: {p["page"] for p in d["pages"]} for d in case_file["documents"]}
    keep: dict[str, dict[str, Any]] = {}
    for f in case_file["facts"]:
        words = f["value"].strip()
        bad = checks.money_in_text(words) or checks.wrong_percentages(words, -1) or checks.concessions(words) or _OURS.search(words) or _EMPTY.search(words) or _CODE.search(words)
        if words and not bad and f["document_id"] in pages and (not pages[f["document_id"]] or f["page"] in pages[f["document_id"]]):
            keep.setdefault(words.lower(), f)
    return list(keep.values())


def why_not_plain(case_file: dict[str, Any]) -> str | None:
    """Why no plain letter can be made for this case, or None."""
    if case_file["case"]["third_party_fault_pct"] is None:
        return "The fault split must be approved first."
    if not any(p["role"] == "third_party" for p in case_file["parties"]):
        return "The case does not say who the other side is."
    return None if _usable_facts(case_file) else "No approved fact can be put in a letter yet."


def plain(data: dict[str, Any]) -> dict[str, Any]:
    """A letter in the format of the Ask agent, made only of approved facts in their own words. A person still has to approve it."""
    case_file, kind = data["case_file"], data["task"]
    party = next(p for p in case_file["parties"] if p["role"] == "third_party")
    facts, amount = _usable_facts(case_file), data["rule_results"][AMOUNT[kind]]
    lines = "\n".join(f"- “{f['value'].strip().strip('“”\"')}” ({f['document_id']}, page {f['page']})" for f in facts)
    share = "" if kind == "settlement" else f"Your insured was responsible for {case_file['case']['third_party_fault_pct']}% of the loss. "
    return {"case_id": data["case_id"], "agent": "negotiation", "status": "needs_review", "conflicts": [], "versions": {"prompt": PLAIN_PROMPT, "model": PLAIN_MODEL},
            "proposal": {"kind": kind, "recipient": party["id"], "amount_minor": amount, "currency": "INR", "attachment_ids": sorted({f["document_id"] for f in facts}),
                         "letter_text": f"Dear Sir or Madam,\n\n{OPENING[kind]} Our documents say:\n\n{lines}\n\n{share}{ASK[kind].format(checks.format_inr(amount))}\n\n{CLOSING}"},
            "evidence": [{"document_id": f["document_id"], "page": f["page"], "fact": f["value"]} for f in facts]}


def look(text: str, **facts: Any) -> dict[str, Any]:
    """The check and the corrected text together, for the button in the letter box."""
    better = fixed(text)
    return {"items": check(text, **facts), "fixed": better if better != text else None}
