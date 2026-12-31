"""Azure Document Intelligence as the first reader of scans. No test talks to Azure: the answers are made here."""

import httpx
import pytest

from documents import azure_reader, reader

HOST = "https://demo.cognitiveservices.azure.com"
READY = {"status": "succeeded", "analyzeResult": {"pages": [{"lines": [{"content": "Red signal"}, {"content": "was passed"}],
         "words": [{"content": w, "confidence": c} for w, c in (("Red", 1.0), ("signal", 0.9), ("was", 0.8), ("passed", 0.9))]}]}}


@pytest.fixture
def azure(monkeypatch):
    """Answers in turn. Returns the requests that were sent."""
    monkeypatch.setenv("AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT", HOST + "/")
    monkeypatch.setenv("AZURE_DOCUMENT_INTELLIGENCE_KEY", "secret-key")
    monkeypatch.setattr(azure_reader, "_state", {"read": 0, "failed": 0, "rest_until": 0.0, "problem": ""})
    monkeypatch.setattr(azure_reader.time, "sleep", lambda s: None)
    real = httpx.Client
    sent = []

    def use(*answers):
        left = list(answers)

        def answer(request):
            sent.append(request)
            a = left.pop(0)
            if isinstance(a, Exception):
                raise a
            return a
        monkeypatch.setattr(httpx, "Client", lambda **k: real(transport=httpx.MockTransport(answer), **k))
        return sent
    return use


def begun(place=HOST + "/result/1"):
    return httpx.Response(202, headers={"Operation-Location": place})


def test_a_scan_is_read(azure):
    sent = azure(httpx.Response(429, headers={"Retry-After": "1"}), begun(), httpx.Response(200, json={"status": "running"}), httpx.Response(200, json=READY))
    page = reader.read_pages("D-1", b"picture", "image/jpeg")[0]
    assert (page.text, page.ocr_confidence_pct) == ("Red signal\nwas passed", 90)
    assert len(sent) == 4 and sent[0].content == b"picture" and "prebuilt-read:analyze" in str(sent[0].url) and "1 pages" in azure_reader.note()


@pytest.mark.parametrize("answers", [
    [httpx.Response(401)], [httpx.Response(403)], [httpx.Response(500)], [httpx.ConnectError("no")], [begun("https://other.example/result")],
    [begun(), httpx.Response(200, json={"status": "failed", "error": {"code": "InvalidContent"}})], [begun(), httpx.Response(200, text="not json")]])
def test_tesseract_reads_it_when_azure_does_not(azure, monkeypatch, caplog, answers):
    sent = azure(*answers)
    monkeypatch.setattr(azure_reader, "read_image", lambda data, real=azure_reader.read_image: real(data) or ("from Tesseract", 80, 2))
    assert reader.read_pages("D-1", b"picture", "image/png")[0].text == "from Tesseract"
    asked = len(sent)
    assert reader.read_pages("D-2", b"picture", "image/png")[0].text == "from Tesseract" and len(sent) == asked  # not asked again at once
    assert "secret-key" not in caplog.text and "Tesseract reads" in azure_reader.note()
    assert all(r.url.host == "demo.cognitiveservices.azure.com" for r in sent)  # the key goes nowhere else


def test_off_without_the_two_lines(azure, monkeypatch):
    sent = azure()
    monkeypatch.delenv("AZURE_DOCUMENT_INTELLIGENCE_KEY")
    assert azure_reader.read_image(b"picture") is None and not sent and azure_reader.note() == "Scans are read by Tesseract."


def test_text_and_pdf_with_text_are_not_sent(azure):
    sent = azure()
    assert reader.read_pages("D-1", b"plain", "text/plain")[0].text == "plain" and not sent


def test_an_empty_page(azure):
    azure(begun(), httpx.Response(200, json={"status": "succeeded", "analyzeResult": {"pages": [{}]}}))
    assert azure_reader.read_image(b"picture") == ("", None, 0)


def test_a_big_photo_is_made_smaller(monkeypatch):
    image = pytest.importorskip("PIL.Image")
    import io
    out = io.BytesIO()
    image.effect_noise((4200, 2400), 90).save(out, "PNG")
    monkeypatch.setattr(azure_reader, "MAX_BYTES", 6_000_000)
    assert len(out.getvalue()) > 6_000_000 > len(azure_reader._small_enough(out.getvalue()))
