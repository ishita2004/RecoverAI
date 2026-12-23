"""Data shapes produced by the document reader."""

from pydantic import BaseModel, ConfigDict, Field


class PageText(BaseModel):
    """The text of one page of one document.

    Every fact an agent extracts must point back to a `document_id` and `page`,
    so the reader always keeps the page number (counted from 1).
    """

    model_config = ConfigDict(extra="forbid")

    document_id: str
    page: int = Field(ge=1)
    text: str
