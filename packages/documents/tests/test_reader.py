import io

import pytest

from documents import (
    UnsupportedDocumentType,
    checksum,
    pages_needing_ocr,
    read_pages,
)


def test_text_pages_split_on_form_feed():
    data = "Page one text\fThird party failed   to give way\f".encode()
    pages = read_pages("D-7", data, "text/plain; charset=utf-8")

    assert [p.page for p in pages] == [1, 2, 3]
    assert pages[1].document_id == "D-7"
    assert pages[1].text == "Third party failed to give way"
    assert pages_needing_ocr(pages) == [3]


def test_checksum_is_sha256_hex():
    assert checksum(b"abc") == (
        "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    )


def test_unsupported_type_is_refused():
    with pytest.raises(UnsupportedDocumentType):
        read_pages("D-1", b"x", "application/zip")


def test_pdf_pages_keep_page_numbers():
    pypdf = pytest.importorskip("pypdf")
    writer = pypdf.PdfWriter()
    writer.add_blank_page(width=200, height=200)
    writer.add_blank_page(width=200, height=200)
    buffer = io.BytesIO()
    writer.write(buffer)

    pages = read_pages("D-9", buffer.getvalue(), "application/pdf")

    assert [p.page for p in pages] == [1, 2]
    assert pages_needing_ocr(pages) == [1, 2]


# ---------------------------------------------------------------- scanned PDFs


def _ocr_ready() -> bool:
    try:
        import pytesseract
        pytesseract.get_tesseract_version()
        return True
    except Exception:
        return False


needs_ocr = pytest.mark.skipif(not _ocr_ready(), reason="Tesseract OCR is not installed")


def _scanned_pdf(*page_lines: str) -> bytes:
    """A PDF made only of page images, like a scanner makes: no text layer."""
    from PIL import Image, ImageDraw, ImageFont

    try:
        font = ImageFont.truetype("arial.ttf", 40)
    except OSError:
        font = ImageFont.load_default(size=40)
    images = []
    for line in page_lines:
        image = Image.new("RGB", (1240, 400), "white")
        ImageDraw.Draw(image).text((60, 150), line, fill="black", font=font)
        images.append(image)
    buffer = io.BytesIO()
    images[0].save(buffer, format="PDF", save_all=True, append_images=images[1:], resolution=150)
    return buffer.getvalue()


@needs_ocr
def test_scanned_pdf_pages_are_read_with_ocr():
    pytest.importorskip("pypdf")
    data = _scanned_pdf("Police report Ring Road junction", "Third party failed to give way")

    pages = read_pages("D-7", data, "application/pdf")

    assert [p.page for p in pages] == [1, 2]
    assert "Ring Road" in pages[0].text
    assert "failed to give way" in pages[1].text
    assert pages_needing_ocr(pages) == []


@needs_ocr
def test_scanned_pdf_ocr_can_be_switched_off():
    pytest.importorskip("pypdf")
    pages = read_pages("D-7", _scanned_pdf("Some text"), "application/pdf", ocr=False)
    assert pages_needing_ocr(pages) == [1]


def test_scanned_pdf_without_ocr_installed_is_listed_not_lost(monkeypatch):
    pytest.importorskip("pypdf")
    pytest.importorskip("PIL")
    from documents import reader

    def no_ocr(data):
        raise reader.OcrNotAvailable("not installed")

    monkeypatch.setattr(reader, "_ocr_image", no_ocr)
    pages = read_pages("D-7", _scanned_pdf("Some text", "More text"), "application/pdf")

    assert [p.page for p in pages] == [1, 2]
    assert pages_needing_ocr(pages) == [1, 2]
