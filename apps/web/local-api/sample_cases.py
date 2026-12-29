"""Fourteen invented sample cases, so the local app has a realistic queue. Everything here is made up.

What is prepared here: the documents, and the words an AI model would answer about them.
What is NOT prepared: amounts, dates, stages, checks and messages. server.py runs each case through
the real workflow, rules, agents and connectors, and records the decisions listed in `steps`.
The model name saved with every suggestion is "prepared-answers (no AI model)".
"""

import copy
import re
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from typing import Any

from agents.runtime.money import format_inr

POLICY = ("Motor policy wording (demo).\nClause 9 Subrogation: after paying a claim, the insurer may take over the policyholder's "
          "rights to recover the loss from any responsible party.\nNo waiver of recovery applies to this policy.")
CLAUSE_9 = "Clause 9 Subrogation: after paying a claim, the insurer may take over the policyholder's rights to recover the loss"
NO_WAIVER = "No waiver of recovery applies to this policy"


@dataclass
class Step:
    """One thing a person, the other side or the bank did, `days_ago` days before today."""
    days_ago: int
    action: str                 # approve | reply | offer | payment
    text: str                   # reason of the approval, text of the reply, or bank reference
    decision_type: str = ""     # for approve
    amount_minor: int = 0       # for payment and offer
    fault: int | None = None    # the share this person chose, when it is not what the agent may suggest


@dataclass
class Sample:
    id: str
    loss_days_ago: int          # the time limit is 1095 days after the loss (jurisdiction DEMO)
    opened_days_ago: int
    amounts: tuple[int, int, int]   # paid, deductible, salvage, in paise
    chance_pct: int
    cost_minor: int             # cost still to spend
    parties: tuple[str, str, str | None]    # policyholder, third party, third party's insurer
    documents: list[tuple[str, list[str]]]  # type, page texts
    answers: dict[str, dict[str, Any]]      # agent -> prepared model answer
    demand: str                 # letter bodies, with {{amount}} and {{fault_pct}} filled in by the agent
    reply: str
    steps: list[Step]
    target: tuple[str, str]     # ("decision", decision type that waits) or ("stage", stage)
    disputed: tuple[str, ...] = ()  # points in the prepared reply of the other side
    jurisdiction: str = "DEMO"

    def document_id(self, number: int) -> str:
        return f"D-{(int(self.id[2:]) - 1000) * 10 + number}"  # C-1038 has D-381, D-382, ...


def _day(d: date) -> str:
    return f"{d.day} {d:%B %Y}"


def _fact(document_id: str, page: int, fact: str) -> dict[str, Any]:
    return {"document_id": document_id, "page": page, "fact": fact}


def _answers(name, reason, why, clause, right, fault, fault_facts, fault_conflicts, risks, risk_facts, find_conflicts=(), result="eligible") -> dict[str, dict[str, Any]]:
    """Same shape as packages/agents/fixtures/model_answers_c1042.json."""
    return {
        "detection": {"recovery_flag": True, "third_party_name": name, "reason": reason, "evidence": why, "conflicts": list(find_conflicts)},
        "eligibility": {"result": result, "clause": clause, "evidence": right, "conflicts": []},
        "liability": {"third_party_fault_pct": fault, "evidence": fault_facts, "conflicts": list(fault_conflicts)},
        "valuation": {"risks": risks, "evidence": risk_facts, "conflicts": []},
    }


def all_cases(today: date) -> list[Sample]:
    ago = lambda days: _day(today - timedelta(days=days))  # noqa: E731

    def bill(work: str, paid: int, deductible: int, salvage: int = 0) -> tuple[str, list[str]]:
        sold = f"\nDamaged parts were sold for {format_inr(salvage)}." if salvage else ""
        return "repair_bill", [f"Repair bill (demo).\nWork done: {work}.\nTotal: {format_inr(paid + deductible)}.\n"
                               f"Paid by the insurer: {format_inr(paid)}. Paid by the customer: {format_inr(deductible)}.{sold}"]

    policy = ("policy", [POLICY])
    right = lambda doc: [_fact(doc, 1, CLAUSE_9), _fact(doc, 1, NO_WAIVER)]  # noqa: E731

    return [
        Sample("C-1038", 1067, 12, (43500000, 500000, 0), 75, 1500000, ("Farah Qureshi", "Northline Logistics", "Example Fleet Insurance"),
            [("claim_notes", [f"Claim notes CL-1038 (demo).\nOur customer Farah Qureshi was waiting at a red signal on Harbour Flyover on {ago(1067)}.\n"
                              "A truck owned by Northline Logistics hit her car from behind.\nThe truck is insured with Example Fleet Insurance.\n"
                              f"This old file was checked again on {ago(13)}. Nobody had asked the other side to pay."]),
             policy,
             ("police_report", [f"Police report (demo).\nPlace: signal at the end of Harbour Flyover. Date: {ago(1067)}.\n"
                                "Vehicle 1: car driven by Farah Qureshi. Vehicle 2: truck owned by Northline Logistics.",
                                "Officer's findings:\nVehicle 1 was standing still at the red signal.\nThe truck driver failed to stop and hit Vehicle 1 from behind.\n"
                                "The road was dry and the light was good."]),
             ("photo", ["Photo log (demo).\nPhoto 1: boot and rear bumper of the car pushed in.\nPhoto 2: tyre marks behind the car, about four metres long."]),
             bill("new boot, rear bumper, rear lights and chassis repair", 43500000, 500000)],
            _answers("Northline Logistics", "The police report says the truck driver failed to stop and hit our customer's car from behind, so another party caused the loss.",
                     [_fact("D-383", 2, "The truck driver failed to stop and hit Vehicle 1 from behind"), _fact("D-381", 1, "A truck owned by Northline Logistics hit her car from behind")],
                     "Clause 9 Subrogation", right("D-382"), 100,
                     [_fact("D-383", 2, "The truck driver failed to stop and hit Vehicle 1 from behind"), _fact("D-383", 2, "Vehicle 1 was standing still at the red signal")], [],
                     "The proof is strong, because the police found that our customer was standing still. The accident is old, so the other side may ask why the claim comes so late.",
                     [_fact("D-383", 2, "Vehicle 1 was standing still at the red signal")]),
            "Our customer's car was standing still at a red signal on Harbour Flyover. The police found that your insured's truck driver failed to stop and hit it from behind (D-383, page 2). "
            "Your insured was responsible for {{fault_pct}} of the loss.\n\nWe have paid our customer for the damage. We ask you to pay {{amount}}.",
            "Thank you for your reply. The police report records that our customer's car was standing still and that your insured's driver failed to stop (D-383, page 2). "
            "Our position has not changed. We still ask you to pay {{amount}}.",
            [Step(9, "approve", "Clear police finding.", "fault_split")], ("decision", "demand_issue")),

        Sample("C-1031", 520, 74, (31000000, 1000000, 2000000), 65, 1200000, ("Joseph Pinto", "K. Verma", "Demo Mutual Insurance"),
            [("claim_notes", ["Claim notes CL-1031 (demo).\nOur customer Joseph Pinto was driving on Station Road.\n"
                              "He says a car came out of the petrol station and crossed in front of him.\nThe other driver is K. Verma, insured with Demo Mutual Insurance."]),
             policy,
             ("police_report", [f"Police report (demo).\nPlace: petrol station exit, Station Road. Date: {ago(520)}.\nVehicle 1: driven by Joseph Pinto. Vehicle 2: driven by K. Verma.\n"
                                "Vehicle 2 left the petrol station without giving way to traffic on the road.\nVehicle 1 was driving a little above the speed limit."]),
             ("witness_statement", ["Statement of the petrol station attendant (demo).\nThe car leaving our station did not stop at the exit line.\nThe other car braked but could not avoid it."]),
             bill("front bumper, bonnet, radiator and right wing", 31000000, 1000000, 2000000)],
            _answers("K. Verma", "The police report says the other car left the petrol station without giving way, so another driver caused most of the loss.",
                     [_fact("D-313", 1, "Vehicle 2 left the petrol station without giving way to traffic on the road")],
                     "Clause 9 Subrogation", right("D-312"), 80,
                     [_fact("D-313", 1, "Vehicle 2 left the petrol station without giving way to traffic on the road"), _fact("D-314", 1, "The car leaving our station did not stop at the exit line")],
                     ["The police report says our customer was driving a little above the speed limit"],
                     "The other side may point to our customer's speed to lower their share. The attendant's statement supports our claim.",
                     [_fact("D-313", 1, "Vehicle 1 was driving a little above the speed limit")]),
            "Your insured drove out of a petrol station on Station Road without giving way to our customer (D-313, page 1). An attendant saw that your insured did not stop at the exit line (D-314, page 1). "
            "Your insured was responsible for {{fault_pct}} of the loss.\n\nWe have paid our customer for the damage. We ask you to pay {{amount}}.",
            "Thank you for your reply. An attendant who saw the accident states that your insured did not stop at the exit line (D-314, page 1), and the police report says that your insured did not give way (D-313, page 1). "
            "The speed of our customer was already counted when the share of {{fault_pct}} was set.\n\nWe still ask you to pay {{amount}}.",
            [Step(70, "approve", "Both the police and a witness support this.", "fault_split"), Step(66, "approve", "Letter checked.", "demand_issue"),
             Step(2, "offer", "We have read your letter about our insured K. Verma.\nYour customer was driving too fast.\nOur insured says he stopped at the exit line before he drove out.\n"
                            f"To end this matter we offer {format_inr(18000000)}.", amount_minor=18000000)],
            ("decision", "reply_issue"),
            ("their share of the fault, because they say our customer was driving too fast", "that their insured did not stop at the exit line")),

        Sample("C-1019", 905, 118, (8600000, 400000, 0), 80, 500000, ("Lata Kulkarni", "Citywide Cabs", "Sample Commercial Insurance"),
            [("claim_notes", ["Claim notes CL-1019 (demo).\nOur customer Lata Kulkarni was parked on Hill Street.\nA cab above her rolled back down the slope and hit the front of her car.\n"
                              "The cab belongs to Citywide Cabs."]),
             policy,
             ("police_report", [f"Police report (demo).\nPlace: Hill Street. Date: {ago(905)}.\nVehicle 1 was parked and empty.\nThe cab rolled back because the handbrake was not set."]),
             ("photo", ["Photo log (demo).\nPhoto 1: front bumper and left headlight of the parked car broken.\nPhoto 2: cab standing against the car."]),
             bill("front bumper, left headlight and grille", 8600000, 400000)],
            _answers("Citywide Cabs", "The police report says the cab rolled back because the handbrake was not set. Our customer's car was parked.",
                     [_fact("D-193", 1, "The cab rolled back because the handbrake was not set"), _fact("D-191", 1, "A cab above her rolled back down the slope and hit the front of her car")],
                     "Clause 9 Subrogation", right("D-192"), 100,
                     [_fact("D-193", 1, "The cab rolled back because the handbrake was not set"), _fact("D-193", 1, "Vehicle 1 was parked and empty")], [],
                     "The proof is strong, because the car was parked and empty. The cab company may pay in parts.",
                     [_fact("D-193", 1, "Vehicle 1 was parked and empty")]),
            "Our customer's car was parked and empty on Hill Street. The police found that your insured's cab rolled back because the handbrake was not set (D-193, page 1). "
            "Your insured was responsible for {{fault_pct}} of the loss.\n\nWe have paid our customer for the damage. We ask you to pay {{amount}}.",
            "Thank you for your reply. The police found that the handbrake of your insured's cab was not set (D-193, page 1). Our customer's car was parked. We ask you to pay {{amount}}, which is still open.",
            [Step(114, "approve", "The car was parked, so there is no shared fault.", "fault_split"), Step(110, "approve", "Letter checked.", "demand_issue"),
             Step(1, "payment", "NEFT-DEMO-4471", amount_minor=6000000)], ("decision", "payment_mismatch")),

        # DEMO-NORTH is not in packages/rules, so there is no known time limit and legal must look at the case.
        Sample("C-1047", 240, 5, (15500000, 500000, 0), 55, 900000, ("Rohan Desai", "Bluebell Catering", "Example Trade Insurance"),
            [("claim_notes", ["Claim notes CL-1047 (demo).\nOur customer Rohan Desai parked his car at his office.\nA van owned by Bluebell Catering turned too tightly and scraped the whole left side.\n"
                              "He says Bluebell Catering supplies food to his company."]),
             ("policy", ["Motor policy wording (demo).\nClause 9 Subrogation: after paying a claim, the insurer may take over the policyholder's rights to recover the loss from any responsible party.",
                         "Clause 14: recovery is waived for partners of the policyholder's company.\nThe list of partners is kept by the company. No list is attached to this policy."]),
             ("police_report", [f"Police report (demo).\nPlace: office car park, North Gate. Date: {ago(240)}.\nThe van turned too tightly and scraped the parked car.\nThe van driver agreed with this record."]),
             ("photo", ["Photo log (demo).\nPhoto 1: long scrape on both left doors.\nPhoto 2: left mirror broken."]),
             bill("both left doors, left mirror and paint", 15500000, 500000)],
            _answers("Bluebell Catering", "The police report says a catering van scraped our customer's parked car. The policy may not allow recovery from partner companies.",
                     [_fact("D-473", 1, "The van turned too tightly and scraped the parked car"), _fact("D-472", 2, "Clause 14: recovery is waived for partners of the policyholder's company")],
                     "Clause 9 Subrogation", [_fact("D-472", 1, CLAUSE_9)], 100,
                     [_fact("D-473", 1, "The van turned too tightly and scraped the parked car"), _fact("D-473", 1, "The van driver agreed with this record")], [],
                     "The van driver agreed with the police record. The other side may say they are a partner company, which would stop the recovery.",
                     [_fact("D-472", 2, "Clause 14: recovery is waived for partners of the policyholder's company")],
                     ["The policy waives recovery from partners, and the notes say Bluebell Catering supplies the customer's company. No list of partners is attached."]),
            "Our customer's car was parked at his office. The police found that your insured's van turned too tightly and scraped it (D-473, page 1). "
            "Your insured was responsible for {{fault_pct}} of the loss.\n\nWe have paid our customer for the damage. We ask you to pay {{amount}}.",
            "Thank you for your reply. The police report records that your insured's van scraped our customer's parked car, and your insured's driver agreed with that record (D-473, page 1). We still ask you to pay {{amount}}.",
            [], ("decision", "eligibility_unclear"), jurisdiction="DEMO-NORTH"),

        Sample("C-1026", 700, 33, (2700000, 300000, 0), 60, 800000, ("Vikram Shetty", "S. Iyer", None),
            [("claim_notes", ["Claim notes CL-1026 (demo).\nOur customer Vikram Shetty moved to the left lane on Lake Road.\nHe says the car behind was following too closely.\nThe other driver is S. Iyer. No insurer was found."]),
             policy,
             ("police_report", [f"Police report (demo).\nPlace: Lake Road. Date: {ago(700)}.\nVehicle 1 changed lane without signalling.\nThe driver of Vehicle 2 braked late."]),
             bill("rear left wing and paint", 2700000, 300000)],
            _answers("S. Iyer", "The police report says the other driver braked late, so part of the loss may be theirs. Our customer changed lane without signalling.",
                     [_fact("D-263", 1, "The driver of Vehicle 2 braked late"), _fact("D-263", 1, "Vehicle 1 changed lane without signalling")],
                     "Clause 9 Subrogation", right("D-262"), 20,
                     [_fact("D-263", 1, "The driver of Vehicle 2 braked late"), _fact("D-263", 1, "Vehicle 1 changed lane without signalling")],
                     ["Our customer says the car behind was too close, but the police report says our customer did not signal"],
                     "Most of the fault is with our own customer. The other driver has no known insurer, so the money may be hard to collect.",
                     [_fact("D-261", 1, "The other driver is S. Iyer. No insurer was found")]),
            "You were driving behind our customer on Lake Road. The police found that you braked late (D-263, page 1). You were responsible for {{fault_pct}} of the loss.\n\n"
            "We have paid our customer for the damage. We ask you to pay {{amount}}.",
            "Thank you for your reply. The police found that you braked late (D-263, page 1). Only your share of {{fault_pct}} is asked for. We still ask you to pay {{amount}}.",
            [Step(3, "approve", "Mostly our customer's fault.", "fault_split")], ("decision", "write_off")),

        Sample("C-1055", 26, 2, (21200000, 800000, 1500000), 55, 1100000, ("Neha Bhatt", "Nikhil Bose", "Example Motor Insurance"),
            [("claim_notes", ["Claim notes CL-1055 (demo).\nOur customer Neha Bhatt was driving a blue car on the Clock Tower roundabout.\nShe says a white car drove onto the roundabout and hit her left side.\n"
                              "The white car was driven by Nikhil Bose, insured with Example Motor Insurance."]),
             policy,
             ("police_report", [f"Police report (demo).\nPlace: Clock Tower roundabout. Date: {ago(26)}.\nVehicle 1: blue car, Neha Bhatt. Vehicle 2: white car, Nikhil Bose.",
                                "Officer's findings:\nDamage is on the left side of the blue car and the front of the white car.\nA car that enters the roundabout must give way.\nI did not see the accident. Two witnesses gave statements."]),
             ("witness_statement", ["Witness 1, bus passenger (demo).\nThe blue car was already on the roundabout.\nThe white car drove in without slowing down."]),
             ("witness_statement", ["Witness 2, shop owner (demo).\nBoth cars drove onto the roundabout at the same time.\nThe blue car was going fast."]),
             bill("left doors, left wing and side airbags", 21200000, 800000, 1500000)],
            _answers("Nikhil Bose", "One witness says the white car drove onto the roundabout without slowing down. A second witness tells it differently.",
                     [_fact("D-554", 1, "The white car drove in without slowing down"), _fact("D-553", 2, "Damage is on the left side of the blue car and the front of the white car")],
                     "Clause 9 Subrogation", right("D-552"), 60,
                     [_fact("D-554", 1, "The blue car was already on the roundabout"), _fact("D-555", 1, "Both cars drove onto the roundabout at the same time"),
                      _fact("D-553", 2, "A car that enters the roundabout must give way")],
                     ["Witness 1 says our customer was already on the roundabout. Witness 2 says both cars drove on at the same time.", "Witness 2 says our customer was going fast. Witness 1 does not mention it."],
                     "The two witnesses disagree, and the officer did not see the accident. The other side will probably use the second witness to lower their share.",
                     [_fact("D-553", 2, "I did not see the accident. Two witnesses gave statements")]),
            "Our customer was on the Clock Tower roundabout when your insured drove onto it. A witness states that our customer's car was already on the roundabout (D-554, page 1). "
            "A car that enters the roundabout must give way (D-553, page 2). Your insured was responsible for {{fault_pct}} of the loss.\n\nWe have paid our customer for the damage. We ask you to pay {{amount}}.",
            "Thank you for your reply. We have read all the statements. A car that enters the roundabout must give way (D-553, page 2), and a witness saw our customer's car there first (D-554, page 1). We still ask you to pay {{amount}}.",
            [], ("decision", "fault_split")),

        Sample("C-1050", 1003, 48, (28000000, 1000000, 4500000), 70, 900000, ("Gita Mohan", "Redstone Haulage", "Sample Fleet Insurance"),
            [("claim_notes", ["Claim notes CL-1050 (demo).\nOur customer Gita Mohan was driving behind a truck on the Ring Road.\nBricks fell from the truck onto her car.\nThe truck is owned by Redstone Haulage."]),
             policy,
             ("police_report", [f"Police report (demo).\nPlace: Ring Road, near the river bridge. Date: {ago(1003)}.\nVehicle 2: truck owned by Redstone Haulage, carrying bricks.",
                                "Officer's findings:\nThe load of bricks was not tied down.\nVehicle 1 kept a safe distance and could not avoid the bricks."]),
             ("witness_statement", ["Statement of a motorcycle rider (demo).\nI saw bricks sliding off the truck before they fell.\nThere was no cover over the load."]),
             ("photo", ["Photo log (demo).\nPhoto 1: windscreen and bonnet of the car crushed.\nPhoto 2: bricks on the road, no straps on the truck."]),
             bill("windscreen, bonnet, roof and front lights", 28000000, 1000000, 4500000)],
            _answers("Redstone Haulage", "The police report says the load of bricks on the truck was not tied down, so the truck owner caused the loss.",
                     [_fact("D-503", 2, "The load of bricks was not tied down"), _fact("D-501", 1, "Bricks fell from the truck onto her car")],
                     "Clause 9 Subrogation", right("D-502"), 100,
                     [_fact("D-503", 2, "The load of bricks was not tied down"), _fact("D-503", 2, "Vehicle 1 kept a safe distance and could not avoid the bricks"), _fact("D-504", 1, "There was no cover over the load")], [],
                     "The police finding and a witness both support us. The time limit is close, so a slow answer from the other side is a risk.",
                     [_fact("D-504", 1, "I saw bricks sliding off the truck before they fell")]),
            "Bricks fell from your insured's truck onto our customer's car on the Ring Road. The police found that the load of bricks was not tied down and that our customer kept a safe distance (D-503, page 2). "
            "Your insured was responsible for {{fault_pct}} of the loss.\n\nWe have paid our customer for the damage. We ask you to pay {{amount}}.",
            "Thank you for your reply. The police found that the load on your insured's truck was not tied down (D-503, page 2), and a witness saw no cover over it (D-504, page 1). We still ask you to pay {{amount}}.",
            [Step(20, "approve", "The load was not secured.", "fault_split"), Step(9, "approve", "Letter checked.", "demand_issue")], ("stage", "negotiate")),

        Sample("C-1022", 260, 88, (9800000, 500000, 0), 60, 700000, ("Omkar Joshi", "Palmgrove Builders", "Demo Trade Insurance"),
            [("claim_notes", ["Claim notes CL-1022 (demo).\nOur customer Omkar Joshi parked his company car at a building site.\nA forklift reversed into the driver's door.\nThe forklift was used by Palmgrove Builders, the contractor on the site."]),
             ("policy", ["Motor policy wording (demo).\nClause 9 Subrogation: after paying a claim, the insurer may take over the policyholder's rights to recover the loss from any responsible party.",
                         "Clause 12 Waiver of recovery: the insurer will not recover from contractors named in Schedule B.\nSchedule B: Palmgrove Builders."]),
             ("police_report", [f"Police report (demo).\nPlace: building site, Mill Lane. Date: {ago(260)}.\nThe forklift driver did not look behind him while reversing."]),
             bill("driver's door, window and mirror", 9800000, 500000)],
            _answers("Palmgrove Builders", "The police report says the forklift driver did not look behind him while reversing, so another party caused the loss.",
                     [_fact("D-223", 1, "The forklift driver did not look behind him while reversing")],
                     "12, Waiver of recovery", [_fact("D-222", 2, "Clause 12 Waiver of recovery: the insurer will not recover from contractors named in Schedule B"), _fact("D-222", 2, "Schedule B: Palmgrove Builders")],
                     100, [_fact("D-223", 1, "The forklift driver did not look behind him while reversing")], [],
                     "The policy waives recovery from this contractor.", [], result="not_eligible"),
            "", "", [], ("stage", "stopped")),

        Sample("C-1015", 420, 150, (12400000, 600000, 0), 70, 600000, ("Samuel Fernandes", "Anita Rego", "Example Family Insurance"),
            [("claim_notes", ["Claim notes CL-1015 (demo).\nOur customer Samuel Fernandes was driving straight on Temple Road.\nA car coming the other way made a U-turn in front of him.\nThe other driver is Anita Rego."]),
             policy,
             ("police_report", [f"Police report (demo).\nPlace: Temple Road. Date: {ago(420)}.\nVehicle 2 made a U-turn where a sign does not allow it.\nVehicle 1 had its lights off at dusk."]),
             ("photo", ["Photo log (demo).\nPhoto 1: no U-turn sign, clearly visible.\nPhoto 2: front right corner of our customer's car damaged."]),
             bill("front right wing, headlight and suspension", 12400000, 600000)],
            _answers("Anita Rego", "The police report says the other car made a U-turn where a sign does not allow it, so the other driver caused most of the loss.",
                     [_fact("D-153", 1, "Vehicle 2 made a U-turn where a sign does not allow it")],
                     "Clause 9 Subrogation", right("D-152"), 90,
                     [_fact("D-153", 1, "Vehicle 2 made a U-turn where a sign does not allow it"), _fact("D-154", 1, "Photo 1: no U-turn sign, clearly visible")],
                     ["The police report says our customer had his lights off at dusk"],
                     "The other side may point to our customer's lights. The photo of the sign supports our claim.",
                     [_fact("D-153", 1, "Vehicle 1 had its lights off at dusk")]),
            "Your insured made a U-turn on Temple Road where a sign does not allow it, and our customer could not avoid her car (D-153, page 1). A photo shows the sign (D-154, page 1). "
            "Your insured was responsible for {{fault_pct}} of the loss.\n\nWe have paid our customer for the damage. We ask you to pay {{amount}}.",
            "Thank you for your reply. The sign is clearly visible in our photo (D-154, page 1), and the police report names it too (D-153, page 1). Our customer's lights were already counted in the share of {{fault_pct}}.\n\nWe still ask you to pay {{amount}}.",
            [Step(146, "approve", "Sign and police report agree. The lights were off, so not 100%.", "fault_split", fault=90), Step(141, "approve", "Letter checked.", "demand_issue"),
             Step(125, "reply", "We have read your letter about our insured Anita Rego.\nShe did not see any sign that forbids a U-turn."), Step(122, "approve", "The photo answers their point.", "reply_issue"),
             Step(98, "payment", "NEFT-DEMO-2210", amount_minor=7000000), Step(97, "approve", "First part received. The rest stays open.", "payment_mismatch"),
             Step(66, "payment", "NEFT-DEMO-2894", amount_minor=4700000)], ("stage", "closed"), ("that a sign forbids a U-turn there",)),

        Sample("C-1009", 300, 172, (6200000, 300000, 0), 80, 400000, ("Zoya Khan", "Lakeside Bus Service", "Sample Transport Insurance"),
            [("claim_notes", ["Claim notes CL-1009 (demo).\nOur customer Zoya Khan parked her car near the Market Square bus stop.\nA bus hit her right mirror and door when it left the stop.\nThe bus belongs to Lakeside Bus Service."]),
             policy,
             ("police_report", [f"Police report (demo).\nPlace: Market Square. Date: {ago(300)}.\nThe bus driver drove off too close to the parked car.\nThe car was parked correctly."]),
             ("witness_statement", ["Statement of a flower seller (demo).\nThe bus touched the parked car and drove on.\nI wrote down the number of the bus."]),
             bill("right door, right mirror and paint", 6200000, 300000)],
            _answers("Lakeside Bus Service", "The police report says the bus driver drove off too close to the parked car, so another party caused the loss.",
                     [_fact("D-93", 1, "The bus driver drove off too close to the parked car"), _fact("D-91", 1, "A bus hit her right mirror and door when it left the stop")],
                     "Clause 9 Subrogation", right("D-92"), 100,
                     [_fact("D-93", 1, "The bus driver drove off too close to the parked car"), _fact("D-93", 1, "The car was parked correctly")], [],
                     "The proof is strong, because the car was parked correctly and a witness saw the bus.",
                     [_fact("D-94", 1, "The bus touched the parked car and drove on")]),
            "Our customer's car was parked correctly at Market Square. The police found that your insured's bus driver drove off too close to it (D-93, page 1). "
            "Your insured was responsible for {{fault_pct}} of the loss.\n\nWe have paid our customer for the damage. We ask you to pay {{amount}}.",
            "Thank you for your reply. The police found that the car was parked correctly (D-93, page 1). We still ask you to pay {{amount}}.",
            [Step(168, "approve", "Parked car, clear police finding.", "fault_split"), Step(163, "approve", "Letter checked.", "demand_issue"),
             Step(136, "payment", "NEFT-DEMO-1187", amount_minor=6500000)], ("stage", "closed")),

        # The last four show the special situations in cautions.py: one insurer on both sides, an injury, no proof, and papers that do not match.
        Sample("C-1061", 95, 4, (16400000, 600000, 0), 65, 900000, ("Isha Kapoor", "Dev Malhotra", "Sunbird General Insurance"),
            [("claim_notes", ["Claim notes CL-1061 (demo).\nOur customer Isha Kapoor was driving straight on Market Road.\nA car reversed out of a shop and hit her front left side.\n"
                              "The other driver, Dev Malhotra, is also insured with us."]),
             ("policy", ["Motor policy wording (demo).\nInsurer: Sunbird General Insurance\nClause 9 Subrogation: after paying a claim, the insurer may take over the policyholder's "
                         "rights to recover the loss from any responsible party.\nNo waiver of recovery applies to this policy."]),
             ("police_report", [f"Police report (demo).\nPlace: Market Road. Date: {ago(95)}.\nVehicle 1: driven by Isha Kapoor. Vehicle 2: driven by Dev Malhotra.\nVehicle 2 reversed onto the road without looking."]),
             ("photo", ["Photo log (demo).\nPhoto 1: front left door and wing of the car pushed in.\nPhoto 2: the other car standing across the lane."]),
             bill("front left door, wing and paint", 16400000, 600000)],
            _answers("Dev Malhotra", "The police report says the other car reversed onto the road without looking, so the other driver caused the loss.",
                     [_fact("D-613", 1, "Vehicle 2 reversed onto the road without looking")],
                     "Clause 9 Subrogation", right("D-612"), 100,
                     [_fact("D-613", 1, "Vehicle 2 reversed onto the road without looking"), _fact("D-614", 1, "Photo 2: the other car standing across the lane")], [],
                     "The proof is strong, but both drivers are our own customers.",
                     [_fact("D-611", 1, "The other driver, Dev Malhotra, is also insured with us")]),
            "Your insured reversed onto Market Road without looking and hit our customer's car (D-613, page 1). Your insured was responsible for {{fault_pct}} of the loss.\n\n"
            "We have paid our customer for the damage. We ask you to pay {{amount}}.",
            "Thank you for your reply. The police found that your insured reversed onto the road without looking (D-613, page 1). We still ask you to pay {{amount}}.",
            [], ("decision", "eligibility_unclear")),

        Sample("C-1062", 60, 3, (26800000, 1200000, 3000000), 70, 1200000, ("Manoj Pillai", "Greenline Movers", "Example Fleet Insurance"),
            [("claim_notes", ["Claim notes CL-1062 (demo).\nOur customer Manoj Pillai was driving on the river bridge.\nA lorry changed lane and pushed his car against the railing.\n"
                              "His left arm was injured. The hospital bill is not part of this claim."]),
             policy,
             ("police_report", [f"Police report (demo).\nPlace: river bridge. Date: {ago(60)}.\nVehicle 1: driven by Manoj Pillai. Vehicle 2: lorry of Greenline Movers.",
                                "Officer's findings:\nThe lorry changed lane without a signal.\nThe driver of Vehicle 1 was taken to hospital with a broken arm."]),
             ("witness_statement", ["Statement of a cyclist (demo).\nThe lorry moved left without a signal.\nThe car had no room to go anywhere."]),
             bill("left doors, front wing, wheel and steering", 26800000, 1200000, 3000000)],
            _answers("Greenline Movers", "The police report says the lorry changed lane without a signal, so another party caused the loss.",
                     [_fact("D-623", 2, "The lorry changed lane without a signal"), _fact("D-621", 1, "A lorry changed lane and pushed his car against the railing")],
                     "Clause 9 Subrogation", right("D-622"), 100,
                     [_fact("D-623", 2, "The lorry changed lane without a signal"), _fact("D-624", 1, "The car had no room to go anywhere")], [],
                     "The police finding and a witness both support us. The injury is a separate matter.",
                     [_fact("D-624", 1, "The lorry moved left without a signal")]),
            "Your insured's lorry changed lane on the river bridge without a signal and pushed our customer's car against the railing (D-623, page 2). A witness confirms this (D-624, page 1). "
            "Your insured was responsible for {{fault_pct}} of the loss.\n\nThis letter is about the damage to the car only. We have paid our customer for it. We ask you to pay {{amount}}.",
            "Thank you for your reply. The police found that the lorry changed lane without a signal (D-623, page 2). We still ask you to pay {{amount}} for the damage to the car.",
            [], ("decision", "fault_split")),

        Sample("C-1063", 45, 2, (7400000, 400000, 0), 40, 700000, ("Ritu Saxena", "Aman Gill", "Demo Mutual Insurance"),
            [("claim_notes", ["Claim notes CL-1063 (demo).\nOur customer Ritu Saxena and Aman Gill met in a narrow lane behind the old mill.\nBoth cars were scraped along the side.\nNobody else was there."]),
             policy,
             ("policyholder_statement", ["Statement of our customer Ritu Saxena (demo).\nI had stopped to let him pass.\nHe drove on and scraped my car."]),
             ("other_driver_statement", ["Statement of Aman Gill (demo).\nI had stopped, not her.\nShe was in a hurry and scraped my car."]),
             bill("both right doors and paint", 7400000, 400000)],
            _answers("Aman Gill", "Our customer says the other driver drove on and scraped her car. The other driver says the opposite.",
                     [_fact("D-633", 1, "He drove on and scraped my car"), _fact("D-634", 1, "She was in a hurry and scraped my car")],
                     "Clause 9 Subrogation", right("D-632"), 50,
                     [_fact("D-633", 1, "I had stopped to let him pass"), _fact("D-634", 1, "I had stopped, not her")],
                     ["Our customer says she had stopped. The other driver says he had stopped."],
                     "It is one word against the other, so the other side can easily refuse.",
                     [_fact("D-631", 1, "Nobody else was there")]),
            "Your insured and our customer met in a narrow lane, and both cars were scraped. Our customer states that she had stopped to let your insured pass (D-633, page 1). "
            "We propose that your insured carries {{fault_pct}} of the loss.\n\nWe have paid our customer for the damage. We ask you to pay {{amount}}.",
            "Thank you for your reply. Our customer states that she had stopped (D-633, page 1). Nobody else saw the accident, so we only ask for a share of {{fault_pct}}. We still ask you to pay {{amount}}.",
            [], ("decision", "fault_split")),

        Sample("C-1064", 130, 3, (13900000, 600000, 0), 60, 800000, ("Farhan Ali", "Coral Travels", "Sample Transport Insurance"),
            [("claim_notes", ["Claim notes CL-1064 (demo).\nOur customer Farhan Ali was parked outside the station.\nA minibus of Coral Travels hit the front of his car."]),
             policy,
             ("police_report", [f"Police report (demo).\nPlace: railway station. Date: {ago(130)}.\nVehicle 1: car DM-00-AB-1064, parked. Vehicle 2: minibus DM-00-CT-2201.\nThe minibus turned too early and hit the parked car."]),
             ("photo", ["Photo log (demo).\nPhoto 1: front bumper and left headlight of the parked car broken.\nPhoto 2: cab standing against the car."]),
             ("repair_bill", [f"Repair bill (demo).\nVehicle: DM-00-AB-1046.\nWork done: front bumper, grille and both headlights.\nTotal: {format_inr(14500000)}.\n"
                              f"Paid by the insurer: {format_inr(13900000)}. Paid by the customer: {format_inr(600000)}."])],
            _answers("Coral Travels", "The police report says the minibus turned too early and hit the parked car, so another party caused the loss.",
                     [_fact("D-643", 1, "The minibus turned too early and hit the parked car"), _fact("D-641", 1, "A minibus of Coral Travels hit the front of his car")],
                     "Clause 9 Subrogation", right("D-642"), 100,
                     [_fact("D-643", 1, "The minibus turned too early and hit the parked car")], [],
                     "The police finding supports us, but the repair bill names another vehicle.",
                     [_fact("D-645", 1, "Vehicle: DM-00-AB-1046")]),
            "Our customer's car was parked outside the railway station. The police found that your insured's minibus turned too early and hit it (D-643, page 1). "
            "Your insured was responsible for {{fault_pct}} of the loss.\n\nWe have paid our customer for the damage. We ask you to pay {{amount}}.",
            "Thank you for your reply. The police found that your insured's minibus hit the parked car (D-643, page 1). We still ask you to pay {{amount}}.",
            [], ("decision", "fault_split")),
    ]


def answer(sample: Sample, prompt_id: str, user: str) -> dict[str, Any]:
    """The prepared answer for one agent call. The agents check it like any model answer."""
    agent, _, task = prompt_id.partition("-")
    if agent != "negotiation":
        return copy.deepcopy(sample.answers[agent])
    body = sample.reply if task.startswith("reply") else sample.demand
    facts = re.findall(r'"id": "(F-\d+)",\s*"document_id": "([^"]+)",\s*"page": (\d+)', user)
    letter = {"letter_body": f"Dear Sir or Madam,\n\n{body}\n\nYours faithfully,\nRecovery team", "disputed_points": [],
              "fact_ids": [fact for fact, document, page in facts if f"({document}, page {page})" in body]}
    prepared_reply = next((s.text for s in sample.steps if s.action in ("reply", "offer")), None)
    if task.startswith("reply") and prepared_reply and prepared_reply in user:
        document = re.search(r'## Reply from the other side\s+<document id="([^"]+)"', user)[1]
        letter["disputed_points"] = [{"point": p, "document_id": document, "page": 1} for p in sample.disputed]
    return letter


def backdate(sample: Sample, store: Any, extra: Any) -> None:
    """Sample set-up only: moves the times of one finished sample into the past, before the API answers
    its first request. Real events are added after this and keep their real time.

    Each step happens on its own day. What the agents and the worker did after it follows within minutes.
    Approvals keep their real expiry date, so the connectors still accept them. A run keeps its real length.
    """
    midnight = datetime.combine(datetime.now(UTC).date(), time(), UTC)
    days = [sample.opened_days_ago, *(s.days_ago for s in sample.steps)]
    moments = iter([midnight - timedelta(days=d) + timedelta(hours=4, minutes=50 * i) for i, d in enumerate(days)])
    case = store._cases[sample.id]
    undated = list(case["facts"])

    for event in (e for e in store.events if e["case_id"] == sample.id):
        action, details = event["action"], event["details"]
        outside = action in ("claim_imported", "decision_recorded", "payment_received") or (event["actor"] == "other_side" and action != "offer_received")
        clock = next(moments) if outside else clock + timedelta(seconds=20)
        now = event["created_at"] = clock.isoformat()

        if action == "claim_imported":
            extra.created[sample.id] = now
        elif action == "proposal_saved":
            run = next(r for r in extra.runs[sample.id] if r["proposal_id"] == details["proposal_id"])
            length = datetime.fromisoformat(run["finished_at"]) - datetime.fromisoformat(run["started_at"])
            run.update(started_at=(clock - length).isoformat(), finished_at=now)
            store._proposals[details["proposal_id"]]["created_at"] = now
            next(p for p in case["proposals"] if p["id"] == details["proposal_id"])["created_at"] = now
        elif action == "decision_recorded":  # an approval turns the cited evidence into facts
            evidence = {(e["document_id"], e["page"], e["fact"]) for e in store._proposals[details["proposal_id"]]["evidence"]}
            for fact in [f for f in undated if (f["document_id"], f["page"], f["value"]) in evidence]:
                fact["created_at"] = now
                undated.remove(fact)
        elif action == "action_result":
            next(m for m in extra.systems.mailbox.received if m["unique_key"] == details["unique_key"])["received_at"] = now
            if details["action_type"] == "send_demand":
                case["demands"][-1]["sent_at"] = now
        elif action == "offer_received":
            case["offers"][-1]["created_at"] = now
        elif action == "payment_received":
            next(p for p in case["payments"] if p["id"] == details["payment_id"])["created_at"] = now
        elif action == "stage_changed" and details["stage"] in ("closed", "stopped"):
            extra.closed[sample.id] = now
