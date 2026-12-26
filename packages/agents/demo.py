"""Run the four agents on the sample claim C-1042 and print what they suggest.

    cd packages
    python -m agents.demo                         # documents as plain text
    python -m agents.demo --scanned               # documents as scanned PDFs, read with OCR
    python -m agents.demo --scanned --save-scans DIR   # also keep the scanned PDFs

Uses prepared model answers unless MODEL_BASE_URL is set, in which case the
configured model is called. Approvals are simulated: in the real system the
worker waits for a person in the web app before moving to the next stage.
"""

import argparse
import asyncio
import json
import os
import sys
from pathlib import Path

from documents import checksum, pages_needing_review, read_pages

from .fixtures import sample_case_file, sample_model_answers, sample_rule_results
from .llm import ScriptedModelClient, set_model_client
from .runtime import AgentRunFailed, Orchestrator, decision_type_for
from .schemas import SCREEN_NAMES, CaseFile, Stage

STAGES = [Stage.detect, Stage.check, Stage.prove, Stage.value]


def scan_and_ocr(case_file: CaseFile, save_dir: Path | None) -> None:
    """Replace each document's text with what OCR reads from a scanned PDF of it."""
    from .fixtures.scans import scanned_pdf

    print("=== Scanning documents and reading them back with OCR ===")
    for document in case_file.documents:
        pdf = scanned_pdf([page.text for page in document.pages])
        if save_dir:
            save_dir.mkdir(parents=True, exist_ok=True)
            (save_dir / f"{document.id}-{document.type}.pdf").write_bytes(pdf)

        pages = read_pages(document.id, pdf, "application/pdf")
        document.pages = pages
        document.checksum = checksum(pdf)
        document.storage_key = f"cases/{case_file.case.id}/{document.id}.pdf"

        check = pages_needing_review(pages)
        print(f"\n{document.id} ({document.type}), {len(pages)} scanned page(s)"
              + (f", a person should check pages {check}" if check else ""))
        for page in pages:
            print(f"  --- page {page.page} (OCR, confidence {page.ocr_confidence_pct}%) ---")
            for line in page.text.splitlines():
                print(f"  {line}")
    if save_dir:
        print(f"\nScanned PDFs saved in {save_dir.resolve()}")
    print()


async def main(scanned: bool, save_dir: Path | None) -> None:
    sys.stdout.reconfigure(encoding="utf-8")  # the ₹ sign on Windows consoles
    if not os.environ.get("MODEL_BASE_URL"):
        set_model_client(ScriptedModelClient(sample_model_answers()))
        print("No MODEL_BASE_URL set: using prepared model answers.\n")

    case_file = sample_case_file()
    rule_results = sample_rule_results()
    if scanned:
        scan_and_ocr(case_file, save_dir)

    orchestrator = Orchestrator()
    for stage in STAGES:
        case_file.case.stage = stage
        try:
            output = await orchestrator.run_next(case_file, rule_results)
        except AgentRunFailed as exc:
            print(f"=== stage {stage}: no usable output, send to a person ===\n{exc}\n")
            continue
        print(f"=== {SCREEN_NAMES[output.agent]} ({output.agent}) at stage {stage} ===")
        print(json.dumps(output.model_dump(mode="json"), indent=2, ensure_ascii=False))
        decision = decision_type_for(output)
        if decision:
            print(f"-> needs a person's decision: {decision} (simulated as approved)")
        print()

    print("Metrics:", orchestrator.metrics.snapshot())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Run the four agents on sample claim C-1042")
    parser.add_argument("--scanned", action="store_true",
                        help="turn the documents into scanned PDFs and read them with OCR")
    parser.add_argument("--save-scans", type=Path, metavar="DIR",
                        help="folder to keep the scanned PDFs in")
    args = parser.parse_args()
    asyncio.run(main(args.scanned, args.save_scans))
