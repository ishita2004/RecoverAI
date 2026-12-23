import io

import pytest

from documents import (
    UnsupportedDocumentType,
    checksum,
    pages_needing_ocr,
    pages_needing_review,
    prepare_image,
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


# ---------------------------------------------------------------- OCR quality


def _text_image(text: str, size=(1240, 300), font_size=40, rotate=0, noise=0, blur=0.0):
    from PIL import Image, ImageDraw, ImageFilter, ImageFont

    try:
        font = ImageFont.truetype("arial.ttf", font_size)
    except OSError:
        font = ImageFont.load_default(size=font_size)
    image = Image.new("L", size, 255)
    ImageDraw.Draw(image).text((40, size[1] // 3), text, fill=0, font=font)
    if noise:
        import random
        rng = random.Random(1)
        pixels = image.load()
        for _ in range(noise):
            pixels[rng.randrange(size[0]), rng.randrange(size[1])] = rng.choice((0, 255))
    if blur:
        image = image.filter(ImageFilter.GaussianBlur(blur))
    if rotate:
        image = image.rotate(rotate, expand=True, fillcolor=255)
    return image


def _png(image) -> bytes:
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()


@needs_ocr
def test_ocr_pages_carry_a_confidence_score():
    pages = read_pages("D-9", _png(_text_image("Third party failed to give way")), "image/png")
    assert pages[0].text == "Third party failed to give way"
    assert pages[0].ocr_confidence_pct >= 80
    assert pages_needing_review(pages) == []


def test_text_layer_pages_have_no_ocr_confidence():
    pages = read_pages("D-1", b"Typed text", "text/plain")
    assert pages[0].ocr_confidence_pct is None


@needs_ocr
def test_small_image_is_enlarged_and_still_read():
    small = _text_image("Vehicle 2 failed to stop", size=(420, 60), font_size=14)
    prepared = prepare_image(small)
    assert prepared.width > small.width * 2

    pages = read_pages("D-9", _png(small), "image/png")
    assert "failed to stop" in pages[0].text


@needs_ocr
def test_sideways_scan_is_turned_upright():
    lines = "\n".join(["Police report. Third party failed to give way at the junction."] * 8)
    from PIL import Image, ImageDraw, ImageFont
    try:
        font = ImageFont.truetype("arial.ttf", 34)
    except OSError:
        font = ImageFont.load_default(size=34)
    page = Image.new("L", (1240, 900), 255)
    ImageDraw.Draw(page).multiline_text((40, 40), lines, fill=0, font=font, spacing=30)
    sideways = page.rotate(90, expand=True, fillcolor=255)

    pages = read_pages("D-7", _png(sideways), "image/png")

    assert "failed to give way" in pages[0].text


@needs_ocr
def test_sideways_scan_is_not_read_when_auto_rotate_is_off(monkeypatch):
    monkeypatch.setenv("OCR_AUTO_ROTATE", "0")
    lines = "\n".join(["Police report. Third party failed to give way at the junction."] * 8)
    from PIL import Image, ImageDraw, ImageFont
    try:
        font = ImageFont.truetype("arial.ttf", 34)
    except OSError:
        font = ImageFont.load_default(size=34)
    page = Image.new("L", (1240, 900), 255)
    ImageDraw.Draw(page).multiline_text((40, 40), lines, fill=0, font=font, spacing=30)
    sideways = page.rotate(90, expand=True, fillcolor=255)

    pages = read_pages("D-7", _png(sideways), "image/png")

    assert "failed to give way" not in pages[0].text


@needs_ocr
def test_noisy_scan_is_cleaned_before_reading():
    noisy = _text_image("Witness 2 states the signal was amber", noise=6000)
    pages = read_pages("D-8", _png(noisy), "image/png")
    assert "signal was amber" in pages[0].text


@needs_ocr
def test_bad_scan_gets_low_confidence_and_needs_review():
    bad = _text_image("Witness 2 states the signal was amber", font_size=22, blur=2.2, noise=9000)
    pages = read_pages("D-8", _png(bad), "image/png")
    assert pages_needing_review(pages, min_confidence_pct=90) == [1]


@needs_ocr
def test_phone_photo_rotation_is_applied():
    from PIL import Image

    upright = _text_image("Third party failed to give way")
    stored = upright.rotate(90, expand=True, fillcolor=255)     # camera stored it turned left
    exif = Image.Exif()
    exif[0x0112] = 6                                              # "rotate 90 to display"
    buffer = io.BytesIO()
    stored.convert("RGB").save(buffer, format="JPEG", exif=exif.tobytes(), quality=95)

    pages = read_pages("D-9", buffer.getvalue(), "image/jpeg")

    assert "failed to give way" in pages[0].text


@needs_ocr
def test_scanned_pdf_page_has_confidence():
    pytest.importorskip("pypdf")
    pages = read_pages("D-7", _scanned_pdf("Third party failed to give way"), "application/pdf")
    assert pages[0].ocr_confidence_pct >= 80
