"""RecoverAI document reader (Role C)."""

from .models import PageText
from .reader import (
    OcrNotAvailable,
    UnsupportedDocumentType,
    checksum,
    normalise_text,
    pages_needing_ocr,
    pages_needing_review,
    prepare_image,
    read_pages,
)

__all__ = [
    "OcrNotAvailable",
    "PageText",
    "UnsupportedDocumentType",
    "checksum",
    "normalise_text",
    "pages_needing_ocr",
    "pages_needing_review",
    "prepare_image",
    "read_pages",
]
