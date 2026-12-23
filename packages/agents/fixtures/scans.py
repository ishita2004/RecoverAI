"""Makes invented 'scanned' PDFs for tests and the demo.

Each page is only a picture of text (no text layer), like a scanner makes,
so reading it back needs OCR. Needs Pillow.
"""

import io
import textwrap

PAGE_SIZE = (1240, 1754)   # A4 at 150 dpi
MARGIN = 90
LINE_HEIGHT = 56
WRAP_AT = 52


def _font(size: int = 38):
    from PIL import ImageFont

    for name in ("arial.ttf", "DejaVuSans.ttf", "LiberationSans-Regular.ttf"):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    return ImageFont.load_default(size=size)


def scanned_pdf(page_texts: list[str]) -> bytes:
    """One image-only PDF page per text."""
    from PIL import Image, ImageDraw

    font = _font()
    images = []
    for text in page_texts:
        image = Image.new("L", PAGE_SIZE, 255)
        draw = ImageDraw.Draw(image)
        y = MARGIN
        for paragraph in text.splitlines():
            for line in textwrap.wrap(paragraph, WRAP_AT) or [""]:
                draw.text((MARGIN, y), line, fill=0, font=font)
                y += LINE_HEIGHT
        images.append(image)

    buffer = io.BytesIO()
    images[0].save(buffer, format="PDF", save_all=True, append_images=images[1:], resolution=150)
    return buffer.getvalue()
