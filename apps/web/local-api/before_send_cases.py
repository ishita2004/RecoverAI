"""Prepared texts for the box "Before you send" in the invented sample claims, used only when no AI model answers.
Each one: (what the other side may say, paper, exact quote), our weak point, what would help. before_send.py checks the quotes."""

from typing import Any

TEXTS: dict[str, dict[str, Any]] = {
    "C-1042": {"say": "Even your own witnesses do not agree. One of them says the signal was not red.",
               "document_id": "D-7", "quote": "Witness 2 states the signal was amber",
               "weak_point": "Two witnesses saw two different signal colours.", "help": "The camera video of the junction, or the timing record of the signal."},
    "C-1038": {"say": "This accident is old. You looked at it again only now, and nobody had written to us.",
               "document_id": "D-381", "quote": "Nobody had asked the other side to pay",
               "weak_point": "The claim comes very late, close to the time limit.", "help": "Send the letter now, and keep proof of the day it was sent."},
    "C-1031": {"say": "Your customer was too fast. The police say so.",
               "document_id": "D-313", "quote": "Vehicle 1 was driving a little above the speed limit",
               "weak_point": "Our customer was above the speed limit, so a part of the fault stays with us.", "help": "A surveyor's note that says if the lower speed would have changed anything."},
    "C-1019": {"say": "Your photo only shows our cab beside the car. It does not show what happened.",
               "document_id": "D-194", "quote": "cab standing against the car",
               "weak_point": "The photos show the end of the accident, not the start.", "help": "The cab company's own report about the handbrake."},
    "C-1047": {"say": "Our van works for your customer's company. That may have been a private matter between you.",
               "document_id": "D-471", "quote": "He says Bluebell Catering supplies food to his company",
               "weak_point": "The two companies work together, so there may be an agreement between them.", "help": "A line from our customer that no agreement about damage exists."},
    "C-1026": {"say": "Your customer changed lane without a signal. That started everything.",
               "document_id": "D-263", "quote": "Vehicle 1 changed lane without signalling",
               "weak_point": "Our customer changed lane without a signal.", "help": "Nothing here helps much. Compare the cost with the small part we could get back."},
    "C-1055": {"say": "Your witness is not the only one. Another one says both came at the same time.",
               "document_id": "D-555", "quote": "Both cars drove onto the roundabout at the same time",
               "weak_point": "Two witnesses tell two different stories.", "help": "The camera video of the roundabout, or a third witness."},
    "C-1050": {"say": "Your customer drove behind an open load of bricks and saw it.",
               "document_id": "D-504", "quote": "There was no cover over the load",
               "weak_point": "The load was open, so they can say that the danger was easy to see.", "help": "The loading paper of the truck for that day."},
    "C-1022": {"say": "The car stood inside a building site, where machines work.",
               "document_id": "D-221", "quote": "Our customer Omkar Joshi parked his company car at a building site",
               "weak_point": "We do not know if parking was allowed there.", "help": "The parking rules or a plan of the building site."},
    "C-1015": {"say": "Your customer drove without lights at dusk. Our driver could not see the car.",
               "document_id": "D-153", "quote": "Vehicle 1 had its lights off at dusk",
               "weak_point": "Our customer had the lights off, so a part of the fault stays with us.", "help": "The exact time of the accident, to show how dark it was."},
    "C-1009": {"say": "The car stood beside a bus stop. Buses need room there.",
               "document_id": "D-91", "quote": "Our customer Zoya Khan parked her car near the Market Square bus stop",
               "weak_point": "The car stood close to a bus stop.", "help": "The number of the bus, which the flower seller wrote down."},
    "C-1061": {"say": "The driver has the same insurer as you. You would ask yourself for the money.",
               "document_id": "D-611", "quote": "The other driver, Dev Malhotra, is also insured with us",
               "weak_point": "Both sides seem to be insured with us.", "help": "The other side's policy: does it cover damage to others?"},
    "C-1062": {"say": "You also speak of an injury. That is a different claim and does not belong here.",
               "document_id": "D-621", "quote": "The hospital bill is not part of this claim",
               "weak_point": "The injury could mix up two claims.", "help": "A short note from legal that the injury is handled apart."},
    "C-1063": {"say": "Our driver says exactly the opposite.",
               "document_id": "D-634", "quote": "I had stopped, not her",
               "weak_point": "There is nothing independent at all.", "help": "Photos of both cars, looked at by a surveyor."},
    "C-1064": {"say": "Your photo shows a cab. We drive a minibus. What accident is this?",
               "document_id": "D-644", "quote": "cab standing against the car",
               "weak_point": "A wrong photo makes every other paper look doubtful.", "help": "The original photos with the day they were taken."},
}


def for_found_claim(documents: dict[str, str], quote: str) -> dict[str, Any]:
    """A closed claim from the search (finder.py). It has few papers, so the texts are simple."""
    notes = documents["claim_notes"]
    if documents.get("police_report"):
        return {"say": "Your file was closed long ago. You never wrote to us.", "document_id": notes, "quote": "File closed on",
                "weak_point": "The claim is old, and nobody asked at that time.", "help": "Photos of the damage."}
    return {"say": "Only your own notes say this. Nobody independent does.", "document_id": notes, "quote": quote,
            "weak_point": "There is only one paper, and it is our own.", "help": "A police report, a photo or a witness."}
