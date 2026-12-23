"""A scanned police report: OCR gives page text, and the agent's citation is checked against it."""

import io
from asyncio import run

import pytest

from agents.schemas import AgentName, AgentStatus, Document
from documents import pages_needing_ocr, read_pages


def _ocr_ready() -> bool:
    try:
        import pypdf  # noqa: F401
        import pytesseract
        pytesseract.get_tesseract_version()
        return True
    except Exception:
        return False


pytestmark = pytest.mark.skipif(not _ocr_ready(), reason="Tesseract OCR or pypdf is not installed")


def _scanned_police_report() -> bytes:
    from PIL import Image, ImageDraw, ImageFont

    try:
        font = ImageFont.truetype("arial.ttf", 36)
    except OSError:
        font = ImageFont.load_default(size=36)
    pages = [
        ["Police report (demo). Incident at Ring Road junction.", "Vehicle 2 driven by Ravi Sample."],
        ["Officer's findings:", "Third party failed to give way at the junction.",
         "Witness 2 states the signal was amber."],
    ]
    images = []
    for lines in pages:
        image = Image.new("RGB", (1240, 600), "white")
        draw = ImageDraw.Draw(image)
        for n, line in enumerate(lines):
            draw.text((60, 80 + n * 70), line, fill="black", font=font)
        images.append(image)
    buffer = io.BytesIO()
    images[0].save(buffer, format="PDF", save_all=True, append_images=images[1:], resolution=150)
    return buffer.getvalue()


def test_liability_cites_a_page_read_by_ocr(model, orchestrator, case_file, make_input):
    pages = read_pages("D-7", _scanned_police_report(), "application/pdf")
    assert pages_needing_ocr(pages) == []

    case_file.documents = [d for d in case_file.documents if d.id != "D-7"]
    case_file.documents.append(Document(id="D-7", case_id="C-1042", storage_key="cases/C-1042/D-7.pdf",
                                        type="police_report", checksum="scan", pages=pages))

    out = run(orchestrator.run(AgentName.liability, make_input(case_file=case_file)))

    assert out.status == AgentStatus.needs_review
    assert out.evidence[0].document_id == "D-7" and out.evidence[0].page == 2
    # The fact was found on the OCR text, so no "could not confirm" warning was added.
    assert not any("Could not confirm" in c for c in out.conflicts)
