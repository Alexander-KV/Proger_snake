from uuid import uuid4

import pytest
from sqlmodel import Session, SQLModel, create_engine

from backend.matches import (
    MatchError,
    Subscription,
    advance_round,
    mutate,
    save_online_turn,
    snapshot,
)
from backend.models import MatchRound, Team
from backend.training.state import (
    ArenaState,
    MatchRules,
    Snake,
    decode_state,
    encode_state,
)


def test_score_attack_keeps_eliminated_leader_and_accelerates():
    rules = MatchRules(
        mode="score_attack",
        interval_ms=1000,
        minimum_ms=300,
        accelerating=True,
        period=2,
    )
    assert [rules.duration(i) for i in (0, 1, 2, 4, 6, 100)] == [
        1000,
        1000,
        750,
        500,
        300,
        300,
    ]
    state = ArenaState(
        width=16,
        height=16,
        snakes=(
            Snake(id=1, name="A", body=(), score=30, direction="RIGHT"),
            Snake(id=2, name="B", body=((1, 2),), score=10, direction="UP"),
        ),
    )
    assert state.finished and state.winners == [2]
    attack = decode_state(encode_state(state.model_copy(update={"rules": rules})))
    assert not attack.finished
    end = attack.model_copy(update={"tick": attack.tick_limit})
    assert end.winners == [1] and end.result_rows()[0]["id"] == 1


def test_championship_auto_advance_and_standings(tmp_path, monkeypatch):
    engine = create_engine(f"sqlite:///{tmp_path / 'cup.db'}")
    SQLModel.metadata.create_all(engine)
    now = 1000
    monkeypatch.setattr("backend.matches.time", lambda: now)
    with Session(engine) as db:
        for i in range(1, 5):
            db.add(
                Team(
                    id=i,
                    username=str(i),
                    name=str(i),
                    password_hash="fixture",
                    role="organizer" if i == 1 else "participant",
                )
            )
        db.commit()

    def act(team, action, **payload):
        with Session(engine) as db:
            return mutate(db, team, action, payload, uuid4().hex)

    schedule = [
        {"preparation_minutes": 1},
        {"preparation_minutes": 1, "break_before_minutes": 0},
    ]
    options = {
        "capacity": 3,
        "board_size": 16,
        "tick_limit": 1,
        "rules": {"championship": True, "mode": "score_attack"},
    }
    with pytest.raises(MatchError, match="пяти"):
        act(1, "create_match", round_schedule=schedule + schedule[1:] * 4, **options)
    match, _, _ = act(1, "create_match", round_schedule=schedule, **options)
    target = {"match_id": match}
    view = Subscription(view="lobby", **target)
    for i in (2, 3, 4):
        act(i, "join_match", **target)
    act(1, "start_preparation", **target)
    for i in (2, 3):
        act(i, "submit_version", source="fixture", **target)
    for number in (1, 2):
        now += 60
        with Session(engine) as db:
            advance_round(db, match)
            now += 3
            advance_round(db, match)
            state = decode_state(db.get_one(MatchRound, match).game["state"])
            assert state.score_attack
            snakes = tuple(
                s.model_copy(update={"score": 10 if s.id == 2 else 0})
                for s in state.snakes
            )
            end = state.model_copy(update={"tick": 1, "snakes": snakes})
        with Session(engine) as db:
            save_online_turn(
                db, match, 0, (end, {}, {}, {"2": {"tick": 1, "pending": True}}), now
            )
        with Session(engine) as db:
            result = snapshot(db, 1, view)
            assert result["status"] == ("preparing" if number == 1 else "finished")
            assert result["algorithm_sample"] is None
            assert [row["points"] for row in result["standings"]] == [
                3 * number,
                number,
                0,
            ]
            assert snapshot(db, 3, view)["standings"] == result["standings"]
            assert result["standings"][0]["score"] == 10 * number
