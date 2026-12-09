"""Poster CRUD, likes, remix and server-side rendering."""
from fastapi import APIRouter, Depends, HTTPException, Query, Response

from ..deps import current_user, get_services, optional_user
from ..renderer_client import RendererUnavailable
from ..schemas import PosterIn, PosterPatch
from ..services import (clean_tags, doc_key, get_poster_or_404, load_doc, new_id, now_iso,
                        poster_out, save_doc, save_thumbnail, validate_doc)

router = APIRouter(prefix="/api/posters", tags=["posters"])


@router.get("")
def list_mine(user=Depends(current_user), svc=Depends(get_services)):
    liked = svc.repo.liked_ids(user["id"])
    return [poster_out(m, liked=m["id"] in liked) for m in svc.repo.list_posters_by_owner(user["id"])]


@router.post("", status_code=201)
async def create(body: PosterIn, user=Depends(current_user), svc=Depends(get_services)):
    validate_doc(body.doc)
    ts = now_iso()
    meta = {"id": new_id("p"), "ownerId": user["id"], "ownerName": user["name"], "title": body.title.strip() or "Untitled poster",
            "visibility": body.visibility, "tags": clean_tags(body.tags), "likes": 0, "createdAt": ts, "updatedAt": ts}
    save_doc(svc, meta["id"], body.doc)
    await save_thumbnail(svc, meta, body.doc, body.thumbnail)
    svc.repo.put_poster(meta)
    return poster_out(meta, doc=body.doc)


@router.get("/{poster_id}")
def get_one(poster_id: str, user=Depends(optional_user), svc=Depends(get_services)):
    meta = get_poster_or_404(svc, poster_id, user)
    liked = bool(user) and svc.repo.has_like(user["id"], poster_id)
    return poster_out(meta, doc=load_doc(svc, poster_id), liked=liked)


@router.patch("/{poster_id}")
async def update(poster_id: str, body: PosterPatch, user=Depends(current_user), svc=Depends(get_services)):
    meta = get_poster_or_404(svc, poster_id, user, must_own=True)
    doc = None
    if body.title is not None:
        meta["title"] = body.title.strip() or "Untitled poster"
    if body.visibility is not None:
        meta["visibility"] = body.visibility
    if body.tags is not None:
        meta["tags"] = clean_tags(body.tags)
    if body.doc is not None:
        validate_doc(body.doc)
        doc = body.doc
        save_doc(svc, poster_id, doc)
        await save_thumbnail(svc, meta, doc, body.thumbnail)
    meta["updatedAt"] = now_iso()
    svc.repo.put_poster(meta)
    return poster_out(meta, doc=doc if doc is not None else load_doc(svc, poster_id),
                      liked=svc.repo.has_like(user["id"], poster_id))


@router.delete("/{poster_id}", status_code=204)
def delete(poster_id: str, user=Depends(current_user), svc=Depends(get_services)):
    meta = get_poster_or_404(svc, poster_id, user, must_own=True)
    svc.repo.delete_poster(poster_id)
    svc.store.delete(doc_key(poster_id))
    if meta.get("thumbnailKey"):
        svc.store.delete(meta["thumbnailKey"])
    return Response(status_code=204)


@router.post("/{poster_id}/like")
def toggle_like(poster_id: str, user=Depends(current_user), svc=Depends(get_services)):
    get_poster_or_404(svc, poster_id, user)
    liked = not svc.repo.has_like(user["id"], poster_id)
    likes = None
    if svc.repo.set_like(user["id"], poster_id, liked):
        likes = svc.repo.add_likes(poster_id, 1 if liked else -1)
    if likes is None:
        likes = svc.repo.get_poster(poster_id).get("likes", 0)
    return {"liked": liked, "likes": likes}


@router.post("/{poster_id}/remix", status_code=201)
async def remix(poster_id: str, user=Depends(current_user), svc=Depends(get_services)):
    src = get_poster_or_404(svc, poster_id, user)
    doc = load_doc(svc, poster_id)
    ts = now_iso()
    meta = {"id": new_id("p"), "ownerId": user["id"], "ownerName": user["name"], "title": f"{src['title']} (remix)"[:80],
            "visibility": "private", "tags": src.get("tags", []), "likes": 0, "createdAt": ts, "updatedAt": ts,
            "remixOf": poster_id}
    save_doc(svc, meta["id"], doc)
    if src.get("thumbnailKey"):  # reuse the existing thumbnail bytes
        data = svc.store.get(src["thumbnailKey"])
        if data:
            ext = src["thumbnailKey"].rsplit(".", 1)[-1]
            meta["thumbnailKey"] = f"thumbs/{meta['id']}-r.{ext}"
            svc.store.put(meta["thumbnailKey"], data, "image/png" if ext == "png" else "image/jpeg")
    svc.repo.put_poster(meta)
    return poster_out(meta, doc=doc)


@router.get("/{poster_id}/render.png")
async def render_png(poster_id: str, scale: float = Query(1.0, ge=0.1, le=3.0),
                     user=Depends(optional_user), svc=Depends(get_services)):
    """Full-resolution PNG drawn by the Java renderer (great for print)."""
    get_poster_or_404(svc, poster_id, user)
    try:
        png = await svc.renderer.render_png(load_doc(svc, poster_id), scale=scale)
    except RendererUnavailable:
        raise HTTPException(status_code=503, detail="The Java renderer is not running.")
    return Response(content=png, media_type="image/png")
