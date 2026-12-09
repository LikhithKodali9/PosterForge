from conftest import signup

from app.security import hash_password, verify_password


def test_password_hash_roundtrip():
    stored = hash_password("correct horse", iterations=1000)
    assert stored.startswith("pbkdf2_sha256$1000$")
    assert verify_password("correct horse", stored)
    assert not verify_password("wrong horse", stored)
    assert not verify_password("x", "garbage")


def test_register_login_me(client):
    headers, user = signup(client)
    assert user["email"] == "ada@example.com"
    assert "passwordHash" not in user  # never leak hashes

    r = client.post("/api/auth/login", json={"email": "ADA@example.com ", "password": "supersecret"})
    assert r.status_code == 200
    me = client.get("/api/auth/me", headers={"Authorization": "Bearer " + r.json()["token"]})
    assert me.json()["name"] == "Ada Lovelace"


def test_duplicate_email_rejected(client):
    signup(client)
    r = client.post("/api/auth/register", json={"name": "Other", "email": "ada@example.com", "password": "supersecret"})
    assert r.status_code == 409


def test_bad_login_and_validation(client):
    signup(client)
    assert client.post("/api/auth/login", json={"email": "ada@example.com", "password": "nope-nope"}).status_code == 401
    assert client.post("/api/auth/register", json={"name": "A", "email": "bad", "password": "short"}).status_code == 422


def test_me_requires_valid_token(client):
    assert client.get("/api/auth/me").status_code == 401
    assert client.get("/api/auth/me", headers={"Authorization": "Bearer not-a-jwt"}).status_code == 401
