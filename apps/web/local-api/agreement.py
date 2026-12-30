"""The settlement agreement. PROPOSED by role A. Compliance settles and a manager agrees. The specialist has no part in it.

  1. Compliance takes the offer of the other side, or decides to keep asking for all of it.
  2. Compliance signs the agreement. Nothing goes out yet.
  3. A manager says yes or no. After a yes the letter and the agreement go to the other side.
  4. The other side signs it too, and only then it can pay on the demo page.

The text is fixed, without AI, and it is an example: a lawyer must check it before real use. The signature is a simple electronic one. It keeps
who signed, when, and a code of the exact text, so a later change of the text is found. It is not a certified digital signature."""

from hashlib import sha256
from typing import Any

from agents.negotiation.checks import format_inr

WIDTH, HEIGHT, MOST_NUMBERS = 600, 160, 6000  # the box a person draws in, and how much one drawing may have


def text(case_file: dict[str, Any], amount_minor: int) -> str:
    case, claim, people = case_file["case"], case_file["claim"], case_file["parties"]
    ours = next((p["name"] for p in people if p["role"] == "policyholder"), None)
    them = next((p for p in people if p["role"] == "third_party"), {})
    other = (them.get("name") or "The other side") + (f", insured with {them['insurer']}" if them.get("insurer") else "")
    return (f"Settlement agreement for case {case['id']}, claim {claim['id']}\n\n"
            f"1. The two sides. We are the insurer of {ours or 'our customer'}. The other side is {other}.\n\n"
            f"2. What it is about. The loss on {claim['loss_date']}.\n\n"
            f"3. The amount. The other side pays {format_inr(amount_minor)} in full and final settlement of this claim.\n\n"
            "4. After the payment. When the whole amount has arrived, we ask for nothing more for this loss, and the case is closed.\n\n"
            "5. Without a payment. This agreement does not end the matter until the whole amount has arrived.\n\n"
            "6. Injuries. Money for a person who was hurt is not part of this agreement.\n\n"
            "7. Signatures. Both sides sign electronically.")


def code(said: str) -> str:
    """The code of the exact words. One changed letter gives another code."""
    return sha256(said.encode()).hexdigest()


def drawing(strokes: list[list[int]]) -> list[list[int]] | None:
    """The lines a person drew, each as x, y, x, y. None if they do not fit the box."""
    if sum(map(len, strokes)) > MOST_NUMBERS or any(len(s) < 4 or len(s) % 2 for s in strokes):
        return None
    return strokes if all(0 <= n <= (HEIGHT if i % 2 else WIDTH) for s in strokes for i, n in enumerate(s)) else None


def same_name(typed: str, name: str) -> bool:
    return " ".join(typed.split()).casefold() == " ".join(name.split()).casefold()


def letter_pdf(case_id: str, said: str) -> bytes:
    from report import Report  # needs fpdf2
    doc = Report(f"Settlement letter, case {case_id}")
    for part in said.split("\n\n"):
        doc.say(part, 11, gap=4)
    return bytes(doc.output())


def pdf(a: dict[str, Any], for_us: bool) -> bytes:
    from report import INK, LINE, MUTED, Report  # needs fpdf2
    doc = Report(f"Settlement agreement {a['id']}")
    title, *parts = a["text"].split("\n\n")
    doc.say("Settlement agreement", 20, True, gap=1)
    doc.say(f"{a['id']}. {title.removeprefix('Settlement agreement for ').replace('case', 'Case', 1)}.", color=MUTED, gap=5)
    for part in parts:
        doc.say(part, 11, gap=3)
    for who, signed in (("For us", a["ours"]), ("For the other side", a["theirs"])):
        if doc.will_page_break(50):
            doc.add_page()
        doc.ln(4)
        doc.say(who, 10, True, gap=1)
        if not signed:
            doc.say("Not signed yet.", color=MUTED)
            continue
        if signed["strokes"]:
            x, y, k = doc.l_margin, doc.get_y(), 70 / WIDTH
            doc.set_draw_color(*INK)
            doc.set_line_width(0.5)
            for s in signed["strokes"]:
                for i in range(0, len(s) - 2, 2):
                    doc.line(x + s[i] * k, y + s[i + 1] * k, x + s[i + 2] * k, y + s[i + 3] * k)
            doc.set_draw_color(*LINE)
            doc.set_line_width(0.2)
            doc.set_y(y + HEIGHT * k + 1)
        else:
            doc.say(signed["name"], 16, gap=1)
        doc.say(f"{signed['name']}{', ' + signed['role'] if signed.get('role') else ''}. Signed electronically on {signed['at'][:16].replace('T', ' ')} UTC.", 9, color=MUTED)
    doc.ln(4)
    if for_us and a["check"]:
        doc.say(f"Approved by the manager: {a['check']['name']}, {a['check']['at'][:16].replace('T', ' ')} UTC.", 9, color=MUTED)
    doc.say(f"Code of this text: {a['code']}", 8, color=MUTED)
    return bytes(doc.output())
