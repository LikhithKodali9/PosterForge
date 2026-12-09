from conftest import SAMPLE_DOC, make_poster, signup


def test_create_get_update_delete(client):
    h, user = signup(client)
    p = make_poster(client, h)
    assert p["ownerId"] == user["id"] and p["visibility"] == "private"
    assert p["thumbnailUrl"].endswith(".png")  # browser thumbnail fallback was stored

    got = client.get(f"/api/posters/{p['id']}", headers=h).json()
    assert got["doc"]["layers"][0]["fill"] == "#ff0000"

    doc = dict(SAMPLE_DOC, background="#00ff00")
    r = client.patch(f"/api/posters/{p['id']}", json={"title": "Renamed", "doc": doc}, headers=h)
    assert r.status_code == 200
    assert r.json()["title"] == "Renamed" and r.json()["doc"]["background"] == "#00ff00"

    assert [x["id"] for x in client.get("/api/posters", headers=h).json()] == [p["id"]]
    assert client.delete(f"/api/posters/{p['id']}", headers=h).status_code == 204
    assert client.get(f"/api/posters/{p['id']}", headers=h).status_code == 404


def test_thumbnail_file_is_served(client):
    h, _ = signup(client)
    p = make_poster(client, h)
    path = p["thumbnailUrl"].split("/files/")[1]
    r = client.get("/files/" + path)
    assert r.status_code == 200 and r.content[:4] == b"\x89PNG"


def test_private_posters_are_hidden_from_others(client):
    h1, _ = signup(client)
    h2, _ = signup(client, email="bob@example.com", name="Bob")
    p = make_poster(client, h1)
    assert client.get(f"/api/posters/{p['id']}", headers=h2).status_code == 404
    assert client.get(f"/api/posters/{p['id']}").status_code == 404
    # Public -> visible to everyone, but still only the owner can edit.
    client.patch(f"/api/posters/{p['id']}", json={"visibility": "public"}, headers=h1)
    assert client.get(f"/api/posters/{p['id']}").status_code == 200
    assert client.patch(f"/api/posters/{p['id']}", json={"title": "hacked"}, headers=h2).status_code == 403
    assert client.delete(f"/api/posters/{p['id']}", headers=h2).status_code == 403


def test_invalid_documents_rejected(client):
    h, _ = signup(client)
    bad = {"width": 10, "height": 1350, "layers": [{"type": "blob", "x": 0, "y": 0, "w": 1, "h": 1}]}
    r = client.post("/api/posters", json={"title": "x", "doc": bad}, headers=h)
    assert r.status_code == 422
    assert "width" in r.json()["detail"] and "unknown type" in r.json()["detail"]


def test_requires_login(client):
    assert client.post("/api/posters", json={"title": "x", "doc": SAMPLE_DOC}).status_code == 401
    assert client.get("/api/posters").status_code == 401


def test_render_returns_503_without_renderer(client):
    h, _ = signup(client)
    p = make_poster(client, h)
    assert client.get(f"/api/posters/{p['id']}/render.png", headers=h).status_code == 503
