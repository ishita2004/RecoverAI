"""Looks for missed money: old closed claims where another party was at fault and nobody asked them to pay. PROPOSED by role A.

The 500 claims are invented here, always the same ones for the same day. The search does not know how they were
made: it only reads the text of the notes with fixed checks, no AI. The team's own rules give the time limit and the amount.
Every hit is only a sign that a person should look. "Up to" means before anybody agreed who was at fault."""

import random
import re
from dataclasses import dataclass
from datetime import date, timedelta
from functools import lru_cache
from typing import Any

import sample_cases
from agents.runtime.money import format_inr
from packages.rules import limitation_date, recoverable

TOTAL = 500
JURISDICTION, LOSS_TYPE = "DEMO", "motor_damage"

# ------------------------------------------------------------------ the invented claims

_FIRST = "Aarti Bharat Chitra Deepak Esha Farid Geeta Harish Indu Jatin Kavya Lalit Meera Naveen Ojas Pallavi Ramesh Sunita Tarun Usha Varun Yasmin Zubin Leena Mohan Nisha".split()
_LAST = "Anand Barua Chawla Dutta Elias Fonseca Gokhale Hegde Irani Joglekar Kamat Lobo Mishra Naidu Oberoi Pradhan Rane Sahni Thomas Varghese Wagle Zaveri".split()
_OTHERS = ("Silverleaf Couriers", "Hillview Dairy", "Orchid Tours", "Stonebridge Cement", "Maple Movers", "Blue Kite Logistics", "Sunrise Bakery", "Garden City Cabs",
           "Redwood Timber", "Pearl Water Supply", "Quickstep Deliveries", "Fernhill Farms", "Lotus School Transport", "Ironbridge Steel")
_PLACES = ("Canal Road", "Museum Circle", "Old Port Road", "Garden Street", "Airport Link Road", "Mango Market", "College Road", "Fort Bridge")
_HITS = (("truck", "Our customer {c} was waiting at a signal on {p}.", "A truck of {t} hit the car from behind.", "the boot and the rear bumper"),
         ("van", "Our customer {c} was driving on {p}.", "A van of {t} came out of a side road without stopping and hit the left side of the car.", "the left doors"),
         ("van", "Our customer {c} had parked the car on {p}.", "A van belonging to {t} reversed into it.", "the front bumper and the bonnet"),
         ("lorry", "Our customer {c} was driving on {p}.", "A lorry of {t} changed lane without a signal and pushed the car against the railing.", "the left side and a wheel"),
         ("truck", "Our customer {c} was driving on {p}.", "Stones fell from a truck of {t} and broke the windscreen.", "the windscreen and the roof"),
         ("bus", "Our customer {c} was driving on {p}.", "A bus of {t} made a U-turn in front of the car and hit it.", "the front and the radiator"))
_ASKED = ("We asked {t} to pay and recovered the amount.", "A recovery letter was sent to {t} and they paid in full.")
_OWN = ("Our customer {c} reversed into a gate on {p}.", "Our customer {c} did not stop at the red signal on {p} and hit a van of {t}.",
        "A truck of {t} was standing on {p}. Our customer {c} hit it from behind.", "Our customer {c} took a turn on {p} too fast and hit a wall.")
_NOBODY = ("A tree fell on the car of {c} during a storm on {p}.", "Water entered the engine of the car of {c} when {p} was flooded.",
           "A cow ran onto {p} and {c} could not stop in time.", "The car of {c} was stolen from {p} at night.",
           "An unknown car hit the parked car of {c} on {p} and drove away. No number was noted.")


@dataclass(frozen=True)
class OldClaim:
    id: str
    loss_date: date
    customer: str
    amounts: tuple[int, int, int]  # paid, deductible, salvage, in paise
    notes: str
    police: str | None
    truth: str                     # how it was made. Only the tests look at this, never the search.


@lru_cache(maxsize=2)
def claims(today: date) -> tuple[OldClaim, ...]:
    r = random.Random(41)
    made = []
    for i in range(TOTAL):
        c, t, p = f"{r.choice(_FIRST)} {r.choice(_LAST)}", r.choice(_OTHERS), r.choice(_PLACES)
        kind = r.choices(("missed", "asked", "agreed", "own_fault", "nobody"), (12, 24, 3, 33, 28))[0]
        days = r.randint(60, 1500)
        loss, police = today - timedelta(days=days), None
        _, start, event, damage = r.choice(_HITS)
        story = f"{start}\n{event}"
        if kind == "asked":
            story += "\n" + r.choice(_ASKED)
        elif kind == "agreed":
            story += "\nBoth sides agreed in writing not to claim from each other."
        elif kind == "own_fault":
            story = r.choice(_OWN)
        elif kind == "nobody":
            story = r.choice(_NOBODY)
        elif r.random() < 0.2:  # the two sides tell it differently, and the police settle it
            story += "\nThe other driver says our customer was at fault, but the police report says the driver of {t} was careless."
        text = lambda s: s.format(c=c, t=t, p=p)  # noqa: E731
        if kind == "missed" and r.random() < 0.7:
            police = text(f"Police report (demo).\nPlace: {{p}}. Date: {sample_cases._day(loss)}.\nVehicle 1: car driven by {{c}}. Vehicle 2: owned by {{t}}.\n{event}\nDamage is on {damage} of the car.")
        paid = r.randrange(18, 320) * 1000_00
        made.append(OldClaim(f"CL-{7001 + i}", loss, c, (paid, r.choice((2, 5, 10)) * 1000_00, r.choice((0, 0, 0, 5)) * 1000_00),
                             text(f"Claim notes CL-{7001 + i} (demo). Date of the accident: {sample_cases._day(loss)}.\n{story}\nPaid {format_inr(paid)}. File closed on {sample_cases._day(min(today, loss + timedelta(days=r.randint(20, 55))))}."),
                             police, kind))
    return tuple(made)


# ------------------------------------------------------------------ the search

_VEHICLE = r"(?:truck|lorry|van|minibus|bus|cab|taxi|car|tractor)"
_PARTY = re.compile(rf"\b{_VEHICLE} (?:of|belonging to|owned by|driven by) ((?:[A-Z][\w.&-]*)(?: [A-Z][\w.&-]*)*)")
_DID = re.compile(r"\b(hit|struck|reversed into|pushed|scraped|fell from|without stopping|without a signal|made a U-turn)\b", re.I)
_ALREADY = re.compile(r"\basked .{1,60} to pay\b|\brecovery letter\b|\brecovered the\b", re.I)
_AGREED = re.compile(r"\bnot to claim from each other\b|\bgave up the right\b", re.I)
_OUR_FAULT = re.compile(r"\b(our customer|the customer|the insured)\b[^.]*\b(at fault|hit (?!by)|reversed into|did not stop|too fast)\b", re.I)
_UNKNOWN = re.compile(r"\bunknown (car|vehicle|driver)\b|\bdrove away\b", re.I)


def _what_counts(sentence: str) -> str:
    """'The other driver says our customer was at fault, but the police report says ...': only the police part counts."""
    said, but, police = sentence.partition(", but the police")
    return "the police" + police if but else said


def read(notes: str) -> dict[str, Any]:
    """Which group a closed claim belongs to, and the sentence that shows it."""
    sentences = [s.strip() for s in re.split(r"(?<=[a-z0-9)]\.)\s+", notes) if s.strip()]
    said = [(s, _what_counts(s)) for s in sentences]
    first = lambda wanted: next((s for s, counts in said if wanted.search(counts)), None)  # noqa: E731
    for group, wanted in (("asked", _ALREADY), ("nobody", _AGREED), ("own_fault", _OUR_FAULT), ("nobody", _UNKNOWN)):
        if quote := first(wanted):
            return {"group": group, "quote": quote, "party": None}
    for s, counts in said:
        if (party := _PARTY.search(counts)) and _DID.search(counts):
            return {"group": "missed", "quote": s, "party": party[1].rstrip(".")}
    return {"group": "nobody", "quote": None, "party": None}


@lru_cache(maxsize=2 * TOTAL)
def _read_claim(claim: OldClaim) -> dict[str, Any]:
    return read(claim.notes)


def so_far(some: tuple[OldClaim, ...], today: date) -> dict[str, int]:
    """The totals after these claims, so the web app never adds up money itself."""
    rows = [look(c, today) for c in some]
    of = lambda group: [r["up_to_minor"] for r in rows if r["group"] == group]  # noqa: E731
    return {"read": len(rows), "missed": len(of("missed")), "too_late": len(of("too_late")), "missed_minor": sum(of("missed")), "too_late_minor": sum(of("too_late"))}


def look(claim: OldClaim, today: date) -> dict[str, Any]:
    found = dict(_read_claim(claim))
    limit = limitation_date(JURISDICTION, LOSS_TYPE, claim.loss_date)
    left = (limit - today).days if limit else None
    if found["group"] == "missed" and left is not None and left < 0:
        found["group"] = "too_late"
    worth = recoverable(*claim.amounts, 100, 0) if found["group"] in ("missed", "too_late") else None
    return {"claim_id": claim.id, **found, "loss_date": claim.loss_date.isoformat(), "days_left": left, "up_to_minor": worth, "police_report": claim.police is not None}


# ------------------------------------------------------------------ a found claim becomes a case

def papers(claim: OldClaim) -> list[tuple[str, str]]:
    paid, deductible, salvage = claim.amounts
    sold = f"\nDamaged parts were sold for {format_inr(salvage)}." if salvage else ""
    found = [("claim_notes", claim.notes), ("policy", sample_cases.POLICY),
             ("repair_bill", f"Repair bill for {claim.id} (demo).\nTotal: {format_inr(paid + deductible)}.\nPaid by the insurer: {format_inr(paid)}. Paid by the customer: {format_inr(deductible)}.{sold}")]
    return found + ([("police_report", claim.police)] if claim.police else [])


def prepared(claim: OldClaim, case_id: str, documents: dict[str, str]) -> sample_cases.Sample:
    """What an AI model could answer about this claim. Used only while no AI model answers, like the other sample cases."""
    found, fact = read(claim.notes), sample_cases._fact
    who, quote = found["party"], found["quote"].rstrip(".")
    best = documents.get("police_report") or documents["claim_notes"]
    proof = [fact(documents["claim_notes"], 1, quote)]
    if claim.police and quote in claim.police:
        proof.insert(0, fact(documents["police_report"], 1, quote))
    body = f"On {sample_cases._day(claim.loss_date)} our customer had an accident with a vehicle of your insured. {quote} ({proof[0]['document_id']}, page 1). "
    answers = sample_cases._answers(
        who, f"The notes say that a vehicle of {who} caused the damage, and nobody asked them to pay.", proof, "Clause 9 Subrogation",
        [fact(documents["policy"], 1, sample_cases.CLAUSE_9), fact(documents["policy"], 1, sample_cases.NO_WAIVER)], 100, proof, [],
        "The papers point to the other side. The claim is old, so they may ask why we write so late." if best != documents["claim_notes"] else
        "Only our own notes describe the accident. The other side may ask for independent proof.", proof[:1])
    return sample_cases.Sample(case_id, 0, 0, claim.amounts, 60, 800000, (claim.customer, who, None), [], answers,
                               body + "Your insured was responsible for {{fault_pct}} of the loss.\n\nWe have paid our customer for the damage. We ask you to pay {{amount}}.",
                               "Thank you for your reply. " + body + "Our position has not changed. We still ask you to pay {{amount}}.", [], ("stage", "prove"))
