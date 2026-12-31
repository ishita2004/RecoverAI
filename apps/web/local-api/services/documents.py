"""The documents service: turns a paper or a scan into page text, with role C's reader. It keeps no file."""

import base64
import binascii
from typing import Any

from documents import azure_reader
from documents.reader import OcrNotAvailable, UnsupportedDocumentType, read_pages
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

import watch

app = FastAPI(title="RecoverAI documents", docs_url=None, redoc_url=None)
watch.page(app)


class Paper(BaseModel):
    document_id: str
    content_type: str
    data: str  # base64


@app.post("/read")
def read(paper: Paper) -> list[dict[str, Any]]:  # not async, so a slow scan does not stop the others
    try:
        return [p.model_dump() for p in read_pages(paper.document_id, base64.b64decode(paper.data, validate=True), paper.content_type)]
    except (UnsupportedDocumentType, OcrNotAvailable) as e:
        raise HTTPException(422, str(e)) from None
    except (binascii.Error, Exception):  # a broken or fake file
        raise HTTPException(422, "This file could not be read.") from None


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok", "note": azure_reader.note()}
