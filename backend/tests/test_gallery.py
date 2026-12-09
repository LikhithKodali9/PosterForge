from conftest import make_poster, signup


def publish(client, h, title, tags=()):
    return make_poster(client, h, title=title, visibility="public", tags=list(tags))


def test_gallery_search_tags_and_sorting(client):
    h, _ = signup(client)
    a = publish(client, h, "Neon Nights", ["music"])
    b = publish(client, h, "Coffee Pop-up", ["food"])
    make_poster(client, h, title="Secret draft")  # private: never in the gallery

    titles = [p["title"] for p in client.get("/api/gallery").json()]
    assert set(titles) == {"Neon Nights", "Coffee Pop-up"}
    assert [p["id"] for p in client.get("/api/gallery?q=neon").json()] == [a["id"]]
    assert [p["id"] for p in client.get("/api/gallery?tag=food").json()] == [b["id"]]
    assert client.get("/api/gallery?sort=new").json()[0]["id"] == b["id"]
    assert client.get("/api/gallery?sort=bogus").status_code == 422


def test_likes_toggle_and_ranking(client):
    h1, _ = signup(client)
    h2, _ = signup(client, email="bob@example.com", name="Bob")
    a = publish(client, h1, "First")
    b = publish(client, h1, "Second")

    r = client.post(f"/api/posters/{b['id']}/like", headers=h2).json()
    assert r == {"liked": True, "likes": 1}
    assert client.get("/api/gallery").json()[0]["id"] == b["id"]  # most liked first
    assert client.get("/api/gallery", headers=h2).json()[0]["likedByMe"] is True

    r = client.post(f"/api/posters/{b['id']}/like", headers=h2).json()
    assert r == {"liked": False, "likes": 0}
    assert client.post(f"/api/posters/{a['id']}/like").status_code == 401


def test_remix_copies_design(client):
    h1, _ = signup(client)
    h2, bob = signup(client, email="bob@example.com", name="Bob")
    src = publish(client, h1, "Original")
    r = client.post(f"/api/posters/{src['id']}/remix", headers=h2)
    assert r.status_code == 201
    copy = r.json()
    assert copy["ownerId"] == bob["id"] and copy["remixOf"] == src["id"]
    assert copy["visibility"] == "private" and copy["title"] == "Original (remix)"
    assert copy["doc"]["layers"][1]["text"] == "Hello"


def test_health(client):
    body = client.get("/api/health").json()
    assert body["status"] == "ok" and body["renderer"] == "down"
