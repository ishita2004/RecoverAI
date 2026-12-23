"""Mocks for parts other roles own. Easy to replace.

- `sample_case_file()`   stands in for B's case file from packages/case_model
- `sample_rule_results()` stands in for D's packages/rules results
- `sample_model_answers()` prepared model answers for offline runs
"""

import json
from pathlib import Path
from typing import Any

from documents.models import PageText

from ..schemas import CaseFile, Document

_HERE = Path(__file__).parent


def _load(name: str) -> dict[str, Any]:
    data = json.loads((_HERE / name).read_text(encoding="utf-8"))
    data.pop("_note", None)
    return data


def sample_case_file() -> CaseFile:
    return CaseFile.model_validate(_load("case_file_c1042.json"))


def sample_rule_results() -> dict[str, Any]:
    return _load("rule_results_c1042.json")


def sample_model_answers() -> dict[str, Any]:
    return _load("model_answers_c1042.json")


def add_document(case_file: CaseFile, document_id: str, doc_type: str, *page_texts: str) -> None:
    """Add an invented document (one page per text) to a case file, for tests and evals."""
    case_file.documents.append(Document(
        id=document_id, case_id=case_file.case.id, storage_key=f"test/{document_id}",
        type=doc_type, checksum="test",
        pages=[PageText(document_id=document_id, page=n, text=t)
               for n, t in enumerate(page_texts, start=1)],
    ))
