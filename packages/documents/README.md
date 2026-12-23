# packages/documents (Role C)

Turns an uploaded file into page text, keeping page numbers so every fact can cite
`document_id` and `page`.

```python
from documents import read_pages, checksum, pages_needing_ocr

pages = read_pages("D-7", file_bytes, "application/pdf")   # list[PageText]
still_empty = pages_needing_ocr(pages)                      # e.g. [] or [3]
```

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

## Limits

- OCR reads the images stored in a scanned page. A page drawn only with vector
  shapes and no text layer (rare) still comes back empty and is listed.
- OCR quality depends on the scan. Every fact an agent cites is checked against
  this page text, and a fact that cannot be found goes to a person.
- The OCR engine for production is still open (it depends on the cloud choice).

The reader never acts on the text. Document text is data only.
