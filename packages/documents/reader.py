"""Document reader: turns an uploaded file into page text.

Supported:
- text/plain: pages are separated by a form feed character (\\f).
- application/pdf: text layer read with pypdf (optional dependency). A page
  without a text layer is a scan: the page's embedded images are read with
  OCR, so scanned police reports and letters also get page text.
- image/*: OCR with Tesseract (optional dependency, pytesseract + Pillow).

If OCR is not installed or finds nothing, the page is returned with empty
text and `pages_needing_ocr` lists it, so a person can look at the original.
The OCR engine for production is an open question (see handoffs/c-phase-3.md).

Settings:
- TESSERACT_CMD   path to the tesseract program, if it is not on PATH
- OCR_LANGUAGES   Tesseract languages, default "eng" (e.g. "eng+hin")

The reader never interprets the text. Text inside documents is data only.
"""

import hashlib
import io
import logging
import os
import re

from .models import PageText

log = logging.getLogger("recoverai.documents")


class UnsupportedDocumentType(ValueError):
    pass


class OcrNotAvailable(RuntimeError):
    pass


def checksum(data: bytes) -> str:
    """SHA-256 of the file bytes, as lowercase hex. Matches `documents.checksum`."""
    return hashlib.sha256(data).hexdigest()


def normalise_text(text: str) -> str:
    """Remove null characters and collapse runs of spaces, keep line breaks."""
    text = text.replace("\x00", "")
    lines = [re.sub(r"[ \t]+", " ", line).strip() for line in text.splitlines()]
    return "\n".join(line for line in lines if line).strip()


def read_pages(document_id: str, data: bytes, content_type: str, ocr: bool = True) -> list[PageText]:
    """Return one PageText per page, numbered from 1.

    `ocr=False` skips OCR of scanned PDF pages (they come back empty).
    """
    content_type = content_type.split(";")[0].strip().lower()

    if content_type == "text/plain":
        raw_pages = data.decode("utf-8", errors="replace").split("\f")
    elif content_type == "application/pdf":
        raw_pages = _pdf_pages(document_id, data, ocr)
    elif content_type.startswith("image/"):
        raw_pages = [_ocr_image(data)]
    else:
        raise UnsupportedDocumentType(f"Cannot read documents of type {content_type!r}")

    return [
        PageText(document_id=document_id, page=number, text=normalise_text(text))
        for number, text in enumerate(raw_pages, start=1)
    ]


def pages_needing_ocr(pages: list[PageText]) -> list[int]:
    """Page numbers that came back without any text."""
    return [p.page for p in pages if not p.text]


def _pdf_pages(document_id: str, data: bytes, ocr: bool) -> list[str]:
    try:
        from pypdf import PdfReader
    except ImportError as exc:  # pragma: no cover - depends on environment
        raise UnsupportedDocumentType("PDF support needs the 'pypdf' package") from exc

    texts = []
    for number, page in enumerate(PdfReader(io.BytesIO(data)).pages, start=1):
        text = page.extract_text() or ""
        if not text.strip() and ocr:
            text = _ocr_scanned_pdf_page(document_id, number, page)
        texts.append(text)
    return texts


def _ocr_scanned_pdf_page(document_id: str, number: int, page) -> str:
    """OCR every image on a PDF page that has no text layer.

    A scanner stores each page as one image (sometimes a few strips), so we
    read the images in order and join their text.
    """
    try:
        images = list(page.images)
    except Exception as exc:  # broken or unusual image data in the PDF
        log.warning("%s page %d: could not read images: %s", document_id, number, exc)
        return ""

    parts = []
    for image in images:
        try:
            parts.append(_ocr_image(image.data))
        except OcrNotAvailable:
            log.warning("%s page %d is scanned but OCR is not installed", document_id, number)
            return ""
        except Exception as exc:  # one bad image should not stop the document
            log.warning("%s page %d: OCR failed on %s: %s", document_id, number, image.name, exc)
    return "\n".join(parts)


def _ocr_image(data: bytes) -> str:
    try:
        import pytesseract
        from PIL import Image
    except ImportError as exc:
        raise OcrNotAvailable("Image OCR needs 'pytesseract' and 'Pillow'") from exc

    if os.environ.get("TESSERACT_CMD"):
        pytesseract.pytesseract.tesseract_cmd = os.environ["TESSERACT_CMD"]
    try:
        return pytesseract.image_to_string(
            Image.open(io.BytesIO(data)), lang=os.environ.get("OCR_LANGUAGES", "eng")
        )
    except pytesseract.TesseractNotFoundError as exc:
        raise OcrNotAvailable("The tesseract program is not installed or not on PATH") from exc
