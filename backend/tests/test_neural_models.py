import asyncio
import json
import os
import sqlite3
from contextlib import ExitStack
from math import tanh
from time import monotonic, sleep
from uuid import uuid4

import numpy as np
import pytest
from fastapi.testclient import TestClient

from backend.main import create_app
from backend.neural.format import UPLOAD_LIMIT, controller_payload, parse_model
from backend.neural.onnx_model import SHAPES, build_model, parse_onnx
from backend.training.cnn import CHANNELS, encode_window
from backend.training.vision import python_observation
from backend.tests.test_matches import register, send, subscribe
from backend.training.executor import Executor
from backend.training.maps import ArenaConfig, generate_map
from backend.training.neural_policy import (
    ACTIONS,
    SHAPE,
    WEIGHTS,
    action_scores,
    decide_neural,
    encode_observation,
)
from backend.training.state import ArenaState, Snake, build_observation
from ml.export_policy import fixture_layers

LIBRARY = "/api/neural/models"


def account_ids(path, *usernames):
    with sqlite3.connect(path) as db:
        accounts = dict(db.execute("SELECT username, id FROM teams"))
    return [accounts[username] for username in usernames]


def file_data():
    return {
        "format": "snake-arena-model",
        "version": 1,
        "observation_version": 1,
        "name": "Проверка формата",
        "architecture": list(SHAPE),
        "activation": "tanh",
        "actions": list(ACTIONS),
        "layers": fixture_layers(),
    }


def upload(client, headers, model=None):
    return client.post(
        LIBRARY,
        headers=headers,
        content=(model if model is not None else cnn_fixture()).SerializeToString(),
    )


def reference_state():
    return ArenaState(
        width=8,
        height=8,
        tick=2,
        tick_limit=10,
        snakes=(
            Snake(
                id=1, name="А", body=((3, 3), (2, 3)), direction="RIGHT", shield_until=9
            ),
        ),
        food={(4, 3): "normal", (3, 1): "gold"},
        shields=frozenset({(3, 2)}),
        poison=frozenset({(3, 4)}),
        water=frozenset({(4, 3)}),
    )


def cnn_fixture():
    arrays = {key: np.zeros(shape, np.float32) for key, shape in SHAPES.items()}
    arrays["action.bias"][:] = [4, 3, 2, 1]
    return build_model("Проверка формата", arrays)


def test_training_notebook_download(tmp_path):
    with TestClient(create_app(tmp_path / "arena.db")) as client:
        response = client.get(f"{LIBRARY}/training.ipynb")
        assert response.status_code == 200
        assert "snake-arena.ipynb" in response.headers["content-disposition"]
        cells = response.json()["cells"]
        assert "files.download(str(model_path))" in "".join(cells[-1]["source"])
        source = "\n".join("".join(cell["source"]) for cell in cells)
        assert "death_penalty = 2.0" in source
        assert 'evaluate_onnx("snake.onnx")' in source
        for cell in cells:
            source = "".join(cell["source"])
            if cell["cell_type"] == "code" and not source.startswith("%pip"):
                compile(source, "snake-arena.ipynb", "exec")


def test_cnn_accepts_only_arena_graph():
    model = cnn_fixture()
    _, raw = parse_onnx(model.SerializeToString())
    assert controller_payload(raw).cnn
    model.graph.node[0].op_type = "Identity"
    with pytest.raises(ValueError):
        parse_onnx(model.SerializeToString())
    model = cnn_fixture()
    model.graph.initializer[0].external_data.add(key="location", value="weights.bin")
    with pytest.raises(ValueError):
        parse_onnx(model.SerializeToString())
    model = cnn_fixture()
    model.graph.initializer[-1].raw_data = np.full(4, np.nan, np.float32).tobytes()
    with pytest.raises(ValueError):
        parse_onnx(model.SerializeToString())


def test_cnn_uses_python_visibility():
    obs = build_observation(reference_state(), 1)
    board = encode_window(python_observation(obs))["board"]
    assert board[CHANNELS.index("щит"), 4, 5] == 1
    assert board[CHANNELS.index("вне поля зрения"), 5, 8] == 1
    obs["food"].append({"cell": [6, 3], "kind": "normal"})
    assert np.array_equal(board, encode_window(python_observation(obs))["board"])
    obs["self"]["length"] = 3
    assert (
        encode_window(python_observation(obs))["board"][CHANNELS.index("яблоко"), 5, 8]
        == 1
    )


def test_observation_and_policy_match_reference():
    state = reference_state()
    features = encode_observation(build_observation(state, 1))
    assert features == [
        0,
        1,
        0,
        0,
        0,
        0,
        0,
        0,
        1,
        2 / 64,
        1 / 64,
        1,
        1,
        0,
        0,
        0,
        0,
        0,
        1,
        0,
        0,
        3 / 64,
        0,
        1,
        0,
        0,
        0,
        0,
        1,
        0,
        0,
        2 / 64,
        3 / 64,
        0,
        0,
        0,
        1,
        0,
        0,
        0,
        0,
        0,
        2 / 64,
        3 / 64,
        2 / 64,
        0.7,
        0.8,
        0,
    ]
    model = file_data()
    first, second, output = model["layers"]
    first["weights"][4][12] = 0.5
    second["weights"][3][4] = -2
    output["weights"][0][3] = 3
    output["biases"] = [0, 1, 1, 10]
    _, raw = parse_model(json.dumps(model).encode())
    assert action_scores(features, WEIGHTS.unpack(raw)) == pytest.approx(
        [3 * tanh(-2 * tanh(0.5)), 1, 1, 10]
    )
    wire = controller_payload(raw).weights
    assert decide_neural(wire, build_observation(state, 1))["direction"] == "RIGHT"
    snake = state.snakes[0].model_copy(update={"target": (4, 3), "direction": "RIGHT"})
    water = build_observation(state.model_copy(update={"snakes": (snake,)}), 1)
    assert encode_observation(water)[-1] == 1
    assert decide_neural(wire, water) == {"direction": "RIGHT", "memory": None}


def test_neural_library_rejects_bad_files_and_is_private(tmp_path):
    path = tmp_path / "arena.db"
    with TestClient(create_app(path)) as client:
        owner = register(client, "Owner")
        other = register(client, "Other")
        host = register(client, "Host", "organizer")
        owner_id = client.get("/api/auth/me", headers=owner).json()["id"]
        stale = other | {"X-Snake-Team-ID": str(owner_id)}
        owner = owner | {"X-Snake-Team-ID": str(owner_id)}
        assert client.get(LIBRARY, headers=stale).status_code == 409
        assert upload(client, stale).status_code == 409
        assert client.get(LIBRARY, headers=other).json() == []
        assert upload(client, {"cookie": ""}).status_code == 401
        assert upload(client, host).status_code == 403
        assert client.post(LIBRARY, headers=owner, content=b"{").status_code == 422
        assert (
            client.post(
                LIBRARY, headers=owner, content=b" " * (UPLOAD_LIMIT + 1)
            ).status_code
            == 413
        )
        legacy = json.dumps(file_data()).encode()
        for declared in [None, "snakeai", "onnx"]:
            headers = (
                owner if declared is None else owner | {"X-Snake-Format": declared}
            )
            assert (
                client.post(LIBRARY, headers=headers, content=legacy).status_code == 422
            )
        wrong_graph = cnn_fixture()
        wrong_graph.graph.node[0].op_type = "Identity"
        assert upload(client, owner, wrong_graph).status_code == 422
        for invalid in [float("nan"), float("inf"), 65]:
            model = cnn_fixture()
            model.graph.initializer[-1].raw_data = np.full(
                4, invalid, np.float32
            ).tobytes()
            assert upload(client, owner, model).status_code == 422
        saved = upload(client, owner)
        assert saved.status_code == 201
        assert saved.json()["observation_version"] == 2
        assert set(saved.json()) == {
            "id",
            "name",
            "architecture",
            "observation_version",
            "size_bytes",
        }
        path = f"{LIBRARY}/{saved.json()['id']}"
        assert client.get(LIBRARY, headers=other).json() == []
        assert client.get(path, headers=other).status_code == 404
        assert client.post(path + "/validate", headers=other).status_code == 404
        assert client.delete(path, headers=other).status_code == 404
        assert client.delete(path, headers=owner).status_code == 204


@pytest.mark.parametrize("kind", ["python", "neural", "blocks"])
def test_match_restricts_controller_and_updates_organizer_readiness(tmp_path, kind):
    path = tmp_path / "arena.db"
    with TestClient(create_app(path)) as client:
        host = register(client, "Host", "organizer")
        first = register(client, "First")
        second = register(client, "Second")
        headers = [first, second]
        team_ids = account_ids(path, "First", "Second")
        model_ids = [upload(client, team).json()["id"] for team in headers]
        with (
            client.websocket_connect("/api/ws", headers=host) as organizer,
            client.websocket_connect("/api/ws", headers=first) as a,
            client.websocket_connect("/api/ws", headers=second) as b,
        ):
            settings = {"capacity": 2, "board_size": 16}
            for invalid in ([], ["python", "python"], ["other"]):
                result = send(
                    organizer,
                    "create_match",
                    settings | {"allowed_controller_types": invalid},
                )
                assert result["code"] == "invalid_request"
            target = {
                "match_id": send(
                    organizer,
                    "create_match",
                    settings | {"allowed_controller_types": [kind]},
                )["payload"]["id"]
            }
            for player in (a, b):
                assert send(player, "join_match", target)["type"] == "result"
            assert send(organizer, "start_preparation", target)["type"] == "result"
            initial = subscribe(organizer, "lobby", **target)
            assert initial["allowed_controller_types"] == [kind]
            assert initial["ready_team_ids"] == []
            blocks = {
                "rules": [
                    {
                        "match": "any",
                        "color": 2,
                        "conditions": [
                            {
                                "turn": "straight",
                                "metric": "water",
                                "comparison": "eq",
                                "target": 1,
                            },
                            {
                                "turn": "straight",
                                "metric": "poison",
                                "comparison": "eq",
                                "target": 1,
                            },
                        ],
                        "action": {"space": 1, "food": 3, "poison": 15, "water": 2},
                    }
                ],
                "fallback": "space",
            }
            for index, (player, model_id) in enumerate(zip((a, b), model_ids)):
                code = {"source": "def decide(state, memory): return None"}
                model = {"model_id": model_id}
                candidates = {
                    "python": code,
                    "neural": model,
                    "blocks": {"blocks": blocks},
                }
                accepted = candidates.pop(kind)
                for rejected in candidates.values():
                    assert (
                        send(player, "submit_version", target | rejected)["code"]
                        == "controller_type_not_allowed"
                    )
                assert (
                    send(player, "submit_version", target | accepted)["type"]
                    == "result"
                )
                organizer_snapshot = organizer.receive_json()["payload"]
                assert organizer_snapshot["ready_team_ids"] == team_ids[: index + 1]
                assert organizer_snapshot["versions"] == []
            private = subscribe(b, "lobby", **target)["versions"]
            assert len(private) == 1
            assert private[0].get("model_id") == (
                model_ids[1] if kind == "neural" else None
            )
            assert private[0].get("blocks") == (blocks if kind == "blocks" else None)
            assert send(organizer, "start_match_early", target)["type"] == "result"
            while True:
                status = organizer.receive_json()["payload"]
                if status["status"] == "countdown":
                    break
                assert status["status"] == "preparing"
            assert [snake["id"] for snake in status["arena"]["snakes"]] == team_ids


@pytest.mark.skipif(
    not os.environ.get("SNAKE_RUNNER_TOKEN"), reason="Нужен изолированный Docker Runner"
)
@pytest.mark.parametrize("cnn", [False, True])
def test_neural_training_and_mixed_match_with_real_runner(tmp_path, cnn):
    path = tmp_path / "arena.db"
    with TestClient(create_app(path)) as client:
        host = register(client, "Host", "organizer")
        owner = register(client, "Owner")
        other = register(client, "Other")
        if cnn:
            uploaded = upload(client, owner)
        else:
            # Воспроизводим запись, загруженную до перехода на ONNX.
            legacy = json.dumps(file_data()).encode()
            name, parameters = parse_model(legacy)
            (owner_id,) = account_ids(path, "Owner")
            with sqlite3.connect(path) as db:
                model_id = db.execute(
                    "INSERT INTO neural_models (team_id, name, parameters, size_bytes) VALUES (?, ?, ?, ?)",
                    (owner_id, name, parameters, len(legacy)),
                ).lastrowid
            uploaded = client.get(f"{LIBRARY}/{model_id}", headers=owner)
        assert uploaded.json()["observation_version"] == (2 if cnn else 1)
        model_id = uploaded.json()["id"]
        valid = client.post(f"{LIBRARY}/{model_id}/validate", headers=owner).json()
        assert valid["ok"] and valid["elapsed_ms"] >= 0
        training = {
            "model_id": model_id,
            "draft": {"seed": 17, "cleared": True, "config": {"tick_limit": 8}},
            "bots": ["random"],
        }
        assert (
            client.post("/api/training/runs", headers=other, json=training).status_code
            == 404
        )
        started = client.post("/api/training/runs", headers=owner, json=training)
        assert started.status_code == 201
        run = "/api/training/runs/" + started.json()["id"]
        step = client.post(
            run + "/step", headers=owner, json={"expected_tick": 0}
        ).json()
        assert step["arena"]["tick"] == 1 and step["sample"]["elapsed_ms"] >= 0
        with client.websocket_connect(
            run + "/play?duration_ms=250", headers=owner
        ) as playback:
            assert playback.receive_json()["arena"]["tick"] == 1
            assert playback.receive_json()["arena"]["tick"] == 2
        client.delete(run, headers=owner)
        with (
            client.websocket_connect("/api/ws", headers=host) as organizer,
            client.websocket_connect("/api/ws", headers=owner) as neural,
            client.websocket_connect("/api/ws", headers=other) as python,
        ):
            match = send(
                organizer,
                "create_match",
                {
                    "capacity": 2,
                    "board_size": 24,
                    "tick_limit": 3,
                    "allowed_controller_types": ["python", "neural"],
                    "rules": {
                        "championship": True,
                        "mode": "score_attack",
                        "interval_ms": 300,
                    },
                    "round_schedule": [
                        {"preparation_minutes": 2},
                        {"preparation_minutes": 2, "break_before_minutes": 0},
                    ],
                },
            )["payload"]["id"]
            target = {"match_id": match}
            for entry in (neural, python):
                assert send(entry, "join_match", target)["type"] == "result"
            assert send(organizer, "start_preparation", target)["type"] == "result"
            assert (
                send(python, "submit_version", target | {"model_id": model_id})["code"]
                == "model_not_found"
            )
            key = uuid4().hex
            for _ in range(2):
                assert (
                    send(
                        neural, "submit_version", target | {"model_id": model_id}, key
                    )["type"]
                    == "result"
                )
            versions = subscribe(neural, "lobby", **target)["versions"]
            assert len(versions) == 1 and versions[0]["selected"]
            assert versions[0]["model_id"] == model_id and "source" not in versions[0]
            assert (
                client.delete(f"{LIBRARY}/{model_id}", headers=owner).status_code == 409
            )
            source = "def decide(state, memory): return {'direction': state['self']['direction'], 'memory': None}"
            assert (
                send(python, "submit_version", target | {"source": source})["type"]
                == "result"
            )
            assert "model_id" not in subscribe(python, "lobby", **target)["versions"][0]
            assert send(organizer, "pause_preparation", target)["type"] == "result"
            assert (
                send(neural, "submit_version", target | {"model_id": model_id})["code"]
                == "preparation_ended"
            )
            assert send(organizer, "resume_preparation", target)["type"] == "result"

    with (
        TestClient(create_app(path)) as client,
        client.websocket_connect("/api/ws", headers=host) as organizer,
        client.websocket_connect("/api/ws", headers=owner) as neural,
        client.websocket_connect("/api/ws", headers=other) as python,
    ):
        assert subscribe(neural, "lobby", **target)["versions"] == versions
        replay = f"/api/matches/{match}/replay"

        def finish_round(number):
            assert send(organizer, "start_match_early", target)["type"] == "result"
            deadline = monotonic() + 10
            while monotonic() < deadline:
                frames = client.get(
                    replay, headers=host, params={"round_number": number}
                ).json()
                if isinstance(frames, list) and frames and frames[-1]["finished"]:
                    return frames
                sleep(0.05)
            pytest.fail(f"Раунд {number} не завершился")

        frames = finish_round(1)
        assert len(frames) >= 2 and len(frames[0]["snakes"]) == 2
        assert not {"model_id", "weights", "source", "versions"} & frames[0].keys()
        private_stats = client.get(
            f"/api/matches/{match}/statistics",
            headers=owner,
            params={"round_number": 1},
        )
        assert private_stats.status_code == 200 and "elapsed_ms" in private_stats.text
        model2 = upload(client, other).json()["id"]
        assert subscribe(neural, "lobby", **target)["round_number"] == 2
        assert (
            send(python, "submit_version", target | {"model_id": model2})["type"]
            == "result"
        )
        assert len(finish_round(2)[0]["snakes"]) == 2
        completed = subscribe(organizer, "lobby", **target)
        assert completed["rules"]["mode"] == "score_attack"
        assert completed["tick_duration_ms"] == 300
        assert [row["played"] for row in completed["standings"]] == [2, 2]


@pytest.mark.skipif(
    not os.environ.get("SNAKE_RUNNER_TOKEN"), reason="Нужен изолированный Docker Runner"
)
@pytest.mark.parametrize("cnn", [False, True])
def test_four_policies_compute_moves_on_maximum_map(cnn):
    async def compute():
        _, raw = (
            parse_onnx(cnn_fixture().SerializeToString())
            if cnn
            else parse_model(json.dumps(file_data()).encode())
        )
        network = controller_payload(raw)
        state = generate_map(ArenaConfig(width=32, height=32, snake_count=4), 71)
        executor = Executor()
        observations = [build_observation(state, player.id) for player in state.snakes]
        results = await asyncio.gather(
            *(
                executor.decide_measured(network, observation, None, online=True)
                for observation in observations
            )
        )
        for (direction, memory, elapsed), observation in zip(results, observations):
            assert direction in observation["self"]["allowed_directions"]
            if cnn:
                assert direction == next(
                    a for a in ACTIONS if a in observation["self"]["allowed_directions"]
                )
            assert memory is None and elapsed >= 0

    asyncio.run(compute())


@pytest.mark.skipif(
    not os.environ.get("SNAKE_RUNNER_TOKEN"), reason="Нужен изолированный Docker Runner"
)
def test_four_neural_teams_in_one_match(tmp_path):
    with (
        TestClient(create_app(tmp_path / "arena.db")) as client,
        ExitStack() as sockets,
    ):
        host = register(client, "Host", "organizer")
        organizer = sockets.enter_context(
            client.websocket_connect("/api/ws", headers=host)
        )
        match = send(
            organizer,
            "create_match",
            {
                "capacity": 4,
                "board_size": 32,
                "tick_limit": 3,
            },
        )["payload"]["id"]
        target = {"match_id": match}
        teams = []
        for index in range(4):
            headers = register(client, f"Team{index}")
            model_id = upload(client, headers).json()["id"]
            socket = sockets.enter_context(
                client.websocket_connect("/api/ws", headers=headers)
            )
            assert send(socket, "join_match", target)["type"] == "result"
            teams.append((socket, model_id))
        assert send(organizer, "start_preparation", target)["type"] == "result"
        for socket, model_id in teams:
            assert (
                send(socket, "submit_version", target | {"model_id": model_id})["type"]
                == "result"
            )
        assert send(organizer, "start_match_early", target)["type"] == "result"
        deadline = monotonic() + 10
        while monotonic() < deadline:
            frames = client.get(f"/api/matches/{match}/replay", headers=host).json()
            if isinstance(frames, list) and frames and frames[-1]["finished"]:
                assert len(frames[0]["snakes"]) == 4
                assert frames[0]["width"] == frames[0]["height"] == 32
                break
            sleep(0.05)
        else:
            pytest.fail("Матч четырёх нейросетей не завершился")
