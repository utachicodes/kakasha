import io
import os
import shutil
import subprocess
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

import app.main as main_module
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


def _mock_tesseract(monkeypatch, fake_run):
    """Force the image-OCR path with a fake subprocess.run (no real tesseract)."""
    monkeypatch.setattr(main_module.shutil, "which", lambda _name: "/fake/tesseract")
    monkeypatch.setattr(subprocess, "run", fake_run)


def test_ocr_image_mocked_tesseract_returns_text_shape(monkeypatch):
    calls = []

    def fake_run(cmd, **kwargs):
        calls.append({"cmd": cmd, "kwargs": kwargs, "tmp_exists": os.path.exists(cmd[1])})
        return SimpleNamespace(stdout="x + 2\n", stderr="", returncode=0)

    threadpool_funcs = []
    real_run_in_threadpool = main_module.run_in_threadpool

    async def recording_run_in_threadpool(func, *args, **kwargs):
        threadpool_funcs.append(func)
        return await real_run_in_threadpool(func, *args, **kwargs)

    monkeypatch.setattr(main_module, "run_in_threadpool", recording_run_in_threadpool)
    _mock_tesseract(monkeypatch, fake_run)

    r = client.post("/api/ocr", files={"file": ("x.png", b"not-really-a-png", "image/png")})

    assert r.status_code == 200
    assert r.json() == {
        "kind": "image-ocr",
        "engine": "tesseract",
        "text": "x + 2",
        "needs_confirmation": True,
    }
    # Blocking subprocess must be offloaded, not run on the event loop.
    assert threadpool_funcs == [main_module._run_tesseract]
    assert len(calls) == 1
    assert calls[0]["cmd"][:1] == ["/fake/tesseract"]
    assert calls[0]["cmd"][2:] == ["stdout", "--psm", "6"]
    assert calls[0]["kwargs"] == {"capture_output": True, "text": True, "timeout": 120, "check": False}
    assert calls[0]["tmp_exists"] is True
    assert not os.path.exists(calls[0]["cmd"][1])


def test_ocr_image_mocked_tesseract_timeout(monkeypatch):
    def fake_run(cmd, **kwargs):
        raise subprocess.TimeoutExpired(cmd, kwargs["timeout"])

    _mock_tesseract(monkeypatch, fake_run)

    r = client.post("/api/ocr", files={"file": ("x.png", b"not-really-a-png", "image/png")})

    assert r.status_code == 422
    assert r.json()["detail"] == "OCR timed out after 120 seconds"


def test_ocr_image_mocked_tesseract_empty_output(monkeypatch):
    def fake_run(cmd, **kwargs):
        return SimpleNamespace(stdout="  \n", stderr="", returncode=0)

    _mock_tesseract(monkeypatch, fake_run)

    r = client.post("/api/ocr", files={"file": ("x.png", b"not-really-a-png", "image/png")})

    assert r.status_code == 422
    assert r.json()["detail"] == "OCR found no text in this image"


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
