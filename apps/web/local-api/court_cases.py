"""Prepared courtroom texts for the invented sample claims, shown while no AI model is used for them.
Each argument is (what is said, paper, exact quote). court.py checks the quotes like the ones of a real AI model."""

from typing import Any


def _case(opening: list, attack: list, answer: tuple, stronger: str, why: str, weak_point: str, fix: str) -> dict[str, Any]:
    return {"opening": opening, "attack": attack, "answer": [answer], "judge": {"stronger": stronger, "why": why, "weak_point": weak_point, "fix": fix}}


COURT = {
    "C-1042": _case(
        [("The other car came from the side road. Our customer was already on the main road.", "D-7", "Vehicle 2 entered the main road from the side road"),
         ("The officer says clearly who made the mistake.", "D-7", "Third party failed to give way at the junction")],
        [("Even your own witnesses do not agree. One of them says the signal was not red.", "D-7", "Witness 2 states the signal was amber"),
         ("The claim notes only repeat what your own customer told you.", "D-1", "She says the other car, driven by Ravi Sample, came out of the side road without stopping")],
        ("The officer blames the driver for not giving way. That does not depend on the colour of the signal. The damage fits too.", "D-9", "damage to front left door and wing of Vehicle 1"),
        "us", "The officer's finding is clear and does not depend on the signal.", "Two witnesses saw two different signal colours.", "The camera video of the junction, or the timing record of the signal."),
    "C-1038": _case(
        [("Our customer was not even moving. She was waiting at a red signal.", "D-383", "Vehicle 1 was standing still at the red signal"),
         ("The truck hit her from behind. The police wrote it down.", "D-383", "The truck driver failed to stop and hit Vehicle 1 from behind")],
        [("This accident is old. You looked at it again only now, and nobody had written to us.", "D-381", "Nobody had asked the other side to pay"),
         ("The tyre marks show that our driver did brake.", "D-384", "tyre marks behind the car, about four metres long")],
        ("Braking too late is still failing to stop. Nothing else explains it: the road was good.", "D-383", "The road was dry and the light was good"),
        "us", "The police found our customer standing still, and nobody says otherwise.", "The claim comes very late, close to the time limit.", "Send the letter now, and keep proof of the day it was sent."),
    "C-1031": _case(
        [("The other car left the petrol station and did not give way.", "D-313", "Vehicle 2 left the petrol station without giving way to traffic on the road"),
         ("The attendant saw it too, and the attendant knows neither driver.", "D-314", "The car leaving our station did not stop at the exit line")],
        [("Your customer was too fast. The police say so.", "D-313", "Vehicle 1 was driving a little above the speed limit"),
         ("A slower car could have stopped in time.", "D-314", "The other car braked but could not avoid it")],
        ("Our driver tried to stop. The danger came from the car that did not wait at the line.", "D-314", "The other car braked but could not avoid it"),
        "us", "Two papers say the other car did not give way.", "Our customer was above the speed limit, so a part of the fault stays with us.", "A surveyor's note that says if the lower speed would have changed anything."),
    "C-1019": _case(
        [("Our customer's car was parked. Nobody was in it.", "D-193", "Vehicle 1 was parked and empty"),
         ("The cab driver forgot the handbrake.", "D-193", "The cab rolled back because the handbrake was not set")],
        [("Your photo only shows our cab beside the car. It does not show what happened.", "D-194", "cab standing against the car")],
        ("The police give the reason in one sentence, and a parked car cannot be at fault.", "D-193", "The cab rolled back because the handbrake was not set"),
        "us", "A parked, empty car did nothing wrong.", "The photos show the end of the accident, not the start.", "The cab company's own report about the handbrake."),
    "C-1047": _case(
        [("The van scraped a parked car.", "D-473", "The van turned too tightly and scraped the parked car"),
         ("The van driver agreed on the spot.", "D-473", "The van driver agreed with this record")],
        [("Our van works for your customer's company. That may have been a private matter between you.", "D-471", "He says Bluebell Catering supplies food to his company")],
        ("Who brings the food does not matter. The damage is there and fits the story.", "D-474", "long scrape on both left doors"),
        "us", "The other driver agreed with the police record.", "The two companies work together, so there may be an agreement between them.", "A line from our customer that no agreement about damage exists."),
    "C-1026": _case(
        [("The car behind was too close.", "D-261", "He says the car behind was following too closely"),
         ("The other driver reacted late.", "D-263", "The driver of Vehicle 2 braked late")],
        [("Your customer changed lane without a signal. That started everything.", "D-263", "Vehicle 1 changed lane without signalling"),
         ("The point about the distance comes only from your own customer.", "D-261", "He says the car behind was following too closely")],
        ("Both made a mistake. A driver who brakes in time does not hit us.", "D-263", "The driver of Vehicle 2 braked late"),
        "them", "The police put our customer's mistake first.", "Our customer changed lane without a signal.", "Nothing here helps much. Compare the cost with the small part we could get back."),
    "C-1055": _case(
        [("Our customer was already on the roundabout, so the white car had to wait.", "D-554", "The blue car was already on the roundabout"),
         ("The damage is on the side of our car and on the front of theirs. They drove into us.", "D-553", "Damage is on the left side of the blue car and the front of the white car")],
        [("Your witness is not the only one. Another one says both came at the same time.", "D-555", "Both cars drove onto the roundabout at the same time"),
         ("And your customer was fast.", "D-555", "The blue car was going fast"),
         ("The officer saw nothing of it.", "D-553", "I did not see the accident")],
        ("The rule in the police report is simple: who enters must wait. The white car did not even slow down.", "D-554", "The white car drove in without slowing down"),
        "even", "Two witnesses tell two different stories, and the officer saw nothing.", "A witness says that our customer was going fast.", "The camera video of the roundabout, or a third witness."),
    "C-1050": _case(
        [("The bricks were not tied down. That is the truck owner's job.", "D-503", "The load of bricks was not tied down"),
         ("A rider saw the bricks move before they fell.", "D-504", "I saw bricks sliding off the truck before they fell")],
        [("Your customer drove behind an open load of bricks and saw it.", "D-504", "There was no cover over the load")],
        ("She kept her distance. The police checked that.", "D-503", "Vehicle 1 kept a safe distance and could not avoid the bricks"),
        "us", "The police, a witness and a photo all say that the load was loose.", "The accident is old, so the time limit is near.", "The loading paper of the truck for that day."),
    "C-1022": _case(
        [("The forklift driver did not look.", "D-223", "The forklift driver did not look behind him while reversing"),
         ("The forklift hit a parked car.", "D-221", "A forklift reversed into the driver's door")],
        [("The car stood inside a building site, where machines work.", "D-221", "Our customer Omkar Joshi parked his company car at a building site")],
        ("A driver who goes backwards must look first, on a building site most of all. The police name this mistake.", "D-223", "The forklift driver did not look behind him while reversing"),
        "us", "The police name one clear mistake, and it is not ours.", "We do not know if parking was allowed there.", "The parking rules or a plan of the building site."),
    "C-1015": _case(
        [("The other car made a U-turn where a sign forbids it.", "D-153", "Vehicle 2 made a U-turn where a sign does not allow it"),
         ("The sign was easy to see.", "D-154", "no U-turn sign, clearly visible")],
        [("Your customer drove without lights at dusk. Our driver could not see the car.", "D-153", "Vehicle 1 had its lights off at dusk")],
        ("The lights are our weak side. But without the forbidden turn there is no accident.", "D-153", "Vehicle 2 made a U-turn where a sign does not allow it"),
        "us", "The forbidden turn started the accident.", "Our customer had the lights off, so a part of the fault stays with us.", "The exact time of the accident, to show how dark it was."),
    "C-1009": _case(
        [("The bus drove off too close to a parked car.", "D-93", "The bus driver drove off too close to the parked car"),
         ("The car stood where it was allowed to stand.", "D-93", "The car was parked correctly")],
        [("The car stood beside a bus stop. Buses need room there.", "D-91", "Our customer Zoya Khan parked her car near the Market Square bus stop")],
        ("The police say that the parking was correct. And the bus did not even stop after it.", "D-94", "The bus touched the parked car and drove on"),
        "us", "The police say that the car was parked correctly.", "The car stood close to a bus stop.", "The number of the bus, which the flower seller wrote down."),
    "C-1061": _case(
        [("The other car came backwards out of a shop and did not look.", "D-613", "Vehicle 2 reversed onto the road without looking"),
         ("The photo fits this story.", "D-614", "front left door and wing of the car pushed in")],
        [("The driver has the same insurer as you. You would ask yourself for the money.", "D-611", "The other driver, Dev Malhotra, is also insured with us")],
        ("About the accident there is no doubt. About the insurer, legal must answer first.", "D-613", "Vehicle 2 reversed onto the road without looking"),
        "even", "The accident is clear, but it is not clear who would pay.", "Both sides seem to be insured with us.", "The other side's policy: does it cover damage to others?"),
    "C-1062": _case(
        [("The lorry changed lane without a signal.", "D-623", "The lorry changed lane without a signal"),
         ("A cyclist saw that our customer had no way out.", "D-624", "The car had no room to go anywhere")],
        [("You also speak of an injury. That is a different claim and does not belong here.", "D-621", "The hospital bill is not part of this claim")],
        ("We agree, and we ask only for the damage to the car.", "D-621", "A lorry changed lane and pushed his car against the railing"),
        "us", "The police and a witness who knows neither side say the same.", "The injury could mix up two claims.", "A short note from legal that the injury is handled apart."),
    "C-1063": _case(
        [("Our customer had stopped to let the other car pass.", "D-633", "I had stopped to let him pass"),
         ("The other driver went on and scraped the car.", "D-633", "He drove on and scraped my car")],
        [("Our driver says exactly the opposite.", "D-634", "I had stopped, not her"),
         ("And nobody else saw it.", "D-631", "Nobody else was there")],
        ("Both cars have a scrape, so the damage alone does not say who moved.", "D-631", "Both cars were scraped along the side"),
        "even", "It is one word against the other.", "There is nothing independent at all.", "Photos of both cars, looked at by a surveyor."),
    "C-1064": _case(
        [("The minibus turned too early and hit a parked car.", "D-643", "The minibus turned too early and hit the parked car"),
         ("Our customer was parked outside the station.", "D-641", "Our customer Farhan Ali was parked outside the station")],
        [("Your photo shows a cab. We drive a minibus. What accident is this?", "D-644", "cab standing against the car")],
        ("The police report names the minibus and its number. It does not need the photo.", "D-643", "Vehicle 2: minibus DM-00-CT-2201"),
        "even", "The police report helps us, but the photo belongs to another accident.", "A wrong photo makes every other paper look doubtful.", "The original photos with the day they were taken."),
}


def for_found_claim(documents: dict[str, str], quote: str) -> dict[str, Any]:
    """A closed claim from the search (finder.py). It has few papers, so the texts are simple."""
    notes, police = documents["claim_notes"], documents.get("police_report")
    return _case(
        [("The notes say what happened, and it was not our customer.", notes, quote)] + ([("The police wrote the same.", police, quote)] if police else []),
        [("Your file was closed long ago. You never wrote to us.", notes, "File closed on")] + ([] if police else [("Only your own notes say this. Nobody independent does.", notes, quote)]),
        ("The accident did not change because the file was closed.", police or notes, quote),
        "us" if police else "even", "The police report and our notes say the same." if police else "There is only one paper, and it is our own.",
        "The claim is old, and nobody asked at that time.", "Photos of the damage." if police else "A police report, a photo or a witness.")
