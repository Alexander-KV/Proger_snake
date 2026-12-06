import asyncio
from time import time
from uuid import uuid4

import pytest
from sqlmodel import Session, SQLModel, create_engine

from backend import game
from backend.match_socket import MatchSocket
from backend.matches import (
    MatchRules,
    Subscription,
    advance_round,
    load_online_turn,
    mutate,
    save_online_turn,
    snapshot,
)
from backend.models import MatchBoard, MatchRound, Team
from backend.training.engine import advance
from backend.training.executor import AlgorithmError


@pytest.fixture
def prepared_round(tmp_path):
    engine = create_engine(f"sqlite:///{tmp_path / 'tempo.db'}")
    SQLModel.metadata.create_all(engine)
    with Session(engine) as db:
        for id in range(1, 6):
            db.add(
                Team(
                    id=id,
                    username=str(id),
                    name=f"Команда {id}",
                    password_hash="fixture",
                    role="organizer" if id == 5 else "team",
                )
            )
        db.commit()

    def act(id, action, **data):
        with Session(engine) as db:
            return mutate(db, id, action, data, uuid4().hex)

    def create(rules):
        match_id, _, _ = act(
            5,
            "create_match",
            capacity=4,
            organizer_role="organizer_observer",
            board={"width": 32, "height": 32, "water": 0, "obstacles": 0, "poison": 0},
            rules=rules,
        )
        target = {"match_id": match_id}
        for id in range(1, 5):
            act(id, "join_match", **target)
        act(5, "start_preparation", **target, preparation_minutes=1)
        for id in range(1, 5):
            act(id, "submit_version", **target, source=f"private_source_{id}")
        with Session(engine) as db:
            db.get_one(MatchRound, match_id).next_at = 0
            db.commit()
            next_at, _, _ = advance_round(db, match_id)
        return match_id, next_at

    yield engine, create
    engine.dispose()


def test_acceleration_changes_by_preset_and_stops_at_minimum():
    accelerating = MatchRules(
        speed_profile="accelerating",
        tick_interval_ms=1000,
        min_tick_interval_ms=500,
        acceleration_period_ticks=2,
    )
    constant = MatchRules(tick_interval_ms=750)
    assert [accelerating.interval_at(tick) for tick in range(8)] == [
        1000,
        1000,
        750,
        750,
        500,
        500,
        500,
        500,
    ]
    assert [constant.interval_at(tick) for tick in (0, 100, 1000)] == [750] * 3


def test_tempo_and_private_metrics_commit_once(prepared_round, monkeypatch):
    engine, create = prepared_round
    match, next_at = create(
        {
            "speed_profile": "accelerating",
            "tick_interval_ms": 1000,
            "acceleration_period_ticks": 1,
        }
    )
    view = Subscription(view="lobby", match_id=match)
    wall = next_at
    elapsed_clock = 10.0
    monkeypatch.setattr("backend.matches.time", lambda: wall)
    monkeypatch.setattr("backend.matches.monotonic", lambda: elapsed_clock)
    with Session(engine) as db:
        initial = snapshot(db, 1, view)
        assert initial["tempo"]["target_interval_ms"] == 1000
        assert initial["tempo"]["actual_interval_ms"] is None
        state, _, _ = load_online_turn(db, match)

    memories = {str(id): {"secret": f"private_memory_{id}"} for id in range(1, 5)}
    errors = {
        "2": {
            "code": "timeout",
            "message": "private_timeout_message",
            "line": None,
            "tick": 0,
        }
    }
    durations = {"1": 82.0, "2": 100.0}
    first = (advance(state, {}), memories, errors)
    with Session(engine) as db:
        deadline, changed, finished = save_online_turn(
            db, match, 0, first, started_at=9.8, durations=durations
        )
        assert changed and not finished
        assert deadline == pytest.approx(wall + 0.55)
    with Session(engine) as db:
        assert save_online_turn(db, match, 0, first) == (deadline, False, False)
    with Session(engine) as db:
        one = snapshot(db, 1, view)
        two = snapshot(db, 2, view)
        observer = snapshot(db, 5, view)
        assert one["algorithm_stats"]["decisions"] == 1
        assert one["algorithm_stats"]["slow"] == 1
        assert one["algorithm_error"] is None
        assert two["algorithm_stats"]["timeouts"] == 1
        assert two["algorithm_error"]["message"] == "private_timeout_message"
        assert observer["algorithm_stats"] is None
        assert "private_timeout_message" not in str(one)
        for result in (one, two, observer):
            assert "private_source" not in str(result) and "private_memory" not in str(
                result
            )
        assert one["tempo"] == {
            "target_interval_ms": 750,
            "actual_interval_ms": None,
            "overloaded": False,
            "last_tick_at": wall,
            "next_tick_at": deadline,
        }

    wall += 1.4
    elapsed_clock += 1.4
    second = (advance(first[0], {}), memories, {})
    with Session(engine) as db:
        due, changed, finished = save_online_turn(
            db, match, 1, second, started_at=10.55, previous_completed_at=10.0
        )
        assert changed and not finished
        assert due == wall
        tempo = snapshot(db, 1, view)["tempo"]
        assert tempo["target_interval_ms"] == 500
        assert tempo["actual_interval_ms"] == 1400
        assert tempo["overloaded"] is True


def test_four_slow_decisions_do_not_pipeline_ticks(prepared_round):
    engine, create = prepared_round
    match, next_at = create({"tick_interval_ms": 300, "tick_limit": 3})
    view = Subscription(view="lobby", match_id=match)

    class Runner:
        active = 0
        most_active = 0

        async def decide_timed(self, source, state, memory, *, online):
            assert online
            calls[state["tick"]] += 1
            assert not state["tick"] or completed[state["tick"] - 1] == 4
            self.active += 1
            self.most_active = max(self.most_active, self.active)
            await asyncio.sleep(0.37)
            self.active -= 1
            completed[state["tick"]] += 1
            if source == "private_source_2":
                raise AlgorithmError("timeout", "превышен лимит", duration_ms=100)
            return state["self"]["direction"], memory, 84.0

    calls = [0, 0, 0]
    completed = calls.copy()
    runner = Runner()
    socket = MatchSocket(engine, runner)

    async def run():
        await asyncio.wait_for(socket.run_round(match, next_at), timeout=8)

    asyncio.run(run())
    assert runner.most_active == 4
    assert calls == completed == [4, 4, 4]
    with Session(engine) as db:
        one = snapshot(db, 1, view)
        two = snapshot(db, 2, view)
        assert one["status"] == "finished"
        assert one["tempo"]["overloaded"] is True
        assert one["tempo"]["actual_interval_ms"] > 330
        assert one["tempo"]["next_tick_at"] is None
        assert one["algorithm_stats"]["missed"] == 0
        assert two["algorithm_stats"]["decisions"] == 3
        assert (
            two["algorithm_stats"]["missed"] == two["algorithm_stats"]["timeouts"] == 3
        )


def test_previous_round_without_speed_fields_keeps_legacy_delay(prepared_round):
    engine, create = prepared_round
    match, _ = create({})
    with Session(engine) as db:
        board = db.get_one(MatchBoard, match)
        board.config = {
            **board.config,
            "rules": {
                "mode": "survival",
                "speed_profile": "accelerating",
                "tick_limit": 300,
            },
        }
        db.commit()
        state, _, _ = load_online_turn(db, match)
        tempo = snapshot(db, 1, Subscription(view="lobby", match_id=match))["tempo"]
        assert tempo["target_interval_ms"] == round(game.TICK_SECONDS * 1000)
    with Session(engine) as db:
        before = time()
        deadline, changed, _ = save_online_turn(
            db, match, state.tick, (advance(state, {}), {}, {})
        )
        assert changed
        assert before + game.TICK_SECONDS <= deadline <= time() + game.TICK_SECONDS
