from time import time
from uuid import uuid4

import pytest
from sqlmodel import Session, SQLModel, create_engine

from backend.matches import MatchError, Subscription, advance_round, mutate, snapshot
from backend.models import Match, MatchRound, Team
from backend.training.state import decode_state


@pytest.mark.parametrize(("early_start", "custom_map"), [(False, False), (True, True)])
@pytest.mark.parametrize("with_second_submission", [True, False])
def test_preparation_cutoff_versions_and_results_access(
    tmp_path, monkeypatch, with_second_submission, early_start, custom_map
):
    engine = create_engine(f"sqlite:///{tmp_path / 'match.db'}")
    SQLModel.metadata.create_all(engine)
    now = time()
    monkeypatch.setattr("backend.matches.time", lambda: now)

    with Session(engine) as db:
        for id in range(1, 6):
            db.add(
                Team(
                    id=id,
                    username=str(id),
                    name=f"Команда {id}",
                    password_hash="fixture",
                    role="organizer" if id == 1 else "participant",
                )
            )
        db.commit()

    def act(id, action, **data):
        key = data.pop("key", None) or uuid4().hex
        with Session(engine) as db:
            return mutate(db, id, action, data, key)

    settings = (
        {
            "map_draft": {
                "config": {"width": 20, "height": 12, "snake_count": 3},
                "seed": 42,
                "objects": [{"cell": [10, 5], "kind": "water"}],
            }
        }
        if custom_map
        else {"board_size": 16}
    )
    match, _, _ = act(
        1, "create_match", capacity=3, preparation_minutes=2, tick_limit=75, **settings
    )
    target = {"match_id": match}
    for id in (2, 3, 4):
        act(id, "join_match", **target)

    _, _, deadline = act(1, "start_preparation", **target)
    assert deadline == now + 120
    key = uuid4().hex
    assert act(2, "submit_version", **target, source="selected", key=key)[1]
    assert not act(2, "submit_version", **target, source="selected", key=key)[1]
    act(2, "submit_version", **target, source="newer")
    if with_second_submission:
        act(3, "submit_version", **target, source="default")
    with Session(engine) as db:
        view = Subscription(view="lobby", **target)
        mine = snapshot(db, 2, view)
        other = snapshot(db, 3, view)
        assert [v["name"] for v in mine["versions"]] == ["Версия #1", "Версия #2"]
        assert not any(v["source"] == "selected" for v in other["versions"])
        selected = mine["versions"][0]["id"]
    act(2, "select_version", **target, version_id=selected)
    now += 20
    act(1, "pause_preparation", **target)
    now += 500
    with Session(engine) as db:
        assert advance_round(db, match) == (None, False, False)
    _, _, deadline = act(1, "resume_preparation", **target)
    assert deadline == now + 100
    act(2, "rename_version", **target, version_id=selected, name="Финал")
    assert len(set(mine["snake_colors"].values())) == 3
    act(2, "select_skin", **target, skin=1)
    act(3, "select_skin", **target, skin=1)
    with Session(engine) as db:
        assert snapshot(db, 4, view)["snake_skins"] == {"2": 1, "3": 1}
    act(2, "select_skin", **target, skin=None)
    with Session(engine) as db:
        assert snapshot(db, 2, view)["snake_skins"] == {"3": 1}
    act(2, "select_skin", **target, skin=2)
    if early_start:
        with pytest.raises(MatchError, match="только организатору"):
            act(2, "start_match_early", **target)
        assert act(1, "start_match_early", **target)[1:] == (True, now)
    else:
        now = deadline
    with pytest.raises(MatchError, match="Подготовка завершена"):
        act(2, "submit_version", **target, source="late")
    with pytest.raises(MatchError, match="во время подготовки"):
        act(2, "select_skin", **target, skin=3)
    with Session(engine) as db:
        assert advance_round(db, match)[1:] == (True, True)
        result = snapshot(db, 4, view)
        assert snapshot(db, 5, view)["my_role"] == "spectator"
        assert result["skipped"][-1]["id"] == 4
        assert result["versions"] == []
        game = db.get_one(MatchRound, match).game
        assert result["tick_limit"] == 75
        assert game["versions"]["2"] == selected
        state = decode_state(game["state"])
        assert state.tick_limit == 75
        assert result["status"] == (
            "countdown" if with_second_submission else "finished"
        )
        assert len(state.snakes) in (0, 2)
        if custom_map:
            assert (state.width, state.height) == (20, 12)
            assert state.water == {(10, 5)}
        if with_second_submission:
            assert result["starts_at"] == now + 3
            assert result["arena"]["tick"] == 0
            now += 3
            assert advance_round(db, match)[1:] == (True, True)
            started = snapshot(db, 5, view)
            assert started["status"] == "running"
            assert started["round_started_at"] == now
            assert started["arena"]["tick"] == 0
            colors = result["snake_colors"]
            assert set(colors) == {"2", "3"}
            assert colors == {key: mine["snake_colors"][key] for key in colors}
            assert result["snake_skins"] == {"2": 2, "3": 1}
        else:
            assert result["arena"]["winners"] == []
            assert result["finish_reason"] == "not_enough_algorithms"
    if with_second_submission:
        with pytest.raises(MatchError, match="во время подготовки"):
            act(2, "select_skin", **target, skin=None)


def test_resumes_preparation_and_recovers_online_with_memory(tmp_path, monkeypatch):
    from threading import Event
    from time import monotonic, sleep

    from fastapi.testclient import TestClient

    from backend.main import create_app
    from backend.tests.test_matches import create, register, send, subscribe
    from backend.training.executor import ExecutorUnavailable

    available = Event()
    attempted = Event()
    path = tmp_path / "recovery.db"

    class Runner:
        async def decide(self, source, state, memory, *, online):
            attempted.set()
            if not available.is_set():
                raise ExecutorUnavailable
            assert online
            return state["self"]["direction"], {
                "calls": 1 + (memory or {}).get("calls", 0),
                "source": source,
            }

    monkeypatch.setattr("backend.game.TICK_SECONDS", 0.03)
    with TestClient(create_app(path, executor=Runner())) as client:
        host = register(client, "Host", "organizer")
        guest, other = register(client, "Guest"), register(client, "Other")
        spectator = register(client, "Spectator", "organizer")
        with (
            client.websocket_connect("/api/ws", headers=host) as first,
            client.websocket_connect("/api/ws", headers=guest) as second,
            client.websocket_connect("/api/ws", headers=other) as third,
        ):
            id = create(first)["payload"]["id"]
            target = {"match_id": id}
            assert send(second, "join_match", target)["type"] == "result"
            assert send(third, "join_match", target)["type"] == "result"
            assert send(first, "start_preparation", target)["type"] == "result"
            assert (
                send(third, "submit_version", {**target, "source": "other"})["type"]
                == "result"
            )
            assert (
                send(second, "submit_version", {**target, "source": "guest"})["type"]
                == "result"
            )

    engine = create_engine(f"sqlite:///{path}")
    with Session(engine) as db:
        db.get_one(MatchRound, id).next_at = 0
        db.commit()

    def read():
        with Session(engine) as db:
            return db.get_one(MatchRound, id).game

    with (
        TestClient(create_app(path, executor=Runner())) as client,
        client.websocket_connect("/api/ws", headers=guest) as second,
    ):
        assert attempted.wait(5)
        lobby = subscribe(second, "lobby", **target)
        assert lobby["status"] == "running"
        assert lobby["arena"]["tick"] == 0
        assert lobby["first_replay_tick"] == 0
        replay = f"/api/matches/{id}/replay"
        assert client.get(replay, headers={"cookie": ""}).status_code == 401
        assert client.get(replay, headers=spectator).json() == [lobby["arena"]]
        assert read()["memories"] == {}
        available.set()
        end = monotonic() + 4
        while read()["state"]["tick"] < 2 and monotonic() < end:
            sleep(0.02)
        assert read()["state"]["tick"] >= 2
        assert read()["memories"]["3"]["source"] == "other"
        assert read()["memories"]["3"]["calls"] >= 2
        frames = client.get(replay + "?start=1&limit=2", headers=spectator).json()
        assert [frame["tick"] for frame in frames] == [1, 2]
        assert not {"versions", "memories", "errors"} & frames[0].keys()
        end = monotonic() + 4
        while not decode_state(read()["state"]).finished and monotonic() < end:
            sleep(0.02)
        assert decode_state(read()["state"]).finished

    with TestClient(create_app(path, executor=Runner())) as client:
        final_tick = read()["state"]["tick"]
        response = client.get(replay + f"?start={final_tick}", headers=spectator)
        assert response.status_code == 200
        assert response.json()[0]["finished"]
        assert response.json()[0]["tick"] == final_tick
    engine.dispose()


def test_online_decision_time_is_part_of_tick(monkeypatch):
    import asyncio

    from backend import match_socket

    clock = 0.0
    published = []

    from backend.training.state import ArenaState, Snake

    original_sleep = asyncio.sleep

    async def sleep(seconds):
        nonlocal clock
        await original_sleep(0)
        clock += seconds

    class Executor:
        async def decide(self, source, state, memory, *, online):
            return state["self"]["direction"], memory

    state = ArenaState(
        width=12,
        height=12,
        snakes=(
            Snake(id=1, name="А", body=((2, 2),), direction="RIGHT"),
            Snake(id=2, name="Б", body=((2, 8),), direction="RIGHT"),
        ),
    )

    async def run_in_threadpool(operation, *args):
        return operation(*args)

    class Socket(match_socket.MatchSocket):
        def in_db(self, operation, *args):
            nonlocal state
            if operation is match_socket.load_online_turn:
                return state, {1: "A", 2: "B"}, {}
            assert operation is match_socket.save_online_turn
            state = args[-2][0]
            return (None if published else args[-1]), True, False

        async def publish(self, *args, **kwargs):
            published.append(clock)

    monkeypatch.setattr(match_socket, "time", lambda: clock)
    monkeypatch.setattr(match_socket.asyncio, "sleep", sleep)
    monkeypatch.setattr(match_socket, "run_in_threadpool", run_in_threadpool)
    monkeypatch.setattr("backend.game.TICK_SECONDS", 0.25)

    async def play():
        await Socket(None, Executor()).run_round(1, 0)

    asyncio.run(play())
    assert published == [0.25, 0.5]


@pytest.mark.parametrize(
    "transition", ["automatic", "early", "finish", "no_break", "planned"]
)
def test_multiple_rounds_keep_versions_and_separate_replays(
    tmp_path, monkeypatch, transition
):
    from backend.matches import (
        active_rounds,
        replay_frames,
        round_statistics,
        save_online_turn,
    )
    from backend.models import MatchMembership

    engine = create_engine(f"sqlite:///{tmp_path / 'rounds.db'}")
    SQLModel.metadata.create_all(engine)
    now = 1000
    monkeypatch.setattr("backend.matches.time", lambda: now)
    with Session(engine) as db:
        for team_id in (1, 2, 3):
            db.add(
                Team(
                    id=team_id,
                    username=str(team_id),
                    name=f"Команда {team_id}",
                    password_hash="fixture",
                    role="organizer" if team_id == 1 else "participant",
                )
            )
        db.commit()

    def act(team_id, action, **data):
        with Session(engine) as db:
            return mutate(db, team_id, action, data, uuid4().hex)

    match, _, _ = act(
        1,
        "create_match",
        capacity=2,
        board_size=16,
        tick_limit=1,
        round_schedule=[
            {"preparation_minutes": 2},
            {
                "preparation_minutes": 3,
                "break_before_minutes": 0 if transition == "no_break" else 4,
            },
        ],
    )
    target = {"match_id": match}
    view = Subscription(view="lobby", **target)
    for team_id in (2, 3):
        act(team_id, "join_match", **target)
    assert act(1, "start_preparation", **target)[2] == now + 120
    for team_id in (2, 3):
        act(team_id, "submit_version", **target, source="first")

    def play_round(minutes, ticks):
        nonlocal now
        now += minutes * 60
        with Session(engine) as db:
            assert advance_round(db, match) == (now + 3, True, True)
            countdown = snapshot(db, 2, view)
            now += 3
            assert advance_round(db, match) == (now, True, True)
            round_number = db.get_one(Match, match).round_number
            if round_number == 2:
                running = snapshot(db, 2, view)
                assert countdown["round_results"] == running["round_results"]
                assert [result["number"] for result in running["round_results"]] == [1]
            game = db.get_one(MatchRound, match).game
            state = decode_state(game["state"])
            assert state.tick_limit == ticks
            samples = {
                "2": {"tick": ticks, "elapsed_ms": float(ticks)},
                "3": {"tick": ticks, "pending": True},
            }
            turn = (state.model_copy(update={"tick": ticks}), {}, {}, samples)
            next_at = save_online_turn(db, match, 0, turn, now)[0]
            assert round_statistics(db, match, round_number, 2) == [samples["2"]]
            assert round_statistics(db, match, round_number, 3) == [samples["3"]]
            assert round_statistics(db, match, round_number, 1) == []
            assert all(
                "algorithm_samples" not in frame
                for frame in replay_frames(db, match, 0, 48, round_number)
            )
            return next_at

    if transition == "no_break":
        assert play_round(2, 1) == now + 180
        with Session(engine) as db:
            data = snapshot(db, 2, view)
            assert data["status"] == "preparing" and data["round_number"] == 2
            assert data["break_ends_at"] is None
            assert data["round_results"][0]["number"] == 1
            assert active_rounds(db) == [(match, now + 180)]
        update = {"map_draft": None, "board_size": 24}
        with pytest.raises(MatchError, match="только организатору"):
            act(2, "update_round_settings", **target, **update)
        with pytest.raises(MatchError, match="во время перерыва"):
            act(1, "update_round_settings", **target, **update, preparation_minutes=2)
        assert act(1, "update_round_settings", **target, **update)[1]
        with Session(engine) as db:
            assert active_rounds(db) == [(match, now + 180)]
        act(1, "pause_preparation", **target)
        now += 181
        update = {
            "map_draft": {
                "config": {"width": 20, "height": 16, "snake_count": 2},
                "seed": 42,
                "objects": [{"cell": [10, 5], "kind": "water"}],
            },
        }
        assert act(1, "update_round_settings", **target, **update)[1]
        with Session(engine) as db:
            organizer = snapshot(db, 1, view)
            assert organizer["status"] == "preparation_paused"
            assert organizer["editable_map"]["arena"]["width"] == 20
            assert organizer["preparation_remaining_seconds"] == 180
            assert active_rounds(db) == []
        assert act(1, "resume_preparation", **target)[2] == now + 180
        assert play_round(3, 1) is None
        with Session(engine) as db:
            assert snapshot(db, 2, view)["arena"]["width"] == 20
        return

    if transition == "planned":
        act(1, "plan_pause", round_number=1, enabled=True, **target)
        assert play_round(2, 1) is None
        now += 3600
        with Session(engine) as db:
            assert active_rounds(db) == []
            assert snapshot(db, 2, view)["break_remaining_seconds"] == 240
        assert (
            act(
                1,
                "change_timer",
                round_number=1,
                phase="break",
                operation="resume",
                expected_seconds=240,
                **target,
            )[2]
            == now + 240
        )
    else:
        assert play_round(2, 1) == now + 240
    with Session(engine) as db:
        data = snapshot(db, 2, view)
        assert data["status"] == "break"
        assert data["round_number"] == 1 and len(data["round_schedule"]) == 2
        assert data["break_ends_at"] == now + 240
        assert active_rounds(db) == [(match, now + 240)]
        assert db.get(MatchMembership, 2) is not None

    if transition == "finish":
        act(1, "finish_match", **target)
        with Session(engine) as db:
            assert snapshot(db, 2, view)["status"] == "finished"
            assert active_rounds(db) == []
            assert len(replay_frames(db, match, 0, 48)) == 2
        return

    settings = {
        "map_draft": None,
        "board_size": 24,
        "tick_limit": 2,
        "preparation_minutes": 5,
    }
    with pytest.raises(MatchError, match="только организатору"):
        act(2, "update_round_settings", **target, **settings)
    with pytest.raises(MatchError, match="Подготовка завершена"):
        act(2, "submit_version", **target, source="during break")
    act(1, "update_round_settings", **target, **settings)
    if transition == "early":
        assert act(1, "next_round", **target)[2] == now + 300
    else:
        now += 240
        with Session(engine) as db:
            assert advance_round(db, match) == (now + 300, True, True)
    with Session(engine) as db:
        data = snapshot(db, 2, view)
        assert data["status"] == "preparing" and data["round_number"] == 2
        assert data["versions"][0]["source"] == "first"
        assert data["round_results"][0]["arena"]["width"] == 16
    act(2, "submit_version", **target, source="second")
    assert play_round(5, 2) is None
    with Session(engine) as db:
        data = snapshot(db, 2, view)
        assert data["status"] == "finished" and data["break_ends_at"] is None
        assert data["arena"]["width"] == 24
        assert data["version_names"]["2"] == "Версия #2"
        assert db.get(MatchMembership, 2) is None
        assert [frame["tick"] for frame in replay_frames(db, match, 0, 48)] == [0, 1]
        assert [frame["tick"] for frame in replay_frames(db, match, 0, 48, 2)] == [0, 2]


@pytest.mark.parametrize("break_minutes", [0, 4])
def test_organizer_manages_schedule_and_paused_timers(
    tmp_path, monkeypatch, break_minutes
):
    from backend.matches import RoundTarget, active_rounds, read_round_settings

    engine = create_engine(f"sqlite:///{tmp_path / 'timers.db'}")
    SQLModel.metadata.create_all(engine)
    now = 1000
    monkeypatch.setattr("backend.matches.time", lambda: now)
    with Session(engine) as db:
        for i in range(1, 4):
            db.add(
                Team(
                    id=i,
                    username=str(i),
                    name=str(i),
                    password_hash="test",
                    role="organizer" if i == 1 else "participant",
                )
            )
        db.commit()
        match, _, _ = mutate(
            db,
            1,
            "create_match",
            {
                "capacity": 2,
                "board_size": 16,
                "round_schedule": [
                    {"preparation_minutes": 1},
                    {"preparation_minutes": 2, "break_before_minutes": break_minutes},
                    {"preparation_minutes": 3, "break_before_minutes": 2},
                ],
            },
            uuid4().hex,
        )

    def act(action, team=1, **payload):
        with Session(engine) as db:
            return mutate(db, team, action, {"match_id": match, **payload}, uuid4().hex)

    for team in (2, 3):
        act("join_match", team)
    act("start_preparation")
    setting = {
        "round_number": 3,
        "revision": 0,
        "board_size": 32,
        "map_draft": None,
        "food": {"normal": 20, "gold": 3},
        "interval_ms": 750,
        "preparation_minutes": 7,
        "break_before_minutes": 5,
    }
    with pytest.raises(MatchError, match="организатору"):
        act("update_round_settings", 2, **setting)
    act("update_round_settings", **setting)
    with pytest.raises(MatchError, match="уже изменились"):
        act("update_round_settings", **setting)
    with Session(engine) as db:
        target = RoundTarget(match_id=match, round_number=3)
        with pytest.raises(MatchError):
            read_round_settings(db, 2, target)
        saved = read_round_settings(db, 1, target)["settings"]
        assert (
            saved["map"],
            saved["interval"],
            saved["food"]["gold"],
            saved["pause"],
        ) == (32, 750, 3, 5)
        assert (
            read_round_settings(db, 1, RoundTarget(match_id=match, round_number=2))[
                "settings"
            ]["map"]
            == 16
        )
    timer = {
        "phase": "preparing",
        "round_number": 1,
        "operation": "add",
        "minutes": 5,
        "expected_seconds": 1060,
    }
    with pytest.raises(MatchError):
        act("change_timer", 2, **timer)
    assert act("change_timer", **timer)[2] == 1360
    with pytest.raises(MatchError):
        act("change_timer", **timer)
    act("pause_preparation")
    act(
        "change_timer",
        **{**timer, "phase": "preparation_paused", "expected_seconds": 360},
    )
    now += 100
    assert act("resume_preparation")[2] == now + 660
    act("plan_pause", round_number=1, enabled=True)
    now += 660
    with Session(engine) as db:
        assert advance_round(db, match) == (None, True, True)
    now += 3600
    with Session(engine) as db:
        assert active_rounds(db) == []
        assert advance_round(db, match) == (None, False, False)
        data = snapshot(db, 2, Subscription(view="lobby", match_id=match))
        assert data["break_remaining_seconds"] == break_minutes * 60
        assert data["break_ends_at"] is None

    def control(operation, expected, minutes=None):
        return act(
            "change_timer",
            phase="break",
            operation=operation,
            round_number=1,
            expected_seconds=expected,
            minutes=minutes,
        )[2]

    with pytest.raises(MatchError):
        act("update_round_settings", round_number=1, map_draft=None, board_size=32)
    if break_minutes:
        assert control("resume", 240) == now + 240
        assert control("add", now + 240, 10) == now + 840
        now += 40
        assert control("pause", now + 800) is None
        now += 3600
        assert control("set", 800, 2) is None
        assert control("resume", 120) == now + 120
        now += 120
        with Session(engine) as db:
            assert advance_round(db, match)[0] == now + 120
    else:
        assert control("resume", 0) == now + 120
    with Session(engine) as db:
        assert active_rounds(db) == [(match, now + 120)]
        assert db.get_one(Match, match).round_number == 2
