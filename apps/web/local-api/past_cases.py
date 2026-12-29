"""Old finished cases, so the assistant can say how cases like this one ended. PROPOSED by role A, not in contract 1.0.

EVERY CASE HERE IS INVENTED. The list shows how the search works; it proves nothing about real claims. Real old cases need an import (role B).
A case is similar if it is the same kind of accident. After that the same strong and weak points count. Fixed checks, no AI."""

import re
from dataclasses import dataclass
from typing import Any

import replay

KIND_NAMES = {"falling_load": "something fell from their vehicle", "roll_back": "their vehicle rolled back", "roundabout": "an accident in a roundabout", "u_turn": "a U-turn",
              "lane_change": "a lane change", "rear_end": "a hit from behind", "reversing": "reversing", "side_road": "coming out of a side road or driveway",
              "scrape": "scraping a parked car", "front": "a hit on the front"}
TRAIT_NAMES = {"speed": "our customer was a little too fast", "police": "there was a police report", "witness": "there was a witness", "camera": "there was a camera video", "photo": "there were photos"}


@dataclass(frozen=True)
class PastCase:
    id: str
    kind: str
    story: str
    loss_minor: int
    asked_pct: int   # the share of the loss we asked for
    got_pct: int     # the share of the loss that came back
    days: int
    traits: frozenset[str]
    lesson: str

    @property
    def asked_minor(self) -> int:
        return self.loss_minor * self.asked_pct // 100

    @property
    def got_minor(self) -> int:
        return self.loss_minor * self.got_pct // 100

    @property
    def paid_pct(self) -> int:
        """How much of what we asked for was paid."""
        return round(100 * self.got_minor / self.asked_minor)


# kind, story, loss in rupees, asked %, got %, days, traits, what decided it
_ROWS = (
    ("side_road", "A milk van came out of a lane without stopping and hit our customer's car.", 96_000, 100, 100, 41, "police witness", "The witness saw that the van did not stop."),
    ("side_road", "A pickup came out of a factory gate. Our customer was a little too fast.", 118_000, 90, 72, 74, "police speed", "They used the speed of our customer to pay less."),
    ("side_road", "A tempo left a petrol station and hit the left side of our customer's car.", 64_000, 100, 80, 58, "photo", "Without a police report they only paid a part."),
    ("side_road", "A taxi drove out of a hotel driveway. Our customer was a little too fast, but a witness saw the taxi not stop.", 142_000, 80, 64, 66, "police witness speed", "The witness helped more than the speed hurt us."),
    ("side_road", "A tractor entered the main road from a field without giving way.", 87_000, 100, 90, 52, "police photo", "The fine in the police report was the best proof."),
    ("rear_end", "A truck hit our customer's car from behind at a signal.", 126_000, 100, 100, 33, "police photo", "The photos showed the damage at the back."),
    ("rear_end", "A van drove into the back of our customer's car in slow traffic.", 58_000, 100, 100, 29, "witness", "They did not dispute a hit from behind."),
    ("rear_end", "A bus hit our customer from behind. The driver said that our customer braked for no reason.", 93_000, 100, 85, 71, "police", "Nobody else had seen the braking, so they still paid most of it."),
    ("rear_end", "A cab hit our customer from behind in the rain.", 47_000, 100, 90, 45, "photo", "They asked for a discount because of the rain."),
    ("reversing", "A van reversed out of a shop and hit our customer's parked car.", 39_000, 100, 100, 27, "camera", "The shop camera showed everything."),
    ("reversing", "A lorry reversed in a market street and hit our customer's car.", 71_000, 100, 85, 63, "witness", "They said our customer stood in a blind spot."),
    ("reversing", "A tempo reversed at a loading place. There was no witness and no video.", 52_000, 90, 45, 98, "photo", "It was one word against the other, so we took half."),
    ("lane_change", "A bus changed lanes without a signal and pushed our customer's car.", 104_000, 100, 90, 57, "camera police", "The dashboard camera showed no signal."),
    ("lane_change", "A cab changed lanes on a bridge. Both drivers said the other one moved.", 83_000, 80, 40, 112, "photo", "Without a neutral witness both sides shared the fault."),
    ("lane_change", "A truck moved into the lane of our customer, who was a little too fast.", 131_000, 80, 60, 84, "police speed", "The speed cost us a part of the money."),
    ("u_turn", "A minibus made a U-turn in front of our customer's car.", 112_000, 100, 90, 49, "police witness", "The U-turn was forbidden at that place."),
    ("u_turn", "A cab made a U-turn. Our customer was a little too fast.", 76_000, 90, 63, 80, "police speed", "They agreed on the U-turn and argued about the speed."),
    ("u_turn", "A van made a U-turn at night. Nobody else saw it.", 68_000, 100, 60, 91, "photo", "A witness was missing."),
    ("falling_load", "Pipes fell from a truck and broke our customer's windscreen.", 44_000, 100, 100, 36, "police photo", "The load was not tied, and the police wrote it down."),
    ("falling_load", "Stones fell from a lorry onto our customer's car.", 57_000, 100, 80, 67, "photo", "They first said the stones were already on the road."),
    ("falling_load", "Boxes fell from a tempo. The number plate was read by a witness.", 61_000, 100, 95, 44, "witness photo", "Without the witness we would not have found them."),
    ("roundabout", "A van entered the roundabout without giving way.", 88_000, 100, 85, 55, "police", "The police report named who had to give way."),
    ("roundabout", "A bus and our customer met in a roundabout. Both said they were first.", 99_000, 80, 48, 105, "photo", "Nobody could prove who was first."),
    ("roundabout", "A truck cut across the roundabout in front of our customer.", 121_000, 100, 100, 47, "camera police", "The traffic camera ended the discussion."),
    ("roll_back", "A truck rolled back on a hill into our customer's car.", 73_000, 100, 90, 38, "witness", "The witness saw that our customer stood still."),
    ("roll_back", "A van rolled back at a signal. The driver said that our customer drove into it.", 49_000, 100, 60, 87, "photo", "The photos did not show who moved."),
    ("roll_back", "A lorry rolled back because the handbrake was not pulled.", 82_000, 100, 100, 35, "police witness", "The driver admitted it to the police."),
    ("scrape", "A bus scraped along our customer's parked car.", 36_000, 100, 100, 31, "camera", "The video showed the number of the bus."),
    ("scrape", "A tempo scraped the doors of our customer's car in a narrow street.", 42_000, 90, 63, 69, "photo", "They said the car was parked badly."),
    ("scrape", "A van scraped a parked car and drove on. A shop owner wrote down the number.", 54_000, 100, 90, 53, "witness", "The shop owner's note was enough."),
    ("front", "A cab hit the front of our customer's waiting car.", 78_000, 100, 90, 48, "police", "Our customer stood still, and the police confirmed it."),
    ("front", "A truck turned too wide and hit the front of our customer's car.", 97_000, 90, 72, 76, "photo", "They said our customer stood too far forward."),
    ("front", "A minibus hit the parked car of our customer.", 51_000, 100, 100, 30, "witness police", "A parked car cannot be at fault."),
)
ALL = tuple(PastCase(f"OLD-{i:02}", k, s, loss * 100, a, g, d, frozenset(t.split()), x) for i, (k, s, loss, a, g, d, t, x) in enumerate(_ROWS, start=1))

_SPEED = re.compile(r"\b(?:too fast|a little fast|above the speed|over the speed|speeding|faster than allowed)\b", re.I)
_NOT_TOO_FAST = re.compile(r"\b(?:not|no|never)\b(?:\W+\w+){0,4}\W*$", re.I)
_OTHERS = re.compile(r"\b(?:vehicle (?:2|b)|truck|lorry|van|bus|minibus|cab|taxi|tractor|pickup|tempo)\b", re.I)


def kind_of(case_file: dict[str, Any]) -> str | None:
    """The kind of accident, from the most trusted paper that names one."""
    for s in replay._sentences(case_file):
        for kind, pattern in replay.KINDS:
            if pattern.search(s["text"]):
                return kind
    return None


def _we_were_fast(s: str) -> bool:
    m = _SPEED.search(s)
    return bool(m) and not _NOT_TOO_FAST.search(s[:m.start()]) and not _OTHERS.search(s[:m.start()])


def traits_of(case_file: dict[str, Any]) -> frozenset[str]:
    kinds = " ".join(d["type"] for d in case_file["documents"])
    found = {t for t, words in (("police", ("police",)), ("witness", ("witness",)), ("camera", ("cctv", "video", "camera", "dashcam")), ("photo", ("photo",))) if any(w in kinds for w in words)}
    if any(_we_were_fast(s["text"]) for s in replay._sentences(case_file)):
        found.add("speed")
    return frozenset(found)


def similar(case_file: dict[str, Any], most: int = 4) -> list[PastCase]:
    """The old cases that are most like this one. None if we do not know what kind of accident it was."""
    kind, traits = kind_of(case_file), traits_of(case_file)
    rows = [c for c in ALL if c.kind == kind]
    # A weak point changes the money most, so it counts double.
    rows.sort(key=lambda c: (-(2 * (("speed" in c.traits) == ("speed" in traits)) + len(c.traits & traits)), c.id))
    return rows[:most]


def _middle(values: tuple[int, ...]) -> int:
    ordered = sorted(values)
    half = len(ordered) // 2
    return ordered[half] if len(ordered) % 2 else round((ordered[half - 1] + ordered[half]) / 2)


def usual(rows: list[PastCase]) -> tuple[int, int, int]:
    """The lowest, the middle and the highest part of the asked money that was paid, in percent."""
    values = tuple(c.paid_pct for c in rows)
    return min(values), _middle(values), max(values)
