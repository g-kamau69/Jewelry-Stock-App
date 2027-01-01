"""The web version, given out by the same server as the API."""
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.website import Website, allowed_sources


def test_pages_files_and_wrong_api_addresses(tmp_path):
    (tmp_path / "index.html").write_text("the app")
    (tmp_path / "assets").mkdir()
    (tmp_path / "assets" / "a-1.js").write_text("code")
    app = FastAPI()
    app.mount("/", Website(directory=tmp_path, html=True))
    web = TestClient(app)
    assert web.get("/").text == "the app"
    assert web.get("/").headers["cache-control"] == "no-cache"
    assert "immutable" in web.get("/assets/a-1.js").headers["cache-control"]
    assert web.get("/assets/old.js").status_code == 404
    assert "frame-ancestors 'none'" in web.get("/").headers["content-security-policy"]
    assert web.get("/api/v1/nothing").status_code == 404


def test_photos_may_come_from_the_bucket_and_nowhere_else(monkeypatch):
    monkeypatch.setenv("S3_ENDPOINT", "https://photos.example.com/some/path")
    assert "img-src 'self' blob: data: https://photos.example.com;" in allowed_sources()
    assert "connect-src 'self' https://photos.example.com;" in allowed_sources()
    monkeypatch.delenv("S3_ENDPOINT")
    assert "connect-src 'self';" in allowed_sources()
