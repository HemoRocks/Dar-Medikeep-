"""Gzip middleware: JSON and text are compressed, binary files and tiny bodies are not."""

from fastapi import FastAPI
from fastapi.responses import JSONResponse, Response
from fastapi.testclient import TestClient

from app.family.compression import add_compression


def _client():
    app = FastAPI()
    add_compression(app)

    @app.get("/big-json")
    def big_json():
        return JSONResponse({"rows": [{"day": "2026-12-01", "value": i} for i in range(500)]})

    @app.get("/small-json")
    def small_json():
        return {"ok": True}

    @app.get("/pdf")
    def pdf():
        return Response(b"%PDF-1.7" + b"x" * 5000, media_type="application/pdf")

    @app.get("/js")
    def js():
        return Response("const a = 1;\n" * 500, media_type="text/javascript")

    return TestClient(app)


def test_large_json_is_gzipped_and_smaller():
    r = _client().get("/big-json", headers={"Accept-Encoding": "gzip"})
    assert r.headers.get("content-encoding") == "gzip"
    assert int(r.headers["content-length"]) < len(r.content) / 3
    assert len(r.json()["rows"]) == 500


def test_javascript_is_gzipped():
    r = _client().get("/js", headers={"Accept-Encoding": "gzip"})
    assert r.headers.get("content-encoding") == "gzip"


def test_small_body_not_gzipped():
    r = _client().get("/small-json", headers={"Accept-Encoding": "gzip"})
    assert "content-encoding" not in r.headers


def test_pdf_not_gzipped():
    r = _client().get("/pdf", headers={"Accept-Encoding": "gzip"})
    assert "content-encoding" not in r.headers


def test_client_without_gzip_gets_plain():
    r = _client().get("/big-json", headers={"Accept-Encoding": "identity"})
    assert "content-encoding" not in r.headers
