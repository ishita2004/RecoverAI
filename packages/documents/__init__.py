"""RecoverAI document reader (Role C)."""

from .models import PageText
from .reader import (
    OcrNotAvailable,
    UnsupportedDocumentType,
    checksum,
    normalise_text,
    pages_needing_ocr,
    read_pages,
)

__all__ = [
    "OcrNotAvailable",
    "PageText",
    "UnsupportedDocumentType",
    "checksum",
    "normalise_text",
    "pages_needing_ocr",
    "read_pages",
]
