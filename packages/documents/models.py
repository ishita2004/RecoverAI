"""Data shapes produced by the document reader."""

from pydantic import BaseModel, ConfigDict, Field


class PageText(BaseModel):
    """The text of one page of one document.

    Every fact an agent extracts must point back to a `document_id` and `page`,
    so the reader always keeps the page number (counted from 1).

    `ocr_confidence_pct` is Tesseract's average word confidence (0 to 100) when
    the page was read with OCR, and None when the text came from a text layer.
    """

    model_config = ConfigDict(extra="forbid")

    document_id: str
    page: int = Field(ge=1)
    text: str
    ocr_confidence_pct: int | None = Field(default=None, ge=0, le=100)
