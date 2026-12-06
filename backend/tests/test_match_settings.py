from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session, SQLModel, create_engine

from backend.main import create_app
from backend.models import Match, MatchBoard, MatchMembership, Team
from backend.tests.test_matches import register, send, subscribe


@pytest.mark.parametrize(
    "width,height,capacity,objects",
    [
        (8, 8, 4, dict(obstacles=52, water=0, normal=0, gold=0, poison=0, shields=0)),
        (8, 32, 3, dict(obstacles=2, water=0, normal=3, gold=0, poison=1, shields=1)),
        (32, 32, 2, {}),
    ],
)
def test_match_board_persists_and_is_restored(
    tmp_path, width, height, capacity, objects
):
    path = tmp_path / "settings.db"
    board = {
        "width": width,
        "height": height,
        "normal_refill_ticks": 0,
        "gold_refill_ticks": 5,
        **objects,
    }
    data = {
        "capacity": capacity,
        "organizer_role": "organizer_observer",
        "board": board,
    }
    key = uuid4().hex
    with TestClient(create_app(path)) as client:
        headers = register(client, "Host", "organizer")
        with client.websocket_connect("/api/ws", headers=headers) as socket:
            match_id = send(socket, "create_match", data, key)["payload"]["id"]
            summary = subscribe(socket, "list")["matches"][0]
            assert (summary["width"], summary["height"]) == (width, height)

    with (
        TestClient(create_app(path)) as client,
        client.websocket_connect("/api/ws", headers=headers) as socket,
    ):
        lobby = subscribe(socket, "lobby", match_id=match_id)
        assert lobby["organizer_role"] == "organizer_observer"
        assert lobby["capacity"] == capacity
        assert all(lobby["board"][key] == value for key, value in board.items())
        assert send(socket, "create_match", data, key)["payload"]["id"] == match_id
        changed = data | {"board": board | {"gold_refill_ticks": 10}}
        assert send(socket, "create_match", changed, key)["code"] == "request_id_reused"


@pytest.mark.parametrize("tick_limit", [1, 1000])
def test_round_rules_persist_and_are_part_of_the_create_request(tmp_path, tick_limit):
    path = tmp_path / "rules.db"
    rules = {
        "mode": "score_attack",
        "speed_profile": "accelerating",
        "tick_limit": tick_limit,
        "tick_interval_ms": 1000,
        "min_tick_interval_ms": 500,
        "acceleration_period_ticks": 9,
    }
    data = {"capacity": 2, "organizer_role": "organizer_observer", "rules": rules}
    key = uuid4().hex
    with TestClient(create_app(path)) as client:
        headers = register(client, "Host", "organizer")
        with client.websocket_connect("/api/ws", headers=headers) as socket:
            match_id = send(socket, "create_match", data, key)["payload"]["id"]

    with (
        TestClient(create_app(path)) as client,
        client.websocket_connect("/api/ws", headers=headers) as socket,
    ):
        assert subscribe(socket, "lobby", match_id=match_id)["rules"] == rules
        assert send(socket, "create_match", data, key)["payload"]["id"] == match_id
        for change in (
            {"mode": "survival"},
            {"speed_profile": "constant"},
            {"tick_limit": 300},
            {"tick_interval_ms": 750},
            {"min_tick_interval_ms": 300},
            {"acceleration_period_ticks": 10},
        ):
            other = data | {"rules": rules | change}
            assert (
                send(socket, "create_match", other, key)["code"] == "request_id_reused"
            )


def test_invalid_settings_do_not_create_matches(tmp_path):
    with TestClient(create_app(tmp_path / "invalid.db")) as client:
        headers = register(client, "Host", "organizer")
        with client.websocket_connect("/api/ws", headers=headers) as socket:
            data = {"capacity": 4, "organizer_role": "organizer_observer"}
            for board in (
                {"width": 7},
                {"height": 33},
                {"width": 16.5},
                {"normal": -1},
                {"poison": True},
                {"gold_refill_ticks": 301},
            ):
                response = send(socket, "create_match", data | {"board": board})
                assert response["code"] == "invalid_request"
            for rules in (
                {"mode": "unknown"},
                {"speed_profile": "unknown"},
                {"tick_limit": 0},
                {"tick_limit": 1001},
                {"tick_limit": 1.5},
                {"tick_limit": True},
                {"tick_interval_ms": 100},
                {"tick_interval_ms": "500"},
                {"min_tick_interval_ms": 250},
                {"acceleration_period_ticks": 0},
                {"acceleration_period_ticks": 1001},
                {"speed_profile": "accelerating", "min_tick_interval_ms": 750},
            ):
                response = send(socket, "create_match", data | {"rules": rules})
                assert response["code"] == "invalid_request"

            too_many = dict(
                width=8,
                height=8,
                obstacles=53,
                water=0,
                normal=0,
                gold=0,
                poison=0,
                shields=0,
            )
            response = send(socket, "create_match", data | {"board": too_many})
            assert response["code"] == "invalid_request"
            assert "доступно 52 клеток" in response["message"]
            assert subscribe(socket, "list") == {
                "matches": [],
                "current_match_id": None,
            }


def test_old_database_restores_square_board_and_defaults(tmp_path):
    path = tmp_path / "old.db"
    engine = create_engine(f"sqlite:///{path}")
    SQLModel.metadata.create_all(
        engine, tables=[Team.__table__, Match.__table__, MatchMembership.__table__]
    )
    with Session(engine) as db:
        db.add(Team(id=1, username="old_host", name="Host", password_hash="fixture"))
        db.add(
            Match(
                id=1,
                organizer_team_id=1,
                organizer_role="organizer_observer",
                capacity=2,
                board_size=16,
                created_at=1,
                request_id=uuid4().hex,
            )
        )
        db.add(MatchMembership(team_id=1, match_id=1, role="organizer_observer"))
        db.commit()
    engine.dispose()

    with TestClient(create_app(path)) as client:
        headers = register(client, "Guest")
        with client.websocket_connect("/api/ws", headers=headers) as socket:
            summary = subscribe(socket, "list")["matches"][0]
            assert summary["width"] == summary["height"] == summary["board_size"] == 16
            assert send(socket, "join_match", {"match_id": 1})["type"] == "result"
            lobby = subscribe(socket, "lobby", match_id=1)
            assert lobby["rules"] == {
                "mode": "survival",
                "speed_profile": "constant",
                "tick_limit": 300,
            }
            board = lobby["board"]
            assert board["width"] == board["height"] == 16
            assert (board["normal"], board["gold"], board["normal_refill_ticks"]) == (
                4,
                1,
                1,
            )

    engine = create_engine(f"sqlite:///{path}")
    with Session(engine) as db:
        assert db.get(MatchBoard, 1) is None
    engine.dispose()
