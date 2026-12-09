"""WebSocket endpoint: /ws/posters/{poster_id}?token=...&name=...&peer=...&color=..."""
import json
import re

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from ..live import hub
from ..security import decode_token

router = APIRouter()
COLOR = re.compile(r"^#[0-9a-fA-F]{6}$")
MAX_MESSAGE = 4_500_000


@router.websocket("/ws/posters/{poster_id}")
async def live_room(ws: WebSocket, poster_id: str):
    svc = ws.app.state.services
    qp = ws.query_params
    user_id = decode_token(qp.get("token", "")) if qp.get("token") else None
    user = svc.repo.get_user(user_id) if user_id else None
    meta = svc.repo.get_poster(poster_id)

    is_owner = bool(meta and user and meta["ownerId"] == user["id"])
    if not meta or (meta["visibility"] != "public" and not is_owner):
        await ws.close(code=4404)  # custom close code: not found / not allowed
        return

    await ws.accept()
    peer = {
        "id": str(qp.get("peer", ""))[:64] or f"anon:{id(ws)}",
        "name": (user["name"] if user else str(qp.get("name", "Guest")))[:40],
        "color": qp.get("color") if COLOR.match(qp.get("color", "")) else "#7c5cff",
        "role": "owner" if is_owner else "viewer",
    }
    await hub.join(poster_id, ws, peer)
    try:
        while True:
            raw = await ws.receive_text()
            if len(raw) > MAX_MESSAGE:
                continue
            try:
                msg = json.loads(raw)
            except json.JSONDecodeError:
                continue
            kind = msg.get("type")
            # Only the owner may push document changes. Viewers may share cursors.
            if kind == "doc" and not is_owner:
                continue
            if kind not in ("doc", "cursor"):
                continue
            msg["peer"] = peer  # never trust identity sent by the client
            await hub.send_all(poster_id, msg, exclude=ws)
    except WebSocketDisconnect:
        pass
    finally:
        await hub.leave(poster_id, ws)
