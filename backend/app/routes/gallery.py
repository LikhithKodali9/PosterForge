"""Public gallery with search, tag filter and sorting."""
import base64
import re

from fastapi import APIRouter, Depends, HTTPException, Query

from ..deps import get_services, optional_user
from ..renderer_client import RendererUnavailable
from ..schemas import PaletteIn
from ..services import poster_out

router = APIRouter(tags=["gallery"])


@router.get("/api/gallery")
def gallery(q: str = "", sort: str = Query("popular", pattern="^(popular|new)$"), tag: str = "",
            limit: int = Query(60, ge=1, le=200), user=Depends(optional_user), svc=Depends(get_services)):
    posters = svc.repo.list_public_posters()
    query = q.strip().lower()
    if query:
        posters = [p for p in posters
                   if query in f"{p['title']} {p['ownerName']} {' '.join(p.get('tags', []))}".lower()]
    if tag:
        posters = [p for p in posters if tag in p.get("tags", [])]
    if sort == "new":
        posters.sort(key=lambda p: p["createdAt"], reverse=True)
    else:
        posters.sort(key=lambda p: (p.get("likes", 0), p["createdAt"]), reverse=True)
    liked = svc.repo.liked_ids(user["id"]) if user else set()
    return [poster_out(p, liked=p["id"] in liked) for p in posters[:limit]]


@router.post("/api/palette")
async def palette(body: PaletteIn, svc=Depends(get_services)):
    """Extract 5 main colours from an image using the Java service (k-means)."""
    m = re.match(r"^data:image/[a-z]+;base64,(.+)$", body.image)
    if not m or len(body.image) > 3_000_000:
        raise HTTPException(status_code=422, detail="Send a small image as a data URL.")
    try:
        return {"colors": await svc.renderer.palette(base64.b64decode(m.group(1)))}
    except RendererUnavailable:
        raise HTTPException(status_code=503, detail="The Java renderer is not running.")
