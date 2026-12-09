"""
Shared test setup. Each test gets a brand-new app with its own temporary
SQLite database and files folder, so tests never affect each other.
"""
import os
import sys

import pytest

# Settings are read when the app is imported, so set test values first.
os.environ.setdefault("RENDERER_MODE", "off")
os.environ.setdefault("PASSWORD_ITERATIONS", "1000")  # fast hashing in tests only
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from fastapi.testclient import TestClient  # noqa: E402

from app import main  # noqa: E402
from app.config import settings  # noqa: E402

SAMPLE_DOC = {
    "version": 1, "width": 1080, "height": 1350, "background": "#101010",
    "layers": [
        {"id": "l1", "type": "rect", "x": 10, "y": 20, "w": 300, "h": 200, "fill": "#ff0000"},
        {"id": "l2", "type": "text", "x": 50, "y": 400, "w": 800, "h": 120, "text": "Hello", "fill": "#ffffff",
         "fontFamily": "Inter", "fontSize": 96, "fontWeight": 700, "lineHeight": 1.1},
    ],
}
# A 1x1 PNG, used as the "browser thumbnail" fallback.
TINY_PNG = ("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk"
            "+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==")


@pytest.fixture
def app(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "data_dir", str(tmp_path))
    monkeypatch.setattr(settings, "renderer_mode", "off")
    return main.create_app()


@pytest.fixture
def client(app):
    with TestClient(app) as c:
        yield c


def signup(client, email="ada@example.com", name="Ada Lovelace", password="supersecret"):
    r = client.post("/api/auth/register", json={"name": name, "email": email, "password": password})
    assert r.status_code == 201, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}, r.json()["user"]


def make_poster(client, headers, **extra):
    body = {"title": "My poster", "doc": SAMPLE_DOC, "thumbnail": TINY_PNG, **extra}
    r = client.post("/api/posters", json=body, headers=headers)
    assert r.status_code == 201, r.text
    return r.json()
