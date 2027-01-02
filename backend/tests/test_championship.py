from uuid import uuid4

import pytest
from pydantic import ValidationError
from sqlmodel import Session, SQLModel, create_engine

from backend.matches import (
    MatchError,
    Subscription,
    advance_round,
    mutate,
    save_online_turn,
    snapshot,
    standings,
)
from backend.models import Match, MatchRound, Team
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
    schedule.extend(schedule[1:] * 18)
    with pytest.raises(ValidationError, match="round_schedule"):
        act(1, "create_match", round_schedule=schedule + schedule[1:2], **options)
    with pytest.raises(MatchError, match="ускорения"):
        act(
            1,
            "create_match",
            capacity=2,
            board_size=16,
            rules={"interval_ms": 500, "accelerating": True},
            round_schedule=[{"preparation_minutes": 1, "interval_ms": 250}],
        )
    schedule[1] = {**schedule[1], "interval_ms": 500, "tick_limit": 2}
    schedule[1].update(
        map_draft={"config": {"width": 20, "height": 14, "snake_count": 3}, "seed": 77},
        map_name="Озёра",
        food={"normal": 20, "gold": 3, "replenish": False},
    )
    with pytest.raises(MatchError, match="Раунд 2"):
        act(
            1,
            "create_match",
            round_schedule=[schedule[0], {**schedule[1], "food": {"normal": 999}}],
            **options,
        )
    key = uuid4().hex
    payload = {**options, "round_schedule": schedule}
    with Session(engine) as db:
        match, _, _ = mutate(db, 1, "create_match", payload, key)
        saved = db.get_one(Match, match)
        # Прежний формат пропускал значения по умолчанию.
        saved.rules = {k: v for k, v in saved.rules.items() if k != "scoring"}
        saved.round_schedule = [
            {k: v for k, v in entry.items() if v is not None}
            for entry in saved.round_schedule
        ]
        db.commit()
        assert mutate(db, 1, "create_match", payload, key)[:2] == (match, False)
    target = {"match_id": match}
    view = Subscription(view="lobby", **target)
    for i in (2, 3, 4):
        act(i, "join_match", **target)
    act(1, "start_preparation", **target)
    for i in (2, 3):
        act(i, "submit_version", source="fixture", **target)
    for number in range(1, 21):
        now += 60
        with Session(engine) as db:
            advance_round(db, match)
            now += 3
            advance_round(db, match)
            state = decode_state(db.get_one(MatchRound, match).game["state"])
            assert state.score_attack
            assert state.width == (20 if number == 2 else 16)
            if number == 2:
                assert list(state.food.values()).count("normal") == 20
                assert list(state.food.values()).count("gold") == 3
                assert not state.food_targets
            assert state.tick_limit == (2 if number == 2 else 1)
            assert state.rules.interval_ms == (500 if number == 2 else 250)
            current = snapshot(db, 2, view)
            assert current["rules"]["scoring"] == "points"
            assert current["tick_duration_ms"] == state.rules.interval_ms
            assert current["tick_limit"] == state.tick_limit
            snakes = tuple(
                s.model_copy(update={"score": 10 if s.id == 2 else 0})
                for s in state.snakes
            )
            end = state.model_copy(update={"tick": state.tick_limit, "snakes": snakes})
        with Session(engine) as db:
            save_online_turn(
                db, match, 0, (end, {}, {}, {"2": {"tick": 1, "pending": True}}), now
            )
        with Session(engine) as db:
            result = snapshot(db, 1, view)
            assert result["status"] == ("preparing" if number < 20 else "finished")
            assert result["algorithm_sample"] is None
            assert [row["points"] for row in result["standings"]] == [
                3 * number,
                number,
                0,
            ]
            assert snapshot(db, 3, view)["standings"] == result["standings"]
            assert result["standings"][0]["score"] == 10 * number


@pytest.mark.parametrize(
    ("scoring", "weight", "leader"),
    [
        ("points", 70, 1),
        ("wins", 70, 1),
        ("score", 70, 2),
        ("combined", 70, 1),
        ("combined", 20, 2),
    ],
)
def test_standings_respect_scoring(scoring, weight, leader):
    players = [{"id": i, "name": str(i)} for i in (1, 2, 3)]
    rounds = [
        {
            "snakes": [{"id": 1, "score": 40}, {"id": 2, "score": 100}],
            "winners": [1 if i < 8 else 2],
        }
        for i in range(10)
    ]
    rounds.append({"snakes": [], "winners": []})
    rules = MatchRules(championship=True, scoring=scoring, win_weight=weight)
    table = standings(players, rounds, rules)
    assert table[0]["id"] == leader
    assert table[-1]["played"] == 0
    if scoring == "combined" and weight == 70:
        assert [row["rating"] for row in table] == [68, 44, 0]
    tied = standings(
        players,
        [{"snakes": [{"id": i, "score": 0} for i in (1, 2)], "winners": []}],
        rules,
    )
    assert [row["place"] for row in tied] == [1, 1, 3]
