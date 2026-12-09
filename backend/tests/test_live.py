"""WebSocket live rooms: owners broadcast changes, viewers only watch."""
import pytest
from starlette.websockets import WebSocketDisconnect

from conftest import SAMPLE_DOC, make_poster, signup


def token(h):
    return h["Authorization"].split()[1]


def test_owner_changes_reach_viewers(client):
    h, _ = signup(client)
    p = make_poster(client, h, visibility="public")
    url = f"/ws/posters/{p['id']}"
    with client.websocket_connect(f"{url}?token={token(h)}&peer=owner-1") as owner:
        owner.receive_json()  # presence (just me)
        with client.websocket_connect(f"{url}?peer=viewer-1&name=Guest") as viewer:
            presence = viewer.receive_json()
            assert {x["role"] for x in presence["peers"]} == {"owner", "viewer"}
            owner.receive_json()  # owner also gets the new presence

            owner.send_json({"type": "doc", "doc": SAMPLE_DOC})
            msg = viewer.receive_json()
            assert msg["type"] == "doc" and msg["peer"]["role"] == "owner"

            # A viewer's document is ignored; their cursor is forwarded.
            viewer.send_json({"type": "doc", "doc": {"evil": True}})
            viewer.send_json({"type": "cursor", "x": 5, "y": 6})
            msg = owner.receive_json()
            assert msg["type"] == "cursor" and msg["x"] == 5


def test_private_poster_room_is_closed_to_strangers(client):
    h, _ = signup(client)
    p = make_poster(client, h)
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect(f"/ws/posters/{p['id']}") as ws:
            ws.receive_json()
