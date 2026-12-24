import asyncio
from concurrent.futures import ThreadPoolExecutor
from threading import Event

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from backend.main import create_app
from backend.tests.test_matches import register
from backend.training.executor import AlgorithmError


class Decisions:
    async def ready(self):
        return None

    async def bot(self, bot, observation, seed):
        return observation["self"]["direction"]

    async def decide(self, source, observation, memory, **kwargs):
        if memory:
            raise AlgorithmError("runtime", "Ошибка на следующем такте", 2)
        return observation["self"]["direction"], {"used": True}


def test_private_saved_map_and_step_conflict(tmp_path):
    with TestClient(
        create_app(tmp_path / "training.db", executor=Decisions())
    ) as client:
        owner = register(client, "Owner")
        visitor = register(client, "Visitor")
        root = "/api/training"
        draft = {"seed": 4, "cleared": True, "config": {"tick_limit": 4}}
        assert (
            client.post(
                root + "/maps/generate",
                json=draft,
                headers=owner | {"origin": "https://elsewhere.test"},
            ).status_code
            == 403
        )
        saved = client.post(
            root + "/maps",
            headers=owner,
            json={"name": "Карта", "draft": draft, "bots": ["hunter"]},
        )
        assert saved.status_code == 201
        map_id = saved.json()["id"]
        assert client.get(root + "/maps", headers=visitor).json() == []
        start = client.post(
            root + "/runs", headers=owner, json={"map_id": map_id, "source": "fixture"}
        )
        assert start.status_code == 201
        run = root + "/runs/" + start.json()["id"]
        assert client.get(run, headers=visitor).status_code == 404
        assert client.get(run, headers={"cookie": ""}).status_code == 401

        def first_step(_):
            return client.post(run + "/step", headers=owner, json={"expected_tick": 0})

        with ThreadPoolExecutor(max_workers=2) as pool:
            responses = list(pool.map(first_step, range(2)))
        assert sorted(response.status_code for response in responses) == [200, 409]
        assert all(response.json()["arena"]["tick"] == 1 for response in responses)
        second = client.post(run + "/step", headers=owner, json={"expected_tick": 1})
        assert second.json()["error"]["line"] == 2
        assert second.json()["arena"]["tick"] == 2
        restarted = client.post(
            root + "/runs",
            headers=owner,
            json={
                "map_id": map_id,
                "source": "fixture",
                "replace_run": start.json()["id"],
            },
        )
        assert restarted.json()["arena"] == start.json()["arena"]
        assert client.get(run, headers=owner).status_code == 404

        assert client.delete(run, headers=owner).status_code == 204
        restarted_path = root + "/runs/" + restarted.json()["id"]
        assert client.delete(restarted_path, headers=visitor).status_code == 204
        assert client.get(restarted_path, headers=owner).status_code == 200
        assert client.delete(restarted_path, headers=owner).status_code == 204
        assert client.delete(restarted_path, headers=owner).status_code == 204


def test_training_stream_pushes_ticks_and_releases_run_for_manual_step(tmp_path):
    with TestClient(create_app(tmp_path / "stream.db", executor=Decisions())) as client:
        owner = register(client, "Owner") | {"origin": "http://testserver"}
        visitor = register(client, "Visitor") | {"origin": "http://testserver"}
        start = client.post(
            "/api/training/runs",
            headers=owner,
            json={
                "draft": {"seed": 4, "cleared": True, "config": {"tick_limit": 8}},
                "bots": ["hunter"],
                "source": "fixture",
            },
        )
        assert start.status_code == 201
        path = "/api/training/runs/" + start.json()["id"]

        with (
            pytest.raises(WebSocketDisconnect),
            client.websocket_connect(path + "/play?duration_ms=80", headers=visitor),
        ):
            pass
        with client.websocket_connect(
            path + "/play?duration_ms=80", headers=owner
        ) as ws:
            assert ws.receive_json()["arena"]["tick"] == 0
            assert ws.receive_json()["arena"]["tick"] == 1
            assert ws.receive_json()["arena"]["tick"] == 2
            ws.send_json({"type": "pause"})
            message = ws.receive_json()
            if "arena" in message:
                assert message["arena"]["tick"] == 3
                message = ws.receive_json()
            assert message == {"type": "paused"}
        tick = client.get(path, headers=owner).json()["arena"]["tick"]
        response = client.post(
            path + "/step", headers=owner, json={"expected_tick": tick}
        )
        assert response.status_code == 200
        assert response.json()["arena"]["tick"] == tick + 1


def test_regeneration_and_training_with_fifteen_bots(tmp_path):
    with TestClient(create_app(tmp_path / "large.db", executor=Decisions())) as client:
        owner = register(client, "Owner")
        root = "/api/training"
        config = {"width": 24, "height": 24, "snake_count": 16}
        first = client.post(
            root + "/maps/generate", json={"seed": 1, "config": config}, headers=owner
        )
        next_map = client.post(
            root + "/maps/generate", json={"seed": 2, "config": config}, headers=owner
        )
        assert first.status_code == next_map.status_code == 200
        assert first.json()["reserved"] != next_map.json()["reserved"]
        layout = next_map.json()
        saved = client.post(
            root + "/maps",
            json={
                "name": "Большая карта",
                "draft": layout["draft"],
                "bots": ["hunter"] * 15,
            },
            headers=owner,
        )
        assert saved.status_code == 201
        assert saved.json()["reserved"] == layout["reserved"]
        run = client.post(
            root + "/runs",
            json={
                "map_id": saved.json()["id"],
                "source": "fixture",
            },
            headers=owner,
        )
        assert run.status_code == 201
        assert len(run.json()["arena"]["snakes"]) == 16


def test_saved_map_names_are_unique_per_account(tmp_path):
    with TestClient(
        create_app(tmp_path / "training.db", executor=Decisions())
    ) as client:
        owner = register(client, "Owner")
        visitor = register(client, "Visitor")
        url = "/api/training/maps"
        draft = {"seed": 4, "cleared": True}
        first = client.post(url, headers=owner, json={"name": "Карта", "draft": draft})
        other = client.post(url, headers=owner, json={"name": "Другая", "draft": draft})
        assert first.status_code == other.status_code == 201
        duplicate = {"name": "  кАрТа  ", "draft": draft}
        assert client.post(url, headers=owner, json=duplicate).status_code == 409
        assert (
            client.put(
                f"{url}/{other.json()['id']}", headers=owner, json=duplicate
            ).status_code
            == 409
        )
        assert (
            client.put(
                f"{url}/{first.json()['id']}", headers=owner, json=duplicate
            ).status_code
            == 200
        )
        assert client.post(url, headers=visitor, json=duplicate).status_code == 201


@pytest.mark.parametrize("pause", [True, False])
def test_training_stream_cancels_pending_decision(tmp_path, pause):
    started = Event()
    cancelled = Event()

    class SlowFirstDecision(Decisions):
        async def decide(self, source, observation, memory, **kwargs):
            if not started.is_set():
                started.set()
                try:
                    await asyncio.Event().wait()
                finally:
                    cancelled.set()
            return await super().decide(source, observation, memory, **kwargs)

    with TestClient(
        create_app(tmp_path / "pause.db", executor=SlowFirstDecision())
    ) as client:
        owner = register(client, "Owner") | {"origin": "http://testserver"}
        root = "/api/training/runs"
        response = client.post(
            root,
            headers=owner,
            json={
                "draft": {"seed": 4, "cleared": True},
                "bots": ["hunter"],
                "source": "fixture",
            },
        )
        assert response.status_code == 201
        path = root + "/" + response.json()["id"]
        with client.websocket_connect(
            path + "/play?duration_ms=640", headers=owner
        ) as ws:
            assert ws.receive_json()["arena"]["tick"] == 0
            assert started.wait(1)
            if pause:
                ws.send_json({"type": "pause"})
                assert ws.receive_json() == {"type": "paused"}
        assert cancelled.wait(1)
        result = client.post(path + "/step", headers=owner, json={"expected_tick": 0})
        assert result.status_code == 200
        assert result.json()["arena"]["tick"] == 1
