# packages/documents (Role C)

Turns an uploaded file into page text, keeping page numbers so every fact can cite
`document_id` and `page`.

```python
from documents import read_pages, checksum, pages_needing_ocr, pages_needing_review

pages = read_pages("D-7", file_bytes, "application/pdf")   # list[PageText]
still_empty = pages_needing_ocr(pages)                      # e.g. [] or [3]
to_check = pages_needing_review(pages)                      # empty or low OCR confidence
pages[0].ocr_confidence_pct                                 # e.g. 96, or None for typed text
```

## Image cleanup before OCR

1. Phone photo rotation (EXIF) is applied.
2. Grey scale, and small images are enlarged to about 1800 px wide.
3. Speckle noise is removed and faint scans get their contrast stretched.
4. Pages lying on their side or upside down are turned upright (Tesseract OSD).

Every OCR page gets `ocr_confidence_pct`, Tesseract's average word confidence. The
agents' output check sends facts from pages below `OCR_MIN_CONFIDENCE_PCT` to a person.

| Type | How |
|---|---|
| `text/plain` | pages split on form feed `\f` |
| `application/pdf` with text | text layer read with `pypdf` |
| `application/pdf`, scanned | the page has no text layer, so the images on that page are read with Tesseract OCR |
| `image/*` | Tesseract OCR |

A mixed PDF (some typed pages, some scanned) works page by page. Only pages without
text get OCR.

If OCR is not installed or finds no text, the page comes back empty and
`pages_needing_ocr` lists it. The document is never dropped, so a person can open
the original. `read_pages(..., ocr=False)` skips OCR.

## Install

```bash
pip install pypdf pytesseract Pillow
```

You also need the Tesseract program itself, on PATH or set with `TESSERACT_CMD`.

| Setting | Default | Meaning |
|---|---|---|
| `TESSERACT_CMD` | on PATH | path to the tesseract program |
| `OCR_LANGUAGES` | `eng` | Tesseract languages, e.g. `eng+hin` (language packs must be installed) |
| `OCR_AUTO_ROTATE` | `1` | `0` to skip turning sideways pages upright (needs `osd.traineddata`) |
| `OCR_MIN_CONFIDENCE_PCT` | `60` | pages below this are listed by `pages_needing_review` |

## Limits

- OCR reads the images stored in a scanned page. A page drawn only with vector
  shapes and no text layer (rare) still comes back empty and is listed.
- OCR quality depends on the scan. Every fact an agent cites is checked against
  this page text, and a fact that cannot be found goes to a person.
- The OCR engine for production is still open (it depends on the cloud choice).

The reader never acts on the text. Document text is data only.
