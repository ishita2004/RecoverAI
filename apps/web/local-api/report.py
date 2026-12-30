"""The case report as a PDF. Every amount and every score comes in ready-made. Nothing is calculated here."""

import logging
from datetime import datetime
from pathlib import Path
from typing import Any

from fpdf import FPDF
from fpdf.enums import TableBordersLayout
from fpdf.fonts import FontFace

from agents.runtime.money import format_inr
from insights import NAMES, label

logging.getLogger("fontTools").setLevel(logging.ERROR)  # it reports every unused part of a font

# The first font found is used. They all have the ₹ sign. Without one, the report says "Rs".
FONTS = [("C:/Windows/Fonts/segoeui.ttf", "C:/Windows/Fonts/segoeuib.ttf"), ("C:/Windows/Fonts/arial.ttf", "C:/Windows/Fonts/arialbd.ttf"),
         ("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"),
         ("/System/Library/Fonts/Supplemental/Arial.ttf", "/System/Library/Fonts/Supplemental/Arial Bold.ttf")]
INK, MUTED, LINE, SOFT = (19, 33, 29), (85, 100, 95), (223, 229, 224), (243, 245, 242)
LEVELS = {"high": (29, 107, 65), "medium": (143, 58, 8), "low": (163, 42, 32)}
STAGES = {"detect": "Find", "check": "Check", "prove": "Prove", "value": "Value", "demand": "Ask", "negotiate": "Ask", "payment": "Collect"}
MONEY = {"paid": "We paid the customer", "deductible": "Customer's own share (deductible)", "salvage": "Salvage value", "loss": "Total loss",
         "our_share": "Our share of the fault", "recovered": "Already recovered", "recoverable": "We can ask for", "chance": "Chance it does not succeed",
         "remaining_cost": "Cost still to spend", "expected_net": "We expect to keep"}
MATCH = {"exact": "Word for word", "close": "In other words", "missing": "Not found, check by hand"}
DECIDED = {"approve": "Approved", "change": "Approved with a change", "reject": "Rejected"}


def answer(agent: str, output: dict[str, Any]) -> str:
    p = output["proposal"]
    if output["status"] == "blocked":
        return "Could not finish."
    if agent == "detection":
        return p["reason"]
    if agent == "eligibility":
        return label(p["result"]) + (f". {p['clause']}" if p.get("clause") else "")
    if agent == "liability":
        return f"The other side was {p['third_party_fault_pct']}% at fault."
    if agent == "valuation":
        return f"{label(p['recommendation'])}. {p['explanation']}"
    if agent == "negotiation":
        return f"{label(p['kind'])} letter for {format_inr(p['amount_minor'])}."
    return f"{label(p['match'])} payment. Still owed: {format_inr(p['balance_minor'])}."


class Report(FPDF):
    def __init__(self, title: str) -> None:
        super().__init__(format="A4")
        self.name = title
        self.unicode = False
        for normal, bold in FONTS:
            if Path(normal).exists() and Path(bold).exists():
                self.add_font("body", "", normal)
                self.add_font("body", "B", bold)
                self.unicode = True
                break
        self.family = "body" if self.unicode else "helvetica"
        self.set_margins(18, 18)
        self.set_auto_page_break(True, 20)
        self.set_title(title)
        self.set_draw_color(*LINE)
        self.add_page()

    def text_of(self, text: str) -> str:
        return text if self.unicode else text.replace("₹", "Rs ").encode("latin-1", "replace").decode("latin-1")

    def footer(self) -> None:
        self.set_y(-14)
        self.style(8, color=MUTED)
        self.cell(0, 5, self.text_of(f"{self.name}. Page {self.page_no()} of {{nb}}"))

    def style(self, size: float, bold: bool = False, color: tuple = INK) -> None:
        self.set_font(self.family, "B" if bold else "", size)
        self.set_text_color(*color)

    def say(self, text: str, size: float = 10, bold: bool = False, color: tuple = INK, gap: float = 1.5) -> None:
        self.style(size, bold, color)
        self.multi_cell(0, size * 0.5, self.text_of(text), align="L", new_x="LMARGIN", new_y="NEXT")
        self.ln(gap)

    def heading(self, text: str) -> None:
        if self.will_page_break(30):  # never leave a heading alone at the end of a page
            self.add_page()
        self.ln(5)
        self.say(text, 13, True)

    def rows(self, head: list[str], rows: list[list[str]], widths: tuple[int, ...], right: int | None = None) -> None:
        self.style(9)
        align = tuple("RIGHT" if i == right else "LEFT" for i in range(len(head)))
        with self.table(col_widths=widths, text_align=align, line_height=4.8, padding=1.4, borders_layout=TableBordersLayout.HORIZONTAL_LINES,
                        headings_style=FontFace(emphasis="BOLD", color=MUTED, fill_color=SOFT)) as table:
            for row in [head, *rows]:
                table.row([self.text_of(str(c)) for c in row])


def when(iso: str | None) -> str:
    return iso[:16].replace("T", " ") if iso else ""


def build(case: dict[str, Any], insights: dict[str, Any], proposals: list[dict[str, Any]], valuation: dict[str, Any], extras: dict[str, Any], events: list[dict[str, Any]],
          documents: list[dict[str, Any]], people: dict[str, str], decisions: dict[str, str], now: datetime) -> bytes:
    """`people` gives the name for a user id, `decisions` the title for a decision type. `events` are oldest first."""
    pdf = Report(f"RecoverAI case report {case['id']}")
    other = next((p for p in case["parties"] if p["role"] == "third_party"), None)
    by_id = {p["id"]: p for p in proposals}

    pdf.say("RecoverAI", 10, True, MUTED, 0)
    pdf.say(f"Case report {case['id']}" + (f", {other['name']}" if other else ""), 20, True, gap=1)
    pdf.say(f"Claim {case['claim_id']}. Made on {now:%Y-%m-%d %H:%M} UTC.", color=MUTED, gap=4)
    stage = {"closed": "Closed", "stopped": "Stopped"}.get(case["stage"]) or f"Open, at the step {STAGES[case['stage']]}"
    fault = case["third_party_fault_pct"]
    money = lambda v: "Not valued yet" if v is None else format_inr(v)  # noqa: E731
    pdf.rows(["Summary", ""], [
        ["Status", stage], ["Other side", (other["name"] + (f", insured with {other['insurer']}" if other["insurer"] else "")) if other else "Not known"],
        ["Other side's fault", "Not confirmed by a person" if fault is None else f"{fault}%, confirmed by a person"],
        ["Still recoverable", money(case["recoverable_minor"])], ["Recovered so far", format_inr(case["recovered_minor"])],
        ["Time limit", case["limitation_date"] or "Not known"]], (35, 65))

    pdf.heading("How strong is the evidence?")
    if c := insights["confidence"]:
        pdf.say(f"{label(c['level'])}: {c['score']} out of 100", 16, True, LEVELS[c["level"]])
        pdf.rows(["Check", "Result", "Points"], [[r["label"], r["detail"], f"{r['points']} of {r['max_points']}"] for r in c["checks"]], (42, 43, 15), right=2)
        pdf.ln(2)
    else:
        pdf.say(insights["no_score_reason"])
    pdf.say("Fixed checks work out this score from the documents. It is not the AI's own opinion, and it is not the chance of getting the money back.", 9, color=MUTED)

    if insights["cautions"]:
        pdf.heading("Special situations")
        for c in insights["cautions"]:
            pdf.say(f"{c['title']} ({c['who']})", bold=True, gap=0.5)
            pdf.say(f"{c['text']} {c['action']}")

    if insights["notes"]:
        pdf.heading("What stands out")
        for n in insights["notes"]:
            pdf.say(("Look at this: " if n["tone"] == "warn" else "") + n["text"], bold=n["tone"] == "warn")

    if insights["agents"]:
        pdf.heading("What each agent found")
        pdf.rows(["Agent", "Answer", "Sources", "Disagreements"], [[NAMES[a["agent"]], answer(a["agent"], by_id[a["proposal_id"]]["output"]),
                 len(a["sources"]) or "Fixed rules" if a["agent"] == "payment" else len(a["sources"]), len(a["conflicts"])] for a in insights["agents"]], (11, 58, 14, 17))

    sources = list({(s["document_id"], s["page"], s["fact"]): s for a in insights["agents"] for s in a["sources"]}.values())
    if sources:
        pdf.heading("Sources")
        pdf.rows(["Fact", "Where", "Check"], [[s["fact"], f"{label(s['type'])} {s['document_id']}, page {s['page']}", MATCH[s["match"]]] for s in sources], (56, 25, 19))

    pdf.heading("The money")
    pdf.rows(["Line", "Amount"], [[MONEY.get(x["key"], label(x["key"])), format_inr(x["amount_minor"])] for x in valuation["lines"]], (70, 30), right=1)
    pdf.ln(2)
    pdf.say("Fixed rules calculate these amounts, not the AI." + (f" Chance of success used: {valuation['probability_pct']}%." if valuation["probability_pct"] is not None else ""), 9, color=MUTED)

    if offer := extras["offer"]:
        state = {"open": "Waiting for our answer", "chosen": "A settlement waits for compliance or the manager", "accepted": "Agreed"}[offer["status"]]
        pdf.heading("Offer of the other side")
        pdf.rows(["Line", "Value"], [["Offer", format_inr(offer["amount_minor"])], ["State", state], ["We give up", format_inr(offer["gives_up_minor"])],
                 ["We expect to keep if we go on", format_inr(offer["keep_asking"]["expected_net_minor"])]], (70, 30), right=1)
    if injury := extras["injury"]:
        pdf.heading("Injury money, kept apart")
        pdf.say(f"We paid {format_inr(injury['paid_minor'])} for an injury. It is not part of the amounts above. "
                + {None: "Legal has not decided yet.", "follow_up": "Legal decided to follow it up as its own case.", "leave_out": "Legal decided to leave it out."}[injury["decision"]])

    pdf.heading("Decisions by people")
    made = [e for e in events if e["action"] == "decision_recorded" and e["details"].get("proposal_id") in by_id]
    if made:
        pdf.rows(["When (UTC)", "Who", "Decision", "Reason"], [[when(e["created_at"]), people.get(e["actor"], e["actor"]),
                 f"{decisions.get(by_id[e['details']['proposal_id']]['decision_type'], 'Suggestion')}: {DECIDED[e['details']['decision']].lower()}",
                 e["details"].get("reason") or "None given"] for e in made], (19, 21, 34, 26))
    else:
        pdf.say("No person has decided anything yet.")
    if case["demands"] or case["payments"]:
        pdf.heading("Demands and payments")
        pdf.rows(["What", "Status", "Amount"], [[f"Demand {d['id']}, sent {when(d['sent_at']) or 'not yet'}", label(d["status"]), format_inr(d["amount_minor"])] for d in case["demands"]]
                 + [[f"Payment {p['id']}, bank reference {p['bank_reference']}", label(p["match_status"]), format_inr(p["amount_minor"])] for p in case["payments"]], (56, 22, 22), right=2)

    pdf.heading("Documents in this case")
    if documents:
        pdf.rows(["Document", "Type", "Pages"], [[d["id"], label(d["type"]), len(d["pages"])] for d in documents], (25, 60, 15), right=2)
    else:
        pdf.say("There are no documents yet.")
    pdf.ln(2)
    pdf.say("The AI suggests and people decide. Read the original documents before you rely on this report.", 9, color=MUTED)
    return bytes(pdf.output())
