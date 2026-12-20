from fastapi.testclient import TestClient

from backend.main import create_app
from backend.tests.test_matches import send, subscribe


def test_registration_requires_role_and_session_exposes_it(tmp_path):
    with TestClient(create_app(tmp_path / "roles.db")) as client:
        data = {"username": "Host", "name": "Организатор", "password": "pass"}
        assert client.post("/api/auth/register", json=data).status_code == 422
        assert (
            client.post(
                "/api/auth/register", json=data | {"role": "viewer"}
            ).status_code
            == 422
        )
        response = client.post("/api/auth/register", json=data | {"role": "organizer"})
        assert response.status_code == 201
        assert response.json()["role"] == "organizer"
        assert client.get("/api/auth/me").json()["role"] == "organizer"
        assert client.post("/api/auth/login", json=data).json()["role"] == "organizer"


def test_organizers_manage_multiple_matches_and_watch_without_joining(tmp_path):
    with TestClient(create_app(tmp_path / "roles.db")) as client:

        def register(name, role):
            response = client.post(
                "/api/auth/register",
                json={
                    "username": name,
                    "name": name,
                    "password": "pass",
                    "role": role,
                },
            )
            assert response.status_code == 201
            return {
                "cookie": f"session={response.cookies['session']}",
                "origin": "http://testserver",
            }

        host = register("Host", "organizer")
        guest = register("Guest", "organizer")
        player = register("Player", "participant")
        with (
            client.websocket_connect("/api/ws", headers=host) as owner,
            client.websocket_connect("/api/ws", headers=guest) as viewer,
            client.websocket_connect("/api/ws", headers=player) as participant,
        ):
            settings = {"board_size": 24, "capacity": 2}
            assert send(participant, "create_match", settings)["code"] == "forbidden"
            first = send(owner, "create_match", settings)["payload"]["id"]
            second = send(owner, "create_match", settings)["payload"]["id"]
            assert first != second
            target = {"match_id": first}
            assert subscribe(viewer, "lobby", **target)["my_role"] == "spectator"
            assert send(viewer, "join_match", target)["code"] == "forbidden"
            assert send(viewer, "close_match", target)["code"] == "forbidden"
            assert send(owner, "join_match", target)["code"] == "forbidden"
            assert send(participant, "join_match", target)["type"] == "result"
            assert viewer.receive_json()["payload"]["participant_count"] == 1
            assert send(owner, "close_match", target)["type"] == "result"
            assert subscribe(owner, "lobby", match_id=second)["my_role"] == "organizer"
        assert client.get("/api/training/maps", headers=guest).json() == []
        assert (
            client.post(
                "/api/training/validate",
                headers=guest,
                json={"source": "def decide(state, memory): pass"},
            ).status_code
            == 403
        )
