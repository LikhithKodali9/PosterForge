"""
live.py - Real-time rooms for WebSocket collaboration.

Every poster has a "room". When someone sends a message, we forward it to
everyone else in the same room. The poster owner can broadcast document
changes; everyone else (viewers) can only send cursors.

Note: rooms live in this process's memory. With several servers you would
put a pub/sub (e.g. Redis or API Gateway WebSockets + DynamoDB) in between.
"""
import asyncio
import json

from fastapi import WebSocket


class Room:
    def __init__(self):
        self.clients: dict[WebSocket, dict] = {}  # socket -> peer info


class LiveHub:
    def __init__(self):
        self.rooms: dict[str, Room] = {}
        self.lock = asyncio.Lock()

    async def join(self, poster_id: str, ws: WebSocket, peer: dict) -> None:
        async with self.lock:
            self.rooms.setdefault(poster_id, Room()).clients[ws] = peer
        await self.broadcast_presence(poster_id)

    async def leave(self, poster_id: str, ws: WebSocket) -> None:
        async with self.lock:
            room = self.rooms.get(poster_id)
            if not room:
                return
            room.clients.pop(ws, None)
            if not room.clients:
                del self.rooms[poster_id]
        await self.broadcast_presence(poster_id)

    def peers(self, poster_id: str) -> list[dict]:
        room = self.rooms.get(poster_id)
        return [dict(p, role=p.get("role")) for p in room.clients.values()] if room else []

    async def send_all(self, poster_id: str, message: dict, exclude: WebSocket | None = None) -> None:
        room = self.rooms.get(poster_id)
        if not room:
            return
        text = json.dumps(message)
        for ws in list(room.clients):
            if ws is exclude:
                continue
            try:
                await ws.send_text(text)
            except Exception:  # a client vanished mid-send; it will be cleaned up on disconnect
                pass

    async def broadcast_presence(self, poster_id: str) -> None:
        await self.send_all(poster_id, {"type": "presence", "peers": self.peers(poster_id)})


hub = LiveHub()
