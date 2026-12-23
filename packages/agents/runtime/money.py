"""Showing and finding rupee amounts in text.

This module never calculates an amount. It only formats amounts that came
from `packages/rules`, and finds rupee amounts written in text so the output
check can confirm they match the rule results.
"""

import re

_RUPEE_PATTERN = re.compile(r"(?:₹|\bINR\s?|\bRs\.?\s?)(\d[\d,]*)(?:\.(\d{1,2}))?")


def format_inr(amount_minor: int) -> str:
    """12600000 -> '₹1,26,000'. 12600005 -> '₹1,26,000.05'. Indian digit grouping."""
    if amount_minor < 0:
        return "-" + format_inr(-amount_minor)
    rupees, paise = divmod(amount_minor, 100)
    digits = str(rupees)
    if len(digits) > 3:
        head, tail = digits[:-3], digits[-3:]
        groups = []
        while len(head) > 2:
            groups.insert(0, head[-2:])
            head = head[:-2]
        if head:
            groups.insert(0, head)
        digits = ",".join(groups) + "," + tail
    text = f"₹{digits}"
    if paise:
        text += f".{paise:02d}"
    return text


def rupee_amounts_in(text: str) -> list[int]:
    """Every rupee amount written in `text`, in paise."""
    amounts = []
    for whole, fraction in _RUPEE_PATTERN.findall(text):
        rupees = int(whole.replace(",", ""))
        paise = int((fraction or "0").ljust(2, "0"))
        amounts.append(rupees * 100 + paise)
    return amounts
