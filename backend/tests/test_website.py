"""The web version, given out by the same server as the API."""
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.website import Website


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
    assert web.get("/api/v1/nothing").status_code == 404
