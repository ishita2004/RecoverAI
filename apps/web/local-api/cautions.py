"""Special situations that a person must settle, found by fixed checks. PROPOSED by role A, not in contract 1.0.

The AI is not asked here. Each check looks for plain signs in the documents and says who should act:
  same_insurer   both sides seem to be insured with us, so we would claim from ourselves -> legal
  not_covered    a policy was not active on the day of the accident -> legal
  injury         someone was hurt, but this app recovers vehicle damage only -> legal
  no_proof       only statements, nothing independent such as a police report or a photo -> specialist
  papers_differ  a vehicle number or the accident date does not match between papers -> specialist
  copied_paper   the same file was added twice, or was already used in another case -> specialist
  waiver         a paper may give up our right to recover (waiver, knock-for-knock, release) -> legal
They can miss something or be wrong. They never decide: they only ask a person to look.
The team still has to agree on these rules, and legal must confirm the wording."""

import re
from datetime import date
from typing import Any

INDEPENDENT = ("police", "witness", "photo", "video", "cctv", "dashcam", "camera", "survey")
SAME_INSURER = "Both sides seem to be insured with our company, so we would be asking ourselves for the money. Legal must decide if we may go on."
MONTHS = {m: i for i, m in enumerate("jan feb mar apr may jun jul aug sep oct nov dec".split(), start=1)}

_INJURY = re.compile(r"\b(injur(?:y|ies|ed)|hospitali[sz]ed|(?:taken|admitted|treated)\s+(?:to|in|at)\s+(?:the\s+|a\s+)?hospital|fractures?|fractured|wounded|medical treatment)\b", re.I)
_SAME = re.compile(r"\b(?:also|both)\b[^.\n]{0,50}\binsured (?:with|by) (?:us|our company|the same)\b|\bsame insurance company\b|\bsame insurer\b", re.I)
_NOT_BEFORE = re.compile(r"\b(?:no|not|nobody|none|without|never|neither|nor)\b(?:\W+\w+){0,3}\W*$", re.I)
_NOT_AFTER = re.compile(r"^\W*(?:none|nil|no)\b", re.I)
_VEHICLE = re.compile(r"\b[A-Z]{2}[ -]?\d{1,2}[ -]?[A-Z]{1,3}[ -]?\d{4}\b")
_DATE = r"(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/.-]\d{1,2}[/.-]\d{4}|\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9}\.?,?\s+\d{4}|[A-Za-z]{3,9}\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4})"
_PERIOD = re.compile(rf"\b(?:period|valid|cover(?:ed|age)?|insured|effective|in force|from)\b[^\d\n]{{0,40}}?({_DATE})[^\d]{{0,30}}?(?:\bto\b|\buntil\b|\btill\b|\bend\w*|\bexpir\w*|[-–])[^\d]{{0,20}}?({_DATE})", re.I)
_OURS = re.compile(r"^\W*(?:our )?insurer\s*:\s*(.+)$", re.I | re.M)
_THEIRS = re.compile(r"^\W*(?:third[ -]party|other (?:side|driver|party)(?:'s)?|vehicle (?:b|2)) insurer\s*:\s*(.+)$", re.I | re.M)
_WAIVER = re.compile(r"\bwaiv(?:er|ers|e|es|ed|ing)\b|\bknock[ -]for[ -]knock\b|\b(?:will|shall|may|can)\s?not\s+(?:seek\s+to\s+)?(?:recover|subrogate|claim)\s+(?:\w+\s+){0,3}?(?:from|against)\b"
                     r"|\breleas(?:e|es|ed)\b[^.\n]{0,60}\bfrom\s+(?:all|any)\b[^.\n]{0,30}\b(?:liabilit|claim)", re.I)
_OUR_RIGHT = re.compile(r"\brecover|\bsubrogat|\brights?\b|\bclaims?\s+against\b", re.I)  # a waived deductible or fee is something else


def is_policy(kind: str) -> bool:
    return kind == "policy" or kind.endswith("_policy")


def _name(text: str) -> str:
    """The same company in the same form: 'Kestrel General Insurance Ltd.' and 'KESTREL GENERAL INSURANCE LTD' are equal."""
    text = re.sub(r"\(.*?\)", " ", text.lower())
    return " ".join(w for w in re.findall(r"\w+", text) if w not in ("ltd", "limited", "co", "company", "pvt", "private"))


def _lines(case_file: dict[str, Any], wanted: re.Pattern, kinds: Any) -> list[dict[str, Any]]:
    """Every line with a wanted word that is not denied: 'No one was injured' and 'Injuries: None' do not count."""
    found = []
    for d in case_file["documents"]:
        if not kinds(d["type"]):
            continue
        for p in d["pages"]:
            for line in p["text"].splitlines():
                if any(not _NOT_BEFORE.search(line[:m.start()]) and not _NOT_AFTER.match(line[m.end():]) for m in wanted.finditer(line)):
                    found.append({"document_id": d["id"], "page": p["page"], "fact": line.strip()})
    return found


def _values(case_file: dict[str, Any], pattern: re.Pattern, kinds: Any) -> list[str]:
    return [m.strip() for d in case_file["documents"] if kinds(d["type"]) for p in d["pages"] for m in pattern.findall(p["text"])]


def their_insurer(case_file: dict[str, Any]) -> str | None:
    """The other side's insurer, if exactly one is written in the documents as 'Third party insurer: ...'."""
    names = {_name(v): v for v in _values(case_file, _THEIRS, lambda kind: True)}
    names.pop("", None)
    return next(iter(names.values())) if len(names) == 1 and not re.match(r"(not |un)known|none", next(iter(names)), re.I) else None


def dates_in(text: str) -> set[date]:
    """Dates written as 2026-03-14, 14/03/2026, 14 March 2026 or March 14, 2026. Day first, as in India."""
    found: list[tuple[str, int, str]] = [(y, int(m), d) for y, m, d in re.findall(r"\b(\d{4})-(\d{1,2})-(\d{1,2})\b", text)]
    found += [(y, int(m), d) for d, m, y in re.findall(r"\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b", text)]
    name = r"(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?"
    found += [(y, MONTHS[m.lower()], d) for d, m, y in re.findall(rf"\b(\d{{1,2}})(?:st|nd|rd|th)?\s+{name},?\s+(\d{{4}})\b", text, re.I)]
    found += [(y, MONTHS[m.lower()], d) for m, d, y in re.findall(rf"\b{name}\s+(\d{{1,2}})(?:st|nd|rd|th)?,?\s+(\d{{4}})\b", text, re.I)]
    days = set()
    for y, m, d in found:
        try:
            days.add(date(int(y), m, int(d)))
        except ValueError:  # not a real date
            pass
    return days


def _same_insurer(case_file: dict[str, Any], details: dict[str, Any]) -> tuple[bool, list[dict[str, Any]]]:
    said = _lines(case_file, _SAME, lambda kind: not is_policy(kind))
    ours = {_name(v) for v in _values(case_file, _OURS, lambda kind: kind == "policy")} - {""}
    theirs = {_name(p["insurer"]) for p in case_file["parties"] if p["role"] == "third_party" and p["insurer"]}
    theirs |= {_name(v) for v in _values(case_file, _THEIRS, lambda kind: True)}
    return bool(details.get("same_company") or said or ours & theirs), said


def _not_active(case_file: dict[str, Any]) -> list[tuple[str, dict[str, Any]]]:
    """Policies that name a period, but not one with the day of the accident in it. A policy without a period is not judged."""
    loss, found = date.fromisoformat(case_file["claim"]["loss_date"]), []
    for d in (d for d in case_file["documents"] if is_policy(d["type"])):
        periods = [(p["page"], m) for p in d["pages"] for m in _PERIOD.finditer(p["text"])]
        read = [(page, m, dates_in(m[1]), dates_in(m[2])) for page, m in periods]
        read = [(page, m, min(start), min(end)) for page, m, start, end in read if start and end]
        if read and not any(start <= loss <= end for _, _, start, end in read):
            page, m, start, end = read[0]
            whose = "Our customer's policy" if d["type"] == "policy" else "The other side's policy"
            found.append((f"{whose} ({d['id']}) was active from {start} to {end}. The accident was on {loss}.",
                          {"document_id": d["id"], "page": page, "fact": m[1]}))
    return found


def _papers_that_differ(case_file: dict[str, Any]) -> list[tuple[str, list[dict[str, Any]]]]:
    police = [p["text"] for d in case_file["documents"] if d["type"] == "police_report" for p in d["pages"]]
    found: list[tuple[str, list[dict[str, Any]]]] = []
    plain = lambda number: re.sub(r"[ -]", "", number)  # noqa: E731
    known = {plain(n) for text in police for n in _VEHICLE.findall(text)}
    for d in case_file["documents"] if known else []:
        for p in d["pages"] if d["type"] != "police_report" else []:
            for number in dict.fromkeys(_VEHICLE.findall(p["text"])):
                if plain(number) not in known:
                    found.append((f"The vehicle number {number} in {d['id']} is not in the police report.", [{"document_id": d["id"], "page": p["page"], "fact": number}]))
    days = dates_in("\n".join(police))
    loss = case_file["claim"]["loss_date"]
    if days and date.fromisoformat(loss) not in days:
        found.append((f"The accident date on the claim, {loss}, is not in the police report.", []))
    return found


def _copies(case_file: dict[str, Any], others: list[dict[str, Any]]) -> list[str]:
    """A policy text is often the same, and so is a short letter such as "We do not agree", so both are left out. Only the newer case is told, because its paper came second."""
    same = lambda d: (d.get("checksum"), " ".join(p["text"] for p in d["pages"]))  # noqa: E731
    number = lambda document_id: int(document_id.split("-")[1])  # noqa: E731
    elsewhere: dict[Any, tuple[str, str]] = {}
    for f in others:
        for d in f["documents"] if f["case"]["id"] != case_file["case"]["id"] else []:
            elsewhere.setdefault(same(d), (d["id"], f["case"]["id"]))
    seen: dict[Any, str] = {}
    said = []
    for d in (d for d in case_file["documents"] if not is_policy(d["type"]) and d["type"] != "letter"):
        other = elsewhere.get(same(d))
        if same(d) in seen:
            said.append(f"{d['id']} is the same file as {seen[same(d)]}.")
        elif other and number(other[0]) < number(d["id"]):
            said.append(f"{d['id']} is the same file as {other[0]} in case {other[1]}.")
        seen.setdefault(same(d), d["id"])
    return said


def _waivers(case_file: dict[str, Any]) -> list[dict[str, Any]]:
    """Lines that may give up our right to recover. "There is no waiver" and "must not waive" do not count."""
    found = []
    for s in _lines(case_file, _WAIVER, lambda kind: kind != "letter"):
        text = next(p["text"] for d in case_file["documents"] if d["id"] == s["document_id"] for p in d["pages"] if p["page"] == s["page"])
        lines = [x.strip() for x in text.splitlines()]
        at, near = lines.index(s["fact"]), s["fact"]
        if at and not lines[at - 1].endswith((".", ":")):  # a sentence can run over the end of a line
            near = f"{lines[at - 1]} {near}"
        if at + 1 < len(lines) and not s["fact"].endswith("."):
            near = f"{near} {lines[at + 1]}"
        if re.search(r"waiv", s["fact"], re.I) is None or _OUR_RIGHT.search(near):
            found.append(s)
    return found


def find(case_file: dict[str, Any], details: dict[str, Any], others: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """`details` is what the person typed on the new claim. `others` are all case files, to find papers used twice."""
    if not case_file["documents"]:
        return []
    found: list[dict[str, Any]] = []

    def add(key: str, title: str, text: str, action: str, who: str, sources: list[dict[str, Any]] | None = None) -> None:
        found.append({"key": key, "title": title, "text": text, "action": action, "who": who, "sources": (sources or [])[:3]})

    same, said = _same_insurer(case_file, details)
    if same:
        add("same_insurer", "Both sides may be our customers", "If we insure the other side too, we would be asking ourselves for the money.",
            "Check the other side's policy. If it covers damage to others, there is nothing to recover from outside. If it does not, ask legal before going on.", "legal", said)
    if inactive := _not_active(case_file):
        add("not_covered", "A policy was not active that day", " ".join(text for text, _ in inactive),
            "Check the dates with the insurer. If it is our policy, legal must say if we may recover. If it is theirs, ask the driver or the owner instead of the insurer.", "legal", [s for _, s in inactive])
    if waivers := _waivers(case_file):
        them = next((p["name"] for p in case_file["parties"] if p["role"] == "third_party"), None)
        papers = {s["document_id"] for s in waivers}
        named = them and any(them.lower() in " ".join(p["text"].split()).lower() for d in case_file["documents"] if d["id"] in papers for p in d["pages"])
        add("waiver", "We may have given up the right to recover", f"{' and '.join(sorted(papers))} may say that we do not ask some people or companies for the money."
            + (f" {them} is named in it." if named else f" {them} is not named in it." if them else ""),
            "Read the line and check if it covers the other side. If it does, stop. If it is not clear, ask legal before you go on.", "legal", waivers)
    hurt = _lines(case_file, _INJURY, lambda kind: not is_policy(kind))
    if details.get("injury") == "yes" or hurt:
        add("injury", "Someone may have been hurt", "This app works out vehicle damage only. Money for an injury is not in the amounts below.",
            "Keep the injury part separate and send it to legal. Go on here with the vehicle damage.", "legal", hurt)
    kinds = [d["type"] for d in case_file["documents"]]
    if not any(word in kind for kind in kinds for word in INDEPENDENT):
        add("no_proof", "Not enough proof yet", "There are only statements and our own papers. Nothing independent shows who caused the accident.",
            "Ask for a police report, photos, camera video or a surveyor's report. If there is none, do not pick a side: agree a shared fault, or stop if it costs too much.", "specialist")
    if differ := _papers_that_differ(case_file):
        add("papers_differ", "The papers do not match", " ".join(text for text, _ in differ[:3]),
            "Compare the originals and ask the sender which one is right.", "specialist", [s for _, sources in differ for s in sources])
    if copies := _copies(case_file, others):
        add("copied_paper", "A paper was used before", " ".join(copies[:3]), "Ask for the original and the date it was made. A photo from another accident proves nothing here.", "specialist")
    return found


def ask_legal(output: dict[str, Any], found: list[dict[str, Any]]) -> dict[str, Any]:
    """The Check agent never lets a case with one insurer on both sides go on by itself: legal decides."""
    if output["status"] == "blocked" or output["proposal"].get("result") != "eligible" or not any(c["key"] == "same_insurer" for c in found):
        return output
    return {**output, "status": "needs_review", "proposal": {**output["proposal"], "result": "unclear"}, "conflicts": [*output["conflicts"], SAME_INSURER]}


SERIOUS = ("same_insurer", "not_covered", "waiver")  # going on may be wrong, so the history must say why


def needs_reason(proposal: dict[str, Any] | None, found: list[dict[str, Any]], settled: bool = False) -> bool:
    """A plain approval needs no reason, also when the small checks found something. Only these need one: a paper was changed after the agents
    read it, legal decides if we may recover, or a serious warning is there that legal has not settled yet (`settled`)."""
    if not proposal:
        return False
    keys, kind = {c["key"] for c in found}, proposal["decision_type"]
    if kind == "eligibility_unclear":
        return True
    return kind in ("fault_split", "demand_issue") and "paper_changed" in keys or kind == "fault_split" and not settled and not keys.isdisjoint(SERIOUS)


def legal_settled(proposals: list[dict[str, Any]]) -> bool:
    """A person has already said that we may recover."""
    return any(p["agent"] == "eligibility" and p["status"] == "approved" for p in proposals)
