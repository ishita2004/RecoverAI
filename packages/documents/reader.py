"""Document reader: turns an uploaded file into page text.

Supported:
- text/plain: pages are separated by a form feed character (\\f).
- application/pdf: text layer read with pypdf (optional dependency). A page
  without a text layer is a scan: the page's embedded images are read with
  OCR, so scanned police reports and letters also get page text.
- image/*: OCR with Tesseract (optional dependency, pytesseract + Pillow).

Scans and photos are read by Azure AI Document Intelligence first, when it is set
up (see azure_reader.py). Tesseract reads them when it is not, or does not answer.

Before OCR each image is cleaned up: phone rotation fixed, grey scale,
small images enlarged, noise removed, contrast stretched, and pages lying on
their side turned upright. Each OCR page gets `ocr_confidence_pct`.

If OCR is not installed or finds nothing, the page is returned with empty
text. `pages_needing_ocr` lists empty pages; `pages_needing_review` also
lists pages read with low confidence, so a person can look at the original.
The OCR engine for production is an open question (see handoffs/c-phase-3.md).

Settings:
- TESSERACT_CMD           path to the tesseract program, if it is not on PATH
- OCR_LANGUAGES           Tesseract languages, default "eng" (e.g. "eng+hin")
- OCR_AUTO_ROTATE         "1" (default) to turn sideways pages upright, "0" to skip
- OCR_MIN_CONFIDENCE_PCT  default 60: pages below it need a person's check

The reader never interprets the text. Text inside documents is data only.
"""

import hashlib
import io
import logging
import os
import re
from dataclasses import dataclass

from . import azure_reader
from .models import PageText

log = logging.getLogger("recoverai.documents")

_TARGET_WIDTH = 1800      # small images are enlarged to about this width before OCR
_MAX_SCALE = 3


class UnsupportedDocumentType(ValueError):
    pass


class OcrNotAvailable(RuntimeError):
    pass


@dataclass(frozen=True)
class OcrResult:
    text: str
    confidence_pct: int | None   # None when no words were found
    word_count: int = 0


def checksum(data: bytes) -> str:
    """SHA-256 of the file bytes, as lowercase hex. Matches `documents.checksum`."""
    return hashlib.sha256(data).hexdigest()


def normalise_text(text: str) -> str:
    """Remove null characters and collapse runs of spaces, keep line breaks."""
    text = text.replace("\x00", "")
    lines = [re.sub(r"[ \t]+", " ", line).strip() for line in text.splitlines()]
    return "\n".join(line for line in lines if line).strip()


def ocr_min_confidence_pct() -> int:
    return int(os.environ.get("OCR_MIN_CONFIDENCE_PCT", "60"))


def read_pages(document_id: str, data: bytes, content_type: str, ocr: bool = True) -> list[PageText]:
    """Return one PageText per page, numbered from 1.

    `ocr=False` skips OCR of scanned PDF pages (they come back empty).
    """
    content_type = content_type.split(";")[0].strip().lower()

    if content_type == "text/plain":
        results = [OcrResult(t, None) for t in data.decode("utf-8", errors="replace").split("\f")]
    elif content_type == "application/pdf":
        results = _pdf_pages(document_id, data, ocr)
    elif content_type.startswith("image/"):
        results = [_ocr_image(data)]
    else:
        raise UnsupportedDocumentType(f"Cannot read documents of type {content_type!r}")

    return [
        PageText(document_id=document_id, page=number, text=normalise_text(result.text),
                 ocr_confidence_pct=result.confidence_pct)
        for number, result in enumerate(results, start=1)
    ]


def pages_needing_ocr(pages: list[PageText]) -> list[int]:
    """Page numbers that came back without any text."""
    return [p.page for p in pages if not p.text]


def pages_needing_review(pages: list[PageText], min_confidence_pct: int | None = None) -> list[int]:
    """Pages a person should check: no text, or OCR confidence below the minimum."""
    minimum = ocr_min_confidence_pct() if min_confidence_pct is None else min_confidence_pct
    return [p.page for p in pages
            if not p.text or (p.ocr_confidence_pct is not None and p.ocr_confidence_pct < minimum)]


# ---------------------------------------------------------------- PDF


def _pdf_pages(document_id: str, data: bytes, ocr: bool) -> list[OcrResult]:
    try:
        from pypdf import PdfReader
    except ImportError as exc:  # pragma: no cover - depends on environment
        raise UnsupportedDocumentType("PDF support needs the 'pypdf' package") from exc

    results = []
    for number, page in enumerate(PdfReader(io.BytesIO(data)).pages, start=1):
        text = page.extract_text() or ""
        if text.strip() or not ocr:
            results.append(OcrResult(text, None))
        else:
            results.append(_ocr_scanned_pdf_page(document_id, number, page))
    return results


def _ocr_scanned_pdf_page(document_id: str, number: int, page) -> OcrResult:
    """OCR every image on a PDF page that has no text layer.

    A scanner stores each page as one image (sometimes a few strips), so we
    read the images in order and join their text.
    """
    try:
        images = list(page.images)
    except Exception as exc:  # broken or unusual image data in the PDF
        log.warning("%s page %d: could not read images: %s", document_id, number, exc)
        return OcrResult("", None)

    parts: list[OcrResult] = []
    for image in images:
        try:
            parts.append(_ocr_image(image.data))
        except OcrNotAvailable:
            log.warning("%s page %d is scanned but OCR is not installed", document_id, number)
            return OcrResult("", None)
        except Exception as exc:  # one bad image should not stop the document
            log.warning("%s page %d: OCR failed on %s: %s", document_id, number, image.name, exc)
    return _combine(parts)


def _combine(parts: list[OcrResult]) -> OcrResult:
    """Join the text of several images; confidence weighted by number of words."""
    words = sum(p.word_count for p in parts)
    text = "\n".join(p.text for p in parts if p.text)
    if not words:
        return OcrResult(text, None)
    confidence = round(sum((p.confidence_pct or 0) * p.word_count for p in parts) / words)
    return OcrResult(text, confidence, words)


# ---------------------------------------------------------------- OCR


def _ocr_image(data: bytes) -> OcrResult:
    if (found := azure_reader.read_image(data)) is not None:
        return OcrResult(*found)
    try:
        import pytesseract
        from PIL import Image
    except ImportError as exc:
        raise OcrNotAvailable("Image OCR needs 'pytesseract' and 'Pillow'") from exc

    if os.environ.get("TESSERACT_CMD"):
        pytesseract.pytesseract.tesseract_cmd = os.environ["TESSERACT_CMD"]
    try:
        image = prepare_image(Image.open(io.BytesIO(data)))
        return _read_words(image, os.environ.get("OCR_LANGUAGES", "eng"))
    except pytesseract.TesseractNotFoundError as exc:
        raise OcrNotAvailable("The tesseract program is not installed or not on PATH") from exc


def prepare_image(image):
    """Clean up a scan or phone photo so OCR reads it better."""
    from PIL import ImageFilter, ImageOps

    image = ImageOps.exif_transpose(image)          # phone photos store their rotation separately
    image = image.convert("L")                       # grey scale
    if image.width < _TARGET_WIDTH:                  # small text reads badly: enlarge
        scale = min(_MAX_SCALE, _TARGET_WIDTH / image.width)
        image = image.resize((round(image.width * scale), round(image.height * scale)))
    image = image.filter(ImageFilter.MedianFilter(3))  # remove speckle noise
    image = ImageOps.autocontrast(image, cutoff=1)   # faint scans: stretch contrast
    if os.environ.get("OCR_AUTO_ROTATE", "1") != "0":
        image = _turn_upright(image)
    return image


def _turn_upright(image):
    """Turn a page lying on its side or upside down. Needs Tesseract's 'osd' data."""
    import pytesseract

    try:
        info = pytesseract.image_to_osd(image, output_type=pytesseract.Output.DICT)
    except pytesseract.TesseractError:
        return image  # too little text to tell, or no osd data installed
    angle = int(info.get("rotate", 0))
    if angle and float(info.get("orientation_conf", 0)) >= 1.0:
        return image.rotate(-angle, expand=True, fillcolor=255)
    return image


def _read_words(image, languages: str) -> OcrResult:
    """OCR with per-word confidence, rebuilding the lines in reading order."""
    import pytesseract

    data = pytesseract.image_to_data(image, lang=languages, output_type=pytesseract.Output.DICT)
    lines: dict[tuple[int, int, int], list[str]] = {}
    confidences = []
    for i, word in enumerate(data["text"]):
        word = (word or "").strip()
        if not word:
            continue
        key = (data["block_num"][i], data["par_num"][i], data["line_num"][i])
        lines.setdefault(key, []).append(word)
        confidence = float(data["conf"][i])
        if confidence >= 0:
            confidences.append(confidence)

    text = "\n".join(" ".join(words) for words in lines.values())
    if not confidences:
        return OcrResult(text, None)
    return OcrResult(text, round(sum(confidences) / len(confidences)), len(confidences))
