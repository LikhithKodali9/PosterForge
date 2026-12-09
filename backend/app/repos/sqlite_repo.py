"""
sqlite_repo.py - Stores users, poster metadata and likes in SQLite.

Poster *documents* (the big JSON) live in the blob store (storage.py), the
same way they live in S3 on AWS. The database only keeps small metadata.
"""
import json
import os
import sqlite3
import threading

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS posters (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    data TEXT NOT NULL,          -- JSON with title, visibility, tags, likes ...
    visibility TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_posters_owner ON posters(owner_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_posters_visibility ON posters(visibility);
CREATE TABLE IF NOT EXISTS likes (
    user_id TEXT NOT NULL,
    poster_id TEXT NOT NULL,
    PRIMARY KEY (user_id, poster_id)
);
"""


class SqliteRepo:
    def __init__(self, data_dir: str):
        os.makedirs(data_dir, exist_ok=True)
        self.path = os.path.join(data_dir, "posterforge.db")
        # One connection shared by threads, protected by a lock (simple and safe).
        self.conn = sqlite3.connect(self.path, check_same_thread=False)
        self.conn.row_factory = sqlite3.Row
        self.lock = threading.Lock()
        with self.lock:
            self.conn.executescript(SCHEMA)

    # ---------- users ----------
    def create_user(self, user: dict) -> None:
        with self.lock, self.conn:
            self.conn.execute(
                "INSERT INTO users (id, name, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?)",
                (user["id"], user["name"], user["email"], user["passwordHash"], user["createdAt"]),
            )

    def _user(self, row) -> dict | None:
        if not row:
            return None
        return {"id": row["id"], "name": row["name"], "email": row["email"],
                "passwordHash": row["password_hash"], "createdAt": row["created_at"]}

    def get_user(self, user_id: str) -> dict | None:
        with self.lock:
            return self._user(self.conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone())

    def get_user_by_email(self, email: str) -> dict | None:
        with self.lock:
            return self._user(self.conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone())

    # ---------- posters ----------
    def put_poster(self, meta: dict) -> None:
        with self.lock, self.conn:
            self.conn.execute(
                "INSERT OR REPLACE INTO posters (id, owner_id, data, visibility, updated_at) VALUES (?, ?, ?, ?, ?)",
                (meta["id"], meta["ownerId"], json.dumps(meta), meta["visibility"], meta["updatedAt"]),
            )

    def get_poster(self, poster_id: str) -> dict | None:
        with self.lock:
            row = self.conn.execute("SELECT data FROM posters WHERE id = ?", (poster_id,)).fetchone()
        return json.loads(row["data"]) if row else None

    def delete_poster(self, poster_id: str) -> None:
        with self.lock, self.conn:
            self.conn.execute("DELETE FROM posters WHERE id = ?", (poster_id,))
            self.conn.execute("DELETE FROM likes WHERE poster_id = ?", (poster_id,))

    def list_posters_by_owner(self, owner_id: str) -> list[dict]:
        with self.lock:
            rows = self.conn.execute(
                "SELECT data FROM posters WHERE owner_id = ? ORDER BY updated_at DESC", (owner_id,)
            ).fetchall()
        return [json.loads(r["data"]) for r in rows]

    def list_public_posters(self) -> list[dict]:
        with self.lock:
            rows = self.conn.execute("SELECT data FROM posters WHERE visibility = 'public'").fetchall()
        return [json.loads(r["data"]) for r in rows]

    # ---------- likes ----------
    def set_like(self, user_id: str, poster_id: str, liked: bool) -> bool:
        """Returns True if something changed."""
        with self.lock, self.conn:
            if liked:
                cur = self.conn.execute("INSERT OR IGNORE INTO likes VALUES (?, ?)", (user_id, poster_id))
            else:
                cur = self.conn.execute("DELETE FROM likes WHERE user_id = ? AND poster_id = ?", (user_id, poster_id))
            return cur.rowcount > 0

    def has_like(self, user_id: str, poster_id: str) -> bool:
        with self.lock:
            return self.conn.execute(
                "SELECT 1 FROM likes WHERE user_id = ? AND poster_id = ?", (user_id, poster_id)
            ).fetchone() is not None

    def liked_ids(self, user_id: str) -> set[str]:
        with self.lock:
            rows = self.conn.execute("SELECT poster_id FROM likes WHERE user_id = ?", (user_id,)).fetchall()
        return {r["poster_id"] for r in rows}

    def add_likes(self, poster_id: str, delta: int) -> int:
        """Atomically change the like counter and return the new value."""
        with self.lock, self.conn:
            row = self.conn.execute("SELECT data FROM posters WHERE id = ?", (poster_id,)).fetchone()
            meta = json.loads(row["data"])
            meta["likes"] = max(0, meta.get("likes", 0) + delta)
            self.conn.execute("UPDATE posters SET data = ? WHERE id = ?", (json.dumps(meta), poster_id))
            return meta["likes"]
