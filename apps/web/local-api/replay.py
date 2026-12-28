"""Turns the words of the papers into a moving drawing of the accident. PROPOSED by role A, not in contract 1.0.

Fixed checks, no AI: they look for a known kind of accident and pick one sentence for each moment. The web app draws it.
If the papers do not say enough, or it is not clear who caused it, there is no drawing. If two papers tell it differently, both versions are given.
It is not to scale, never evidence, and nothing here is used for the fault share."""

import re
from typing import Any

PAPERS = (("police",), ("witness", "cctv", "video", "camera"), ("statement",), ("claim_notes", "notes"), ("photo",))  # the most trusted first
KINDS = tuple((kind, re.compile(pattern, re.I)) for kind, pattern in (
    ("falling_load", r"\b(bricks|stones|load|goods|boxes|sand|pipes)\b.{0,40}\b(fell|falling|sliding|slid|not tied)\b"),
    ("roll_back", r"\brolled back"),
    ("roundabout", r"\broundabout\b"),
    ("u_turn", r"\b(made|making|took|taking) an? u-?\s?turn\b"),
    ("lane_change", r"\bchang(?:ed|ing) (?:the )?lanes?\b"),
    ("rear_end", r"\bfrom behind\b|\brear[- ]end(?:ed)?\b|\binto the back of\b"),
    ("reversing", r"\brevers(?:ed|ing)\b"),
    ("side_road", r"\bside road\b|\b(?:give|giving) way\b|\bstop (?:sign|line)\b|\bwithout stopping\b|\b(?:came|drove) out of\b|\bentered the (?:junction|main road)\b"),
    ("scrape", r"\bscraped?\b|\btoo close to the parked\b"),
    ("front", r"\bhit the parked\b|\bhit the front\b")))
_SIDE = re.compile(r"\b(left|right)(?: \w+)? (?:sides?|doors?|mirror|wing)\b|\bfront (left|right) (?:doors?|side|wing)\b|\b(driver)'s door\b", re.I)
_VEHICLE = re.compile(r"\b(forklift|minibus|bus|truck|lorry|van|cab|taxi|tractor)\b(?! (?:stop|passenger|station|stand|service))", re.I)
_DRAWN_AS = {"lorry": "truck", "taxi": "cab", "tractor": "truck"}
_STILL = re.compile(r"\b(?:parked|standing still|was waiting|was standing)\b", re.I)
_PLACE = re.compile(r"^\W*place(?: of (?:the )?(?:incident|accident))?\s*:\s*([^.\n]+)", re.I | re.M)
_NOT_A_MOMENT = re.compile(r"^\W*(?:place|date|vehicle \w+ ?(?:\w+ )?:|vehicle \w (?:owner|driver|insurer|policy|registration|licence))|\(demo\)|\binsured with\b|\bmust\b|\bphoto log\b|\bdid not see\b|^\W*[\w /()-]{2,40}\s+:|\bfictitious\b", re.I)
_MOMENTS = (  # name, place on the time line in percent, words. The first one always gets the main sentence.
    ("cause", 42, re.compile(r"\b(?:failed|without|did not|too tightly|too early|too close|handbrake|revers\w+|chang\w+ (?:the )?lanes?|u-?\s?turn|entered|came out|rolled|not tied|late|stopped, not)\b", re.I)),
    ("hit", 70, re.compile(r"\b(?:hit|struck|scraped?|crushed|pushed|fell|collided|touched|could not avoid)\b", re.I)),
    ("after", 93, re.compile(r"\b(?:damage|broken|crushed|bent|tyre marks|pushed in|came to rest|scrape on|standing (?:against|across))\b", re.I)),
    ("before", 12, re.compile(r"\b(?:waiting|standing still|parked|driving|travelling|speed|lights off|safe distance|already on|had stopped|carrying|moved to)\b", re.I)))


def _group(kind: str) -> int:
    return next((i for i, names in enumerate(PAPERS) if any(n in kind for n in names)), -1)


def _sentences(case_file: dict[str, Any]) -> list[dict[str, Any]]:
    """`fact` is the exact text on the page, so the document viewer can mark it. `text` is the same on one line."""
    found = []
    for d in case_file["documents"]:
        if (group := _group(d["type"])) < 0:
            continue
        for p in d["pages"]:
            for part in re.split(r"(?<=[a-z0-9\"')][.!?])\s+|\n\s*\n|(?<=:)\s*\n|\n(?=[\w /()]{2,40}:)|\n(?=\W*\d+\. )|\n(?=={3})", p["text"]):
                fact = part.strip()
                if len(fact) >= 12:
                    found.append({"document_id": d["id"], "page": p["page"], "fact": fact, "type": d["type"], "group": group, "text": re.sub(r"^officer's findings: ", "", re.sub(r"\s+", " ", fact), flags=re.I)})
    return sorted(found, key=lambda s: s["group"])


def _source(s: dict[str, Any]) -> dict[str, Any]:
    return {k: s[k] for k in ("document_id", "page", "fact")}


def _our_number(everything: str, other: str | None) -> str:
    """'1' or 'A' is our customer's vehicle, unless the papers name the other side beside it."""
    m = re.search(r"\bvehicle (1|a)\b(.{0,90}?)(?=\bvehicle (?:2|b)\b|$)", everything, re.I | re.S)
    return "2|b" if m and other and other.lower() in m[2].lower() else "1|a"


_FAULT = re.compile(  # clear mistakes only, so "was a little fast" or "braked late" does not count
    r"\b(?:jumped|ran|crossed|ignored)\b[^.]{0,20}\b(?:red|signal|light)\b|\b(?:crossed|drove|went|entered|passed)\b(?:(?!green|vehicle|while)[^.]){0,40}\bred\b"
    r"|\bwithout (?:looking|stopping|giving way|signalling|a signal|slowing)\b|\b(?:failed to|did not) (?:stop|give way|yield|look|slow)\b|\bwrong side\b"
    r"|\brevers(?:ed|ing) (?:into|onto|out)\b|\b(?:was|were) (?:fined|charged|careless|drunk|at fault|responsible)\b"
    r"|(?<!was )(?<!were )(?<!been )(?<!got )\b(?:hit|struck)\b[^.]{0,60}\bfrom behind\b|\binto the back of\b", re.I)


def _named_before(s: dict[str, Any], end: int, ours: str, names: dict[str, str | None]) -> tuple[str, int] | None:
    """("ours" or "theirs", where the name ends) for the one named last before `end`."""
    name = lambda role: rf"|\b{re.escape(names[role])}\b" if names.get(role) else ""  # noqa: E731
    theirs = "1|a" if ours == "2|b" else "2|b"
    us = rf"\b(?:our|the) (?:customer|policyholder)(?:'s (?:own )?\w+)?\b|\bvehicle (?:{ours})\b{name('policyholder')}"
    them = rf"\bvehicle (?:{theirs})\b|\bthe other (?:car|driver|vehicle|side)\b|\b(?:truck|lorry|van|bus|minibus|cab|taxi|tractor|forklift)\b{name('third_party')}"
    me = r"|\b(?:I|my car)\b" if "policyholder" in s["type"] or s["type"] == "statement" else ""
    before = list(re.finditer(rf"(?P<us>{us}{me})|(?P<them>{them})", s["text"][:end], re.I))
    return ("ours" if before[-1]["us"] else "theirs", before[-1].end()) if before else None


def _blamed(sentences: list[dict[str, Any]], ours: str, names: dict[str, str | None]) -> set[str]:
    """Who made a clear mistake: "ours", "theirs" or both. Only the most trusted paper that names somebody counts."""
    found: dict[int, set[str]] = {}
    for s in sentences:
        for mistake in _FAULT.finditer(s["text"]):
            if who := _named_before(s, mistake.start(), ours, names):
                found.setdefault(s["group"], set()).add(who[0])
    return found[min(found)] if found else set()


def _did_it(kind: str, main: dict[str, Any], ours: str, names: dict[str, str | None]) -> str | None:
    """Who does it in the main sentence, for papers that name no clear mistake. None when it is not clear."""
    if kind == "falling_load":
        return "theirs"
    m = dict(KINDS)[kind].search(main["text"]) or _MOMENTS[0][2].search(main["text"])
    who = _named_before(main, m.start(), ours, names) if m else None
    if not who or re.search(r"\b(?:met|collided)\b", main["text"], re.I):
        return None
    was_hit = kind == "rear_end" and re.search(r"\b(?:was|were|been|got)\b(?: hit| struck)?\s*$", main["text"][who[1]:m.start()], re.I)
    return {"ours": "theirs", "theirs": "ours"}[who[0]] if was_hit else who[0]


def _moment(name: str, at: int, s: dict[str, Any]) -> dict[str, Any]:
    return {"moment": name, "at": at, "text": s["text"], "type": s["type"], "source": _source(s)}


def _moments(sentences: list[dict[str, Any]], main: dict[str, Any]) -> list[dict[str, Any]]:
    used, found = {main["text"]}, [_moment("cause", _MOMENTS[0][1], main)]
    for name, at, wanted in (*_MOMENTS[1:], ("cause", 56, _MOMENTS[0][2])):  # a second sentence about the cause only if one is left
        s = next((s for s in sentences if s["text"] not in used and wanted.search(s["text"]) and (name == "after" or "photo" not in s["type"])), None)
        if s:
            used.add(s["text"])
            found.append(_moment(name, at, s))
    return sorted(found, key=lambda m: m["at"])


def _two_stories(kind: str, sentences: list[dict[str, Any]]) -> list[tuple[str, dict[str, Any], dict[str, Any]]]:
    """(label, sentence, what is drawn differently) for each version, when two papers do not agree."""
    say = lambda pattern: next((s for s in sentences if re.search(pattern, s["text"], re.I)), None)  # noqa: E731
    who = lambda s: "One witness" if "witness" in s["type"] else "One paper"  # noqa: E731
    if kind == "scrape":
        ours, theirs = (next((s for s in sentences if re.search(r"\bI had stopped\b", s["text"], re.I) and t in s["type"]), None) for t in ("policyholder", "other_driver"))
        return [("Our customer's story", ours, {"still": "ours"}), ("The other driver's story", theirs, {"still": "theirs"})] if ours and theirs else []
    if kind == "roundabout":
        first, together = say(r"\balready on the roundabout\b"), say(r"\bat the same time\b")
        return [(f"{who(first)}: we were there first", first, {"together": False}), (f"{who(together)}: at the same time", together, {"together": True})] if first and together else []
    lamps = [(m, s) for s in sentences for m in re.findall(r"\bsignal was (red|amber|green)\b", s["text"], re.I)]
    if kind == "side_road" and len({m.lower() for m, _ in lamps}) == 2:
        return [(f"One witness: {m.lower()} signal", s, {"lamp": m.lower()}) for m, s in lamps[:2]]
    return []


def build(case_file: dict[str, Any]) -> dict[str, Any] | None:
    everything = _sentences(case_file)
    usable = [s for s in everything if not _NOT_A_MOMENT.search(s["text"])]
    kind = next((k for g in range(len(PAPERS)) for k, wanted in KINDS if any(s["group"] == g and wanted.search(s["text"]) for s in everything)), None)
    if not kind:
        return None
    wanted = dict(KINDS)[kind]
    cause = _MOMENTS[0][2]
    main = next((s for s in usable if wanted.search(s["text"])), None) or next((s for s in usable if cause.search(s["text"])), None)
    if not main:
        return None

    names = {p["role"]: p["name"] for p in case_file["parties"]}
    text = "\n".join(s["text"] for s in everything)
    ours = _our_number(text, names.get("third_party"))
    by_us = bool(re.match(rf"\W*(?:\d+\.\s*)?(?:our customer\b|the customer\b|vehicle (?:{ours})\b)", main["text"], re.I)) and wanted.search(main["text"]) is not None and kind not in ("rear_end", "falling_load")
    if kind == "scrape" and re.search(r"\bI had stopped\b", text):
        kind_drawn = "narrow"
    else:
        kind_drawn = kind
    side = next((next(g for g in m.groups() if g) for s in sorted(everything, key=lambda s: "claim_notes" in s["type"]) if (m := _SIDE.search(s["text"]))), None)
    side = {"driver": "right"}.get((side or "").lower(), (side or "").lower()) or None  # the driver sits on the right in India
    theirs = _VEHICLE.search(main["text"]) or _VEHICLE.search(text)
    word = theirs[1].lower() if theirs else "car"
    lamp = re.search(r"\b(red|amber) signal\b", text, re.I)
    place = _PLACE.search("\n".join(p["text"] for d in case_file["documents"] if _group(d["type"]) == 0 for p in d["pages"]))
    behind = [s["text"] for s in usable if "photo" not in s["type"] and re.search(r"\b(?:car|vehicle|customer|her|his)\b", s["text"], re.I) and not re.search(r"\bI was\b", s["text"])]
    base = {"doer": "ours" if by_us else "theirs", "side": side or "left", "lamp": lamp[1].lower() if lamp and kind == "rear_end" else None, "together": False,
            "still": "ours" if any(_STILL.search(t) and not re.search(r"\b(truck|lorry|van|bus) (?:of .+ )?was standing\b", t, re.I) for t in behind) else None}

    stories = _two_stories(kind, usable)
    # A wrong drawing is worse than none, so the papers must agree with it. Two stories are shown side by side instead.
    blamed = _blamed(everything, ours, names)
    if (blamed == {"ours"} if stories else (blamed or {_did_it(kind, main, ours, names)}) != {base["doer"]}):
        return None
    versions = []
    for label, said, different in stories or [("", None, {})]:
        others = {id(s) for _, s, _ in stories if s is not said}
        papers = {s["document_id"] for _, s, _ in stories if s is not said and s["group"] in (1, 2)}
        mine = [s for s in usable if id(s) not in others and s["document_id"] not in papers]
        start = said if kind == "scrape" and said else main if main in mine else next((s for s in mine if cause.search(s["text"])), said or main)
        moments = _moments(mine, start)
        if said and all(m["text"] != said["text"] for m in moments):
            moments = sorted([*moments, _moment("before", 27, said)], key=lambda m: m["at"])
        versions.append({"label": label, "scene": {**base, **different}, "moments": moments})
    unknown = ["how fast the vehicles were", "the exact distances"]
    if side is None and kind in ("side_road", "reversing", "roundabout", "scrape"):
        unknown.insert(0, "which side was hit")
    return {"case_id": case_file["case"]["id"], "kind": kind_drawn, "place": re.sub(r"\s+", " ", place[1]).strip() if place else None,
            "vehicles": {"ours": {"name": names.get("policyholder"), "word": "car", "shape": "car"},
                         "theirs": {"name": names.get("third_party"), "word": word, "shape": _DRAWN_AS.get(word, word)}},
            "versions": versions, "not_known": unknown}
