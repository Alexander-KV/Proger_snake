import pytest

from backend.training.engine import advance
from backend.training.state import (
    ArenaState,
    Snake,
    build_observation,
    decode_state,
    encode_state,
)


def snake(id, body, direction="RIGHT", **kwargs):
    return Snake(id=id, name=str(id), body=body, direction=direction, **kwargs)


def arena(*snakes, **kwargs):
    return ArenaState(width=8, height=8, snakes=snakes, **kwargs)


def test_same_destination_and_swapped_heads():
    for x in (3, 4):
        first = snake(1, [(2, 2), (1, 2)])
        second = snake(2, [(x, 2), (x + 1, 2)], "LEFT")
        result = advance(arena(first, second), {})
        assert result.finished and result.winners == []
        assert all(not s.alive for s in result.snakes)


def test_tail_released_only_on_successful_step_without_growth():
    first = snake(1, [(2, 2), (1, 2)])
    second = snake(2, [(3, 1), (3, 2)], "UP")
    assert all(s.alive for s in advance(arena(first, second), {}).snakes)
    for objects in (
        {"food": {(3, 0): "normal"}},
        {"obstacles": {(3, 0)}},
        {"water": {(3, 0)}},
    ):
        forward = advance(arena(first, second, **objects), {})
        backward = advance(arena(second, first, **objects), {})
        assert forward == backward
        assert not forward.snakes[0].alive


def test_water_locks_direction_then_allows_dry_exit():
    first = snake(1, [(2, 2), (1, 2)])
    second = snake(2, [(6, 6), (6, 7)], "UP")
    state = advance(arena(first, second, water={(3, 2)}), {})
    observation = build_observation(state, 1)
    assert observation["self"]["allowed_directions"] == ["RIGHT"]
    assert observation["self"]["head"] == [2.5, 2]
    assert state.snakes[0].body == first.body
    state = advance(state, {1: "UP"})
    assert state.snakes[0].body[0] == (3, 2)
    assert advance(state, {1: "UP"}).snakes[0].body[0] == (3, 1)


def test_reserved_water_destination_and_opposite_edge():
    first = snake(1, [(2, 2), (1, 2)], target=(3, 2))
    for second in (
        snake(2, [(4, 2), (5, 2)], "LEFT"),
        snake(2, [(3, 2), (4, 2)], "LEFT"),
    ):
        assert advance(arena(first, second, water={(3, 2)}), {}).winners == []


@pytest.mark.parametrize("length,remaining", [(6, 5), (3, 2), (2, 2)])
def test_poison_shrinks_or_kills(length, remaining):
    body = [(6 - i, 2) for i in range(length)]
    first = snake(1, body)
    second = snake(2, [(6, 6), (6, 7)], "UP")
    result = advance(arena(first, second, poison={(7, 2)}), {})
    assert result.snakes[0].length == remaining
    assert result.snakes[0].alive == (length > 2)
    assert result.snakes[0].score == 0
    assert not result.poison


def test_shield_protects_from_water_and_one_poison_and_expires():
    first = snake(1, [(2, 2), (1, 2)])
    second = snake(2, [(1, 6), (0, 6)])
    state = advance(
        arena(first, second, shields={(3, 2)}, water={(4, 2)}, poison={(5, 2), (6, 2)}),
        {},
    )
    assert state.snakes[0].shield_until == 11
    state = advance(state, {})
    assert state.snakes[0].body[0] == (4, 2)
    state = advance(state, {})
    assert state.snakes[0].shield_until == 0
    state = advance(state, {})
    assert not state.snakes[0].alive
    expired = advance(
        arena(
            first.model_copy(update={"shield_until": 1}), second, tick=1, water={(3, 2)}
        ),
        {},
    )
    assert expired.snakes[0].target == (3, 2)


def test_scoring_finish_and_ranking():
    first = snake(1, [(2, 2), (1, 2)], score=20)
    second = snake(2, [(2, 6), (1, 6)])
    state = advance(
        arena(first, second, tick_limit=1, food={(3, 2): "normal", (3, 6): "gold"}), {}
    )
    assert [s.score for s in state.snakes] == [30, 30]
    assert [s.length for s in state.snakes] == [3, 3]
    assert state.winners == [1, 2]
    assert [row["place"] for row in state.result_rows()] == [1, 1]
    dead_high_score = advance(arena(first, second, obstacles={(3, 2)}), {})
    assert dead_high_score.winners == [2]


@pytest.mark.parametrize(
    ("mode", "finished_at", "winner", "survivor_score"),
    [("survival", 1, 2, 0), ("score_attack", 3, 1, 10)],
)
def test_round_with_one_survivor(mode, finished_at, winner, survivor_score):
    first = snake(1, [(2, 2), (1, 2)], score=30)
    second = snake(2, [(2, 6), (1, 6)])
    state = arena(
        first,
        second,
        mode=mode,
        tick_limit=3,
        obstacles={(3, 2)},
        food={(4, 6): "normal"},
    )

    state = advance(state, {})
    assert not state.snakes[0].alive and state.snakes[1].alive
    assert state.finished == (finished_at == 1)
    assert state.winners == ([winner] if state.finished else [])
    for _ in range(2):
        state = advance(decode_state(encode_state(state)), {})

    assert state.finished and state.tick == finished_at
    assert [snake.score for snake in state.snakes] == [30, survivor_score]
    assert state.winners == [winner]
    assert state.result_rows()[0]["id"] == winner
    assert advance(state, {}) == state


@pytest.mark.parametrize(
    ("mode", "second_score", "winners"),
    [("survival", 10, []), ("score_attack", 10, [1]), ("score_attack", 30, [1, 2])],
)
def test_round_finishes_on_simultaneous_death(mode, second_score, winners):
    first = snake(1, [(2, 2), (1, 2)], score=30)
    second = snake(2, [(4, 2), (5, 2)], "LEFT", score=second_score)

    state = advance(arena(first, second, mode=mode), {})

    assert state.finished and state.tick == 1
    assert all(not snake.alive for snake in state.snakes)
    assert [snake.score for snake in state.snakes] == [30, second_score]
    assert state.winners == winners


@pytest.mark.parametrize("mode", ["survival", "score_attack"])
@pytest.mark.parametrize(("initial_score", "winners"), [(10, [2]), (20, [1, 2])])
def test_tick_limit_resolves_scores_with_multiple_survivors(
    mode, initial_score, winners
):
    first = snake(1, [(2, 2), (1, 2)], score=initial_score)
    second = snake(2, [(2, 6), (1, 6)])
    start = arena(
        first,
        second,
        mode=mode,
        tick_limit=2,
        food={(4, 2): "normal", (4, 6): "gold"},
    )

    pending = advance(start, {})
    assert not pending.finished and pending.winners == []
    state = advance(pending, {})

    assert state.finished and state.tick == 2
    assert [snake.score for snake in state.snakes] == [initial_score + 10, 30]
    assert all(snake.alive for snake in state.snakes)
    assert state.winners == winners
    assert [row["id"] for row in state.result_rows() if row["place"] == 1] == winners


def test_score_attack_awards_shared_place_to_dead_and_alive_leaders():
    first = snake(1, [(2, 2), (1, 2)], score=10)
    second = snake(2, [(2, 6), (1, 6)])
    state = advance(
        arena(
            first,
            second,
            mode="score_attack",
            tick_limit=1,
            obstacles={(3, 2)},
            food={(3, 6): "normal"},
        ),
        {},
    )

    assert state.finished and state.winners == [1, 2]
    assert [(row["id"], row["place"], row["alive"]) for row in state.result_rows()] == [
        (1, 1, False),
        (2, 1, True),
    ]


def test_saved_round_without_mode_keeps_survival_rules():
    first = snake(1, [(2, 2), (1, 2)], score=30)
    second = snake(2, [(4, 2), (5, 2)], "LEFT")
    data = encode_state(arena(first, second))
    del data["mode"]

    state = advance(decode_state(data), {})

    assert state.mode == "survival"
    assert state.finished and not state.winners


def test_own_tail_is_available_and_other_body_segments_are_occupied():
    body = [(2, 2), (2, 3), (1, 3), (1, 2)]
    other = snake(2, [(6, 6), (6, 7)], "UP")
    turning = snake(1, body, "UP")
    assert advance(arena(turning, other), {1: "LEFT"}).snakes[0].body[0] == (1, 2)
    longer = snake(1, [*body, (1, 1)], "UP")
    assert not advance(arena(longer, other), {1: "LEFT"}).snakes[0].alive


def test_poison_releases_second_tail_only_if_eater_survives():
    first = snake(1, [(2, 2), (1, 2)])
    body = [(3, 1), (3, 2)]
    state = advance(arena(first, snake(2, [*body, (4, 2)], "UP"), poison={(3, 0)}), {})
    assert state.snakes[0].alive and state.snakes[1].length == 2
    state = advance(arena(first, snake(2, body, "UP"), poison={(3, 0)}), {})
    assert state.winners == [] and not any(s.alive for s in state.snakes)


@pytest.mark.parametrize("gold_interval", [0, 3])
def test_food_replenishes_by_kind_at_configured_ticks(gold_interval):
    first = snake(1, [(2, 2), (1, 2)])
    second = snake(2, [(2, 6), (1, 6)])
    state = arena(
        first,
        second,
        food={(3, 2): "normal", (3, 6): "gold"},
        food_targets={"normal": 1, "gold": 1},
        food_refill_ticks={"normal": 2, "gold": gold_interval},
    )
    state = advance(state, {})
    assert state.tick == 1 and not state.food
    state = advance(decode_state(encode_state(state)), {})
    assert state.tick == 2 and list(state.food.values()) == ["normal"]
    state = advance(state, {})
    assert state.tick == 3
    assert ("gold" in state.food.values()) == (gold_interval == 3)


def test_saved_state_without_refill_settings_keeps_immediate_refill():
    first = snake(1, [(2, 2), (1, 2)])
    second = snake(2, [(2, 6), (1, 6)])
    state = arena(first, second, food={(3, 2): "normal"}, food_targets={"normal": 1})
    data = encode_state(state)
    del data["food_refill_ticks"]

    next_state = advance(decode_state(data), {})
    assert next_state.snakes[0].score == 10
    assert list(next_state.food.values()) == ["normal"]
