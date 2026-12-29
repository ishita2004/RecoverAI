"""How far the evidence can be trusted, worked out by fixed checks. PROPOSED by role A, not in contract 1.0.

The AI is never asked how sure it is. The score only says how well the documents support the
answers of the Find, Check and Prove agents. It is not the chance of getting the money back.
The points and limits below are testing values. The team still has to agree them."""

import re
from datetime import date
from typing import Any

from agents.runtime.money import format_inr
from cautions import SAME_INSURER, legal_settled, needs_reason

POINTS = {"sources": 40, "agreement": 30, "papers": 20, "support": 10}
LEFT_OUT = 10  # of the 30 points, when one paper only leaves out what another one says
HIGH, MEDIUM = 80, 55
FAULT_LIMIT = {"high": 100, "medium": 80, "low": 50}  # the most fault the AI may put on the other side, by the level of the score
MEANS = {"high": "The papers support the answers well.", "medium": "The papers support the answers, but there are weak points.",
         "low": "The papers support the answers only a little, so read them yourself."}
SCORED = ("detection", "eligibility", "liability")
NAMES = {"detection": "Find", "eligibility": "Check", "liability": "Prove", "valuation": "Value", "negotiation": "Ask", "payment": "Collect"}


def words(text: str) -> list[str]:
    return re.findall(r"\w+", text.lower())


def match(fact: str, page: str) -> str:
    """exact: the words are on the page in this order. close: the same facts in other words. missing: not found."""
    wanted, there = words(fact), words(page)
    if wanted and f" {' '.join(wanted)} " in f" {' '.join(there)} ":
        return "exact"
    known = set(there)
    quotes = [words(q) for q in re.findall(r"['\"\u2018\u201c](.+?)['\"\u2019\u201d](?!\w)", fact)]
    numbers = [w for w in wanted if any(c.isdigit() for c in w)]
    long = {w for w in wanted if len(w) > 3}
    # At least half of the fact, and five words or more, standing on the page in one piece.
    piece = max(5, (len(wanted) + 1) // 2)
    together = any(f" {' '.join(wanted[i:i + piece])} " in f" {' '.join(there)} " for i in range(len(wanted) - piece + 1))
    if long and all(n in known for n in numbers) and (together or len(long & known) >= 0.7 * len(long)):
        # A person or a place in front of a real quote is fine: Witness Neha Rao: "the grey SUV did not slow down".
        real = any(len(q) >= 5 and f" {' '.join(q)} " in f" {' '.join(there)} " for q in quotes)
        return "exact" if real else "close"
    return "missing"


_SILENT = re.compile(r"\b(?:(?:does|do|did) not|(?:does|do|did)n['\u2019]t) (?:mention|say|state|describe|address|comment)\w*(?: anything| it)?|\bsays? nothing|\b(?:is|are) silent", re.IGNORECASE)
_SAYS = re.compile(r"\b(?:says?|said|states?|stated|describes?|described|gives?|gave|shows?|showed)\b", re.IGNORECASE)
_ONLY_SAYS = re.compile(r"(\b(?:mention|address)\w*\b[^.\"]{0,80}?)\bit (?:only|just) (?:says?|states?|describes?)\b", re.IGNORECASE)  # the silent paper, one more time
_AGAINST = re.compile(r"\b(?:contradict|disagree|inconsisten|opposite|differ|denie|deny)\w*", re.IGNORECASE)


def only_left_out(conflict: str) -> bool:
    """True if one paper says something and another one just does not mention it. In doubt it counts as a real disagreement."""
    rest = re.sub(r"['\"\u2018\u201c].+?['\"\u2019\u201d](?!\w)", " ", _SILENT.sub(" ", _ONLY_SAYS.sub(r"\1", conflict)))  # the quoted words are not a second voice
    return bool(_SILENT.search(conflict)) and len(_SAYS.findall(rest)) == 1 and not _AGAINST.search(rest)


_NAME = re.compile(r'^Documents name the third party as "(.+)" but the claim record has "(.*)"$')  # written by the Find agent of role C


def _issue(title: str, text: str, action: str) -> dict[str, str]:
    return {"title": title, "text": text, "action": action}


def _disagreements(scored: list[dict[str, Any]], doubt: list[dict[str, Any]], unclear: bool) -> list[dict[str, str]]:
    """Everything that costs points at "Do the papers agree?", in plain words, with what a person can do."""
    rows, seen = [], set()
    for a in scored:
        for c in a["conflicts"]:
            if c in seen:
                continue
            seen.add(c)
            if name := _NAME.match(c):
                rows.append(_issue("The name of the other side is different", f"The papers say \u201c{name[1]}\u201d, but the claim says \u201c{name[2]}\u201d.", "Check which name is right. It may be a typing mistake on the claim."))
            elif only_left_out(c):
                rows.append(_issue("One paper leaves something out", c, f"Read both papers. The {NAMES[a['agent']]} agent found this."))
            else:
                rows.append(_issue("The evidence disagrees", c, f"Read both and decide which one to believe. The {NAMES[a['agent']]} agent found this."))
    rows += [_issue(c["title"], c["text"], c["action"]) for c in doubt]
    if unclear:
        rows.append(_issue("It is not clear if we may recover", "The policy does not clearly say if we may ask for the money.", "Legal must decide this."))
    return rows


def label(name: str) -> str:
    text = name.replace("_", " ")
    return text[:1].upper() + text[1:]


def count(n: int, one: str, many: str | None = None) -> str:
    return f"{n} {one if n == 1 else many or one + 's'}"


def share(points: int, part: float, whole: int) -> int:
    return int(points * part / whole + 0.5) if whole else 0


def latest(proposals: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    """The last suggestion of each agent, in the order the agents work."""
    found = {p["agent"]: p for p in proposals}
    return {a: found[a] for a in NAMES if a in found}


def limit_fault(output: dict[str, Any], limit: dict[str, Any] | None) -> dict[str, Any]:
    """Weak evidence cannot carry a big share of the fault. The AI's number is only ever lowered here. A person may go higher, with a reason."""
    if not limit or output["status"] == "blocked" or output["proposal"]["third_party_fault_pct"] <= limit["pct"]:
        return output
    return {**output, "proposal": {**output["proposal"], "third_party_fault_pct": limit["pct"]}}


def build(case_file: dict[str, Any], proposals: list[dict[str, Any]], today: date, found: list[dict[str, Any]] | None = None, lowered: dict[str, dict[str, Any]] | None = None) -> dict[str, Any]:
    """`lowered` has, for each suggestion of the Prove agent that was lowered, what the AI said first and why. `proposals` are the rows of GET /cases/{id}/proposals. `found` are the special situations from cautions.py."""
    case, now = case_file["case"], latest(proposals)
    documents = {d["id"]: d for d in case_file["documents"]}
    pages = {(d["id"], p["page"]): p["text"] for d in case_file["documents"] for p in d["pages"]}
    agents = []
    for agent, p in now.items():
        sources = [{**e, "type": documents.get(e["document_id"], {}).get("type", "unknown"),
                    "match": match(e["fact"], pages.get((e["document_id"], e["page"]), ""))} for e in p["output"]["evidence"]]
        agents.append({"agent": agent, "proposal_id": p["id"], "status": p["output"]["status"], "sources": sources,
                       "conflicts": [] if p["output"]["status"] == "blocked" else [c for c in p["output"]["conflicts"] if c != SAME_INSURER]})
    scored = [a for a in agents if a["agent"] in SCORED]
    sources = [s for a in scored for s in a["sources"]]
    conflicts = list(dict.fromkeys(c for a in scored for c in a["conflicts"]))
    unclear = "eligibility" in now and now["eligibility"]["output"]["proposal"].get("result") == "unclear" and now["eligibility"]["status"] != "approved"  # legal may have settled it
    papers = now["liability"]["output"]["proposal"].get("checklist", []) if "liability" in now else []
    missing = [c["item"] for c in papers if not c["available"]]
    used = {s["document_id"] for a in agents for s in a["sources"]}

    blocked = next((a for a in scored if a["status"] == "blocked"), None)
    confidence, reason = None, None
    if blocked:
        reason = f"The {NAMES[blocked['agent']]} agent could not finish, so there is nothing to score yet."
    elif not scored:
        reason = "No agent has finished yet."
    else:
        confidence = _score(sources, conflicts, unclear, papers, missing, found or [], scored)
    limit = None
    if confidence and "liability" in now and now["liability"]["output"]["status"] != "blocked":
        pid = now["liability"]["id"]
        limit = {"proposal_id": pid, "pct": FAULT_LIMIT[confidence["level"]], "score": confidence["score"], "level": confidence["level"], "lowered": (lowered or {}).get(pid)}
    waiting = next((p for p in proposals if p["status"] == "pending"), None)
    return {"case_id": case["id"], "cautions": found or [], "reason_needed": needs_reason(waiting and {"decision_type": waiting["decision_type"], "conflicts": waiting["output"]["conflicts"]}, found or [], legal_settled(proposals)),
            "confidence": confidence, "no_score_reason": reason, "agents": agents, "missing": missing, "fault_limit": limit,
            "notes": _notes(limit, case, now, conflicts, missing, [d for i, d in documents.items() if i not in used] if scored and not blocked else [], today)}


def _score(sources: list, conflicts: list, unclear: bool, papers: list, missing: list, found: list[dict[str, Any]], scored: list[dict[str, Any]]) -> dict[str, Any]:
    exact, close = (sum(s["match"] == m for s in sources) for m in ("exact", "close"))
    lost = len(sources) - exact - close
    backing = len({s["document_id"] for s in sources if s["match"] != "missing"})
    special = {c["key"] for c in found}
    doubt = [c for c in found if c["key"] in ("papers_differ", "copied_paper")]  # the papers themselves are in question
    issues = {"agreement": _disagreements(scored, doubt, unclear), "sources": [
        _issue("This quote is not on the page" if s["match"] == "missing" else "This quote uses other words", f"\u201c{s['fact']}\u201d", f"Compare it with {s['document_id']}, page {s['page']}.")
        for s in {(s["document_id"], s["page"], s["fact"]): s for s in sources if s["match"] != "exact"}.values()]}
    silent = sum(only_left_out(c) for c in conflicts)
    real = len(conflicts) - silent
    said = [count(exact, "source") + " word for word"] + ([f"{close} in other words"] if close else []) + ([f"{lost} not found on the page"] if lost else [])
    checks = [
        ("sources", "Sources are really in the documents", ", ".join(said) + "." if sources else "The agents gave no source.",
         share(POINTS["sources"], exact + close / 2, len(sources))),
        ("agreement", "Do the papers agree?", count(len(issues["agreement"]), "point") + " to look at." if real or doubt or unclear else
         f"No contradiction, but {count(silent, 'point is', 'points are')} not in every paper." if silent else "Yes, the agents found no disagreement.",
         0 if real or unclear or doubt else LEFT_OUT if silent else POINTS["agreement"]),
        ("support", "More than one document supports it", "Only statements, nothing independent." if "no_proof" in special else count(backing, "document") + (" supports" if backing == 1 else " support") + " the answers.",
         POINTS["support"] if backing > 1 and "no_proof" not in special else 0)]
    if papers:  # known once the Prove agent has finished
        checks.insert(2, ("papers", "The papers we need are here", f"{len(papers) - len(missing)} of {len(papers)} are here.",
                          share(POINTS["papers"], len(papers) - len(missing), len(papers))))
    why = {
        "sources": "The agents quoted nothing, so there is nothing to trust yet." if not sources else
                   "Every quote stands in a paper exactly like that, so no quote was made up." if exact == len(sources) else
                   "A quote in other words gets half the points" + (", and one that is not found gets none. Check those by hand." if lost else ". Compare it with the paper."),
        "agreement": "The claim and the papers contradict each other, or a paper is in question. A person must settle this first, so it gets no points." if real or doubt else
                     "The policy does not clearly say if we may ask for the money." if unclear else
                     f"One paper says something that another leaves out. That costs {POINTS['agreement'] - LEFT_OUT} points, because a person should look at it. It does not mean that somebody is wrong." if silent else
                     "The papers tell the same story.",
        "papers": f"Each paper counts the same. Still missing: {', '.join(m[:1].lower() + m[1:] for m in missing)}." if missing else "Nothing is missing.",
        "support": "Only the people involved say this. A police report or a witness would help." if "no_proof" in special else
                   "The answers do not depend on one paper alone." if backing > 1 else "Everything depends on one paper. A second one that says the same would help."}
    rows = [{"key": k, "label": name, "detail": detail, "why": why[k], "points": points, "max_points": POINTS[k], "issues": issues.get(k, [])} for k, name, detail, points in checks]
    score = share(100, sum(r["points"] for r in rows), sum(r["max_points"] for r in rows))
    level = "high" if score >= HIGH else "medium" if score >= MEDIUM else "low"
    worst = max(rows, key=lambda r: r["max_points"] - r["points"])
    gone = worst["max_points"] - worst["points"]
    return {"score": score, "level": level, "checks": rows,
            "summary": MEANS[level] + (f" It lost the most, {count(gone, 'point')}, on \u201c{worst['label']}\u201d." if gone else " It lost no points."),
            "scale": f"{HIGH} or more is high, {MEDIUM} to {HIGH - 1} is medium, and less is low."}


def _notes(limit: dict | None, case: dict, now: dict, conflicts: list, missing: list, unused: list, today: date) -> list[dict[str, str]]:
    notes: list[dict[str, str]] = []
    add = lambda tone, text: notes.append({"tone": tone, "text": text})  # noqa: E731
    finished = case["stage"] in ("closed", "stopped")
    if case.get("stop_reason"):
        add("info", case["stop_reason"])
    if "liability" in now and now["liability"]["output"]["status"] != "blocked":
        p, fault = now["liability"], now["liability"]["output"]["proposal"]["third_party_fault_pct"]
        add("info", {"approved": f"A person approved that the other side was {fault}% at fault.", "changed": f"A person changed the other side's fault to {fault}%.",
                     "rejected": "A person rejected the suggested fault split."}.get(p["status"], f"The AI suggests the other side was {fault}% at fault. A person still has to decide."))
        if limit and (was := limit["lowered"]):
            add("info", f"The AI first said {was['said_pct']}%. The confidence was {was['score']} of 100, so its suggestion was lowered to {was['pct']}%.")
    if case["recovered_minor"]:
        add("good", f"{format_inr(case['recovered_minor'])} has been recovered.")
    if not finished:
        if case["recoverable_minor"] is not None:
            add("info", f"We can still ask for {format_inr(case['recoverable_minor'])}.")
        if (net := case["expected_net_minor"]) is not None:
            add("warn" if net < 0 else "good", f"Going on would cost {format_inr(-net)} more than we expect to get back." if net < 0 else f"We expect to keep {format_inr(net)} after the risk and the cost.")
        if now and case["limitation_date"] is None:
            add("warn", "The time limit is not known, so this is urgent for legal.")
        elif case["limitation_date"]:
            left = (date.fromisoformat(case["limitation_date"]) - today).days
            add("warn" if left < 90 else "info", f"{count(left, 'day')} left until the time limit, {case['limitation_date']}." if left >= 0 else f"The time limit passed on {case['limitation_date']}.")
    for c in conflicts:
        add("warn", c)
    if missing:
        add("warn", f"Not here yet: {', '.join(m[:1].lower() + m[1:] for m in missing)}." + ("" if finished else " Adding them would make the case stronger."))
    if unused:
        add("info", f"Read, but not used as a source: {', '.join(label(d['type']) + ' ' + d['id'] for d in unused)}.")
    return notes
