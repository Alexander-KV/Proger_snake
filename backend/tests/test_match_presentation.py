import pytest
from starlette.websockets import WebSocketDisconnect

from backend.tests.test_matches import ORIGIN, create, register, send, server, subscribe


def test_presentation_socket_is_read_only_and_uses_match_access(server):
    host = register(server, "Host")
    guest = register(server, "Guest")
    with (
        server.websocket_connect("/api/ws", headers=host) as organizer,
        server.websocket_connect("/api/ws/presentation", headers=host) as viewer,
        server.websocket_connect("/api/ws/presentation", headers=guest) as outsider,
    ):
        target = {"match_id": create(organizer, "organizer_player")["payload"]["id"]}
        lobby = subscribe(organizer, "lobby", **target)
        assert (
            send(outsider, "subscribe", {"view": "presentation", **target})["code"]
            == "forbidden"
        )
        assert (
            send(viewer, "subscribe", {"view": "lobby", **target})["code"]
            == "forbidden"
        )
        assert (
            send(organizer, "subscribe", {"view": "presentation", **target})["code"]
            == "forbidden"
        )
        assert send(viewer, "close_match", target)["code"] == "forbidden"
        screen = subscribe(viewer, "presentation", **target)
        assert screen["id"] == lobby["id"]
        assert screen["participants"] == lobby["participants"]
        assert set(screen) == {
            "id",
            "capacity",
            "board_size",
            "width",
            "height",
            "participant_count",
            "status",
            "participants",
            "starts_at",
            "server_time",
            "preparation_ends_at",
            "arena",
            "mode",
            "tick_limit",
            "tick_interval_ms",
            "championship",
            "game",
        }
        assert send(viewer, "close_match", target)["code"] == "forbidden"
        assert send(organizer, "close_match", target)["type"] == "result"
        assert viewer.receive_json()["code"] == "match_closed"
    with server.websocket_connect(
        "/api/ws/presentation", headers=ORIGIN | {"cookie": ""}
    ) as viewer:
        assert viewer.receive()["code"] == 1008
    with pytest.raises(WebSocketDisconnect):
        with server.websocket_connect(
            "/api/ws/presentation", headers=host | {"origin": "http://foreign.test"}
        ):
            pass
