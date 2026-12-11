import io
import shutil

import pytest
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_ocr_rejects_unsupported_and_empty():
    r = client.post("/api/ocr", files={"file": ("notes.txt", b"hello", "text/plain")})
    assert r.status_code == 422
    empty = client.post("/api/ocr", files={"file": ("x.png", b"", "image/png")})
    assert empty.status_code == 422


def test_ocr_pdf_without_text_layer():
    PdfWriter = pytest.importorskip("pypdf").PdfWriter
    buf = io.BytesIO()
    writer = PdfWriter()
    writer.add_blank_page(200, 200)
    writer.write(buf)
    r = client.post("/api/ocr", files={"file": ("blank.pdf", buf.getvalue(), "application/pdf")})
    assert r.status_code == 422
    assert "no extractable text" in r.json()["detail"]


def test_ocr_invalid_pdf():
    pytest.importorskip("pypdf")
    r = client.post("/api/ocr", files={"file": ("bad.pdf", b"%PDF- not really", "application/pdf")})
    assert r.status_code == 422


@pytest.mark.skipif(shutil.which("tesseract") is not None, reason="tesseract present: unavailable branch not taken")
def test_ocr_image_unavailable_without_tesseract():
    png_1x1 = bytes.fromhex(
        "89504e470d0a1a0a0000000d494844520000000100000001080600000"
        "01f15c4890000000a49444154789c6360000000020001e221bc330000"
        "000049454e44ae426082"
    )
    r = client.post("/api/ocr", files={"file": ("x.png", png_1x1, "image/png")})
    assert r.status_code == 503
    assert "tesseract" in r.json()["detail"]


@pytest.mark.skipif(shutil.which("tesseract") is None, reason="tesseract not installed")
def test_ocr_image_with_tesseract():
    from PIL import Image, ImageDraw

    img = Image.new("RGB", (400, 100), "white")
    draw = ImageDraw.Draw(img)
    draw.text((10, 40), "x + 2", fill="black")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    r = client.post("/api/ocr", files={"file": ("x.png", buf.getvalue(), "image/png")})
    assert r.status_code == 200
    assert "x" in r.json()["text"].lower()
    assert r.json()["needs_confirmation"] is True
