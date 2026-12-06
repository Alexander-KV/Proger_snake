from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session, create_engine

from backend.main import create_app
from backend.matches import advance_round
from backend.models import MatchRound
from backend.tests.test_matches import register, send, subscribe
from backend.tests.test_training_api import Decisions
from backend.training.state import decode_state

MAPS = "/api/training/maps"


@pytest.mark.parametrize(
    "objects,error",
    [
        (
            [{"cell": [0, 0], "kind": "water"}, {"cell": [0, 0], "kind": "normal"}],
            "только один объект",
        ),
        ([{"cell": [3, 2], "kind": "water"}], "первый ход"),
        ([{"cell": [2, 2], "kind": "obstacle"}], "стартовые клетки"),
        ([{"cell": [16, 0], "kind": "shield"}], "за пределами поля"),
    ],
)
def test_invalid_manual_layout_cannot_be_saved_or_played(tmp_path, objects, error):
    with TestClient(
        create_app(tmp_path / "invalid.db", executor=Decisions())
    ) as client:
        owner = register(client, "Owner")
        draft = {"seed": 12, "objects": objects}
        saved = client.post(MAPS, headers=owner, json={"name": "Карта", "draft": draft})
        assert saved.status_code == 422
        assert error in saved.json()["detail"]
        run = client.post(
            "/api/training/runs",
            headers=owner,
            json={"source": "fixture", "draft": draft, "bots": ["hunter"]},
        )
        assert run.status_code == 422
        assert client.get(MAPS, headers=owner).json() == []


def test_regeneration_and_clear_replace_manual_objects(tmp_path):
    with TestClient(create_app(tmp_path / "generate.db")) as client:
        owner = register(client, "Owner")
        draft = {"seed": 42, "objects": [{"cell": [0, 0], "kind": "water"}]}
        generated = client.post(MAPS + "/generate", headers=owner, json=draft).json()
        assert generated["draft"]["objects"] is None
        assert len(generated["arena"]["water"]) == 12
        assert (
            client.post(MAPS + "/generate", headers=owner, json=draft).json()
            == generated
        )
        regenerated = client.post(
            MAPS + "/generate", headers=owner, json=draft | {"seed": 43}
        ).json()
        assert regenerated["arena"]["water"] != generated["arena"]["water"]
        assert regenerated["arena"]["snakes"] == generated["arena"]["snakes"]

        cleared = client.post(MAPS + "/clear", headers=owner, json=draft).json()
        assert cleared["draft"]["seed"] == 42
        assert cleared["draft"]["cleared"]
        assert cleared["arena"]["snakes"] == generated["arena"]["snakes"]
        assert not any(
            cleared["arena"][key]
            for key in ("food", "water", "obstacles", "poison", "powerups")
        )


def test_saved_map_used_by_training_and_frozen_into_online_match(tmp_path):
    path = tmp_path / "shared.db"
    draft = {
        "seed": 2026,
        "config": {
            "width": 10,
            "height": 9,
            "snake_count": 3,
            "normal_refill_ticks": 4,
        },
        "objects": [
            {"cell": [0, 0], "kind": "obstacle"},
            {"cell": [5, 4], "kind": "water"},
            {"cell": [4, 3], "kind": "normal"},
            {"cell": [9, 0], "kind": "shield"},
            {"cell": [0, 8], "kind": "gold"},
        ],
    }

    with TestClient(create_app(path, executor=Decisions())) as client:
        host, guest = register(client, "Host"), register(client, "Guest")
        organizer = register(client, "Organizer", "organizer")
        outsider = register(client, "Outsider", "organizer")
        saved = client.post(MAPS, headers=host, json={"name": "Ручная", "draft": draft})
        assert saved.status_code == 201
        selected = saved.json()
        map_id = selected["id"]
        assert selected["draft"]["objects"] == draft["objects"]
        assert selected["bots"] == ["hunter", "pathfinding"]
        assert client.get(f"{MAPS}/{map_id}", headers=host).json() == selected
        assert client.get(f"{MAPS}/{map_id}", headers=guest).status_code == 404
        run = client.post(
            "/api/training/runs",
            headers=host,
            json={"source": "fixture", "map_id": map_id},
        )
        assert run.status_code == 201
        initial = run.json()["arena"]
        reference = selected["arena"]
        object_keys = ("food", "water", "obstacles", "poison", "powerups")
        assert all(initial[key] == reference[key] for key in object_keys)
        assert [snake["body"] for snake in initial["snakes"]] == [
            snake["body"] for snake in reference["snakes"]
        ]
        match_map = client.post(
            MAPS, headers=organizer, json={"name": "Ручная", "draft": draft}
        )
        assert match_map.status_code == 201
        match_map_id = match_map.json()["id"]

        with (
            client.websocket_connect("/api/ws", headers=host) as first,
            client.websocket_connect("/api/ws", headers=guest) as second,
            client.websocket_connect("/api/ws", headers=organizer) as control,
            client.websocket_connect("/api/ws", headers=outsider) as other,
        ):
            request = {
                "capacity": 2,
                "map_id": match_map_id,
            }
            assert send(other, "create_match", request)["code"] == "map_not_found"
            assert (
                send(control, "create_match", request | {"capacity": 4})["code"]
                == "invalid_request"
            )
            request_id = uuid4().hex
            match_id = send(control, "create_match", request, request_id)["payload"][
                "id"
            ]
            target = {"match_id": match_id}
            lobby = subscribe(control, "lobby", **target)
            assert lobby["map_name"] == "Ручная"
            assert (lobby["width"], lobby["height"]) == (10, 9)

            edited = client.put(
                f"{MAPS}/{match_map_id}",
                headers=organizer,
                json={"name": "Новая", "draft": draft | {"seed": 25, "objects": []}},
            )
            assert edited.status_code == 200 and not edited.json()["arena"]["food"]
            assert (
                send(control, "create_match", request, request_id)["payload"]["id"]
                == match_id
            )
            for socket in (first, second):
                assert send(socket, "join_match", target)["type"] == "result"
            assert (
                send(control, "start_preparation", target | {"preparation_minutes": 1})[
                    "type"
                ]
                == "result"
            )
            for socket in (first, second):
                assert (
                    send(socket, "submit_version", target | {"source": "fixture"})[
                        "type"
                    ]
                    == "result"
                )

    engine = create_engine(f"sqlite:///{path}")
    with Session(engine) as db:
        db.get_one(MatchRound, match_id).next_at = 0
        db.commit()
        assert advance_round(db, match_id)[1:] == (True, True)
        game = db.get_one(MatchRound, match_id).game["state"]
        state = decode_state(game)
        assert state.seed == 2026
        assert state.food_refill_ticks["normal"] == 4
        assert [snake.name for snake in state.snakes] == ["Host", "Guest"]
        assert [[list(cell) for cell in snake.body] for snake in state.snakes] == [
            snake["body"] for snake in reference["snakes"][:2]
        ]
        assert state.obstacles == {(0, 0)}
        assert state.water == {(5, 4)}
        assert state.food == {(4, 3): "normal", (0, 8): "gold"}
        assert state.shields == {(9, 0)}
    engine.dispose()


def test_online_match_can_use_unsaved_draft(tmp_path):
    with TestClient(create_app(tmp_path / "unsaved.db")) as client:
        host = register(client, "Host", "organizer")
        with client.websocket_connect("/api/ws", headers=host) as socket:
            data = {
                "capacity": 2,
                "organizer_role": "organizer_observer",
                "map_draft": {
                    "seed": 5,
                    "objects": [{"cell": [15, 11], "kind": "shield"}],
                },
            }
            key = uuid4().hex
            match_id = send(socket, "create_match", data, key)["payload"]["id"]
            assert send(socket, "create_match", data, key)["payload"]["id"] == match_id
            lobby = subscribe(socket, "lobby", match_id=match_id)
            assert (lobby["width"], lobby["height"], lobby["board"]["shields"]) == (
                16,
                12,
                1,
            )
            assert lobby["board"]["normal"] == 0
