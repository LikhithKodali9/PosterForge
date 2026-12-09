"""
services.py - Poster business logic shared by several routes.

Keeps routes short: routes deal with HTTP, this file deals with posters.
"""
import base64
import json
import logging
import re
import secrets
from dataclasses import dataclass
from datetime import datetime, timezone

from fastapi import HTTPException

from .config import settings
from .renderer_client import RendererClient, RendererUnavailable

log = logging.getLogger("posterforge")

LAYER_TYPES = {"text", "rect", "ellipse", "triangle", "star", "line", "image"}
DATA_URL = re.compile(r"^data:image/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$")


@dataclass
class Services:
    repo: object
    store: object
    renderer: RendererClient


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def new_id(prefix: str) -> str:
    return f"{prefix}_{secrets.token_urlsafe(9).replace('-', 'x').replace('_', 'y')}"


def validate_doc(doc: dict) -> None:
    """Same rules as validateDocument() in frontend/js/core/model.js."""
    errors = []
    w, h = doc.get("width"), doc.get("height")
    if not isinstance(w, (int, float)) or not 50 <= w <= 8000:
        errors.append("width must be between 50 and 8000")
    if not isinstance(h, (int, float)) or not 50 <= h <= 8000:
        errors.append("height must be between 50 and 8000")
    layers = doc.get("layers")
    if not isinstance(layers, list):
        errors.append("layers must be a list")
    else:
        if len(layers) > 500:
            errors.append("too many layers (max 500)")
        for i, layer in enumerate(layers):
            if not isinstance(layer, dict) or layer.get("type") not in LAYER_TYPES:
                errors.append(f"layer {i}: unknown type")
                continue
            for k in ("x", "y", "w", "h"):
                if not isinstance(layer.get(k), (int, float)):
                    errors.append(f"layer {i}: {k} must be a number")
    if len(json.dumps(doc)) > settings.max_doc_bytes:
        errors.append("poster is too large (use smaller images)")
    if errors:
        raise HTTPException(status_code=422, detail="Invalid poster: " + "; ".join(errors[:5]))


def clean_tags(tags: list[str]) -> list[str]:
    out = []
    for t in tags:
        t = re.sub(r"[^a-z0-9-]", "", str(t).lower())[:24]
        if t and t not in out:
            out.append(t)
    return out[:8]


def doc_key(poster_id: str) -> str:
    return f"docs/{poster_id}.json"


def load_doc(svc: Services, poster_id: str) -> dict:
    raw = svc.store.get(doc_key(poster_id))
    return json.loads(raw) if raw else {"width": 1080, "height": 1350, "background": "#ffffff", "layers": []}


def save_doc(svc: Services, poster_id: str, doc: dict) -> None:
    svc.store.put(doc_key(poster_id), json.dumps(doc).encode(), "application/json")


async def save_thumbnail(svc: Services, meta: dict, doc: dict, client_thumb: str | None) -> None:
    """
    Prefer a server-side thumbnail from the Java renderer (consistent and
    trusted). If it is unavailable, use the browser's thumbnail instead.
    """
    data, ext, ctype = None, "png", "image/png"
    try:
        data = await svc.renderer.render_png(doc, max_side=480)
        meta["thumbnailSource"] = "java-renderer"
    except RendererUnavailable as e:
        log.info("renderer unavailable, using browser thumbnail: %s", e)
        m = DATA_URL.match(client_thumb or "")
        if m:
            data = base64.b64decode(m.group(2))
            ext = "jpg" if m.group(1) == "jpeg" else m.group(1)
            ctype = f"image/{m.group(1)}"
            meta["thumbnailSource"] = "browser"
    if data and len(data) < 2_000_000:
        old = meta.get("thumbnailKey")
        key = f"thumbs/{meta['id']}-{secrets.token_hex(4)}.{ext}"  # new name = no stale caches
        svc.store.put(key, data, ctype)
        meta["thumbnailKey"] = key
        if old and old != key:
            svc.store.delete(old)


def poster_out(meta: dict, *, doc: dict | None = None, liked: bool = False) -> dict:
    """The JSON shape the frontend expects (same as api/local.js)."""
    out = {k: meta.get(k) for k in ("id", "ownerId", "ownerName", "title", "visibility", "tags",
                                     "likes", "createdAt", "updatedAt", "remixOf")}
    out["tags"] = out["tags"] or []
    out["likes"] = out["likes"] or 0
    key = meta.get("thumbnailKey")
    out["thumbnailUrl"] = f"{settings.files_base_url()}/{key}" if key else ""
    out["likedByMe"] = liked
    if doc is not None:
        out["doc"] = doc
    return out


def get_poster_or_404(svc: Services, poster_id: str, user: dict | None, *, must_own: bool = False) -> dict:
    meta = svc.repo.get_poster(poster_id)
    is_owner = bool(meta and user and meta["ownerId"] == user["id"])
    # Private posters return 404 (not 403) so we don't reveal that they exist.
    if not meta or (meta["visibility"] != "public" and not is_owner):
        raise HTTPException(status_code=404, detail="Poster not found.")
    if must_own and not is_owner:
        raise HTTPException(status_code=403, detail="You can only change your own posters.")
    return meta
