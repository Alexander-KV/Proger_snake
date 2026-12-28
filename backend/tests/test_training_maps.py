import pytest

from backend.training.bots import decide_bot
from backend.training.geometry import move
from backend.training.maps import (
    ArenaConfig,
    MapDraft,
    generate_map,
    materialize_map,
    reserved_start_cells,
)
from backend.training.state import ArenaState, Snake, build_observation


def test_generation_replays_and_leaves_clear_starts():
    config = ArenaConfig(width=8, height=12, snake_count=3)
    state = generate_map(config, 18)
    assert state == generate_map(config, 18)
    assert state.snakes != generate_map(config, 19).snakes
    groups = [
        state.obstacles,
        state.water,
        state.food.keys(),
        state.poison,
        state.shields,
        [
            cell
            for snake in state.snakes
            for cell in (*snake.body, move(snake.body[0], snake.direction))
        ],
    ]
    assert len(set().union(*groups)) == sum(map(len, groups))
    with pytest.raises(ValueError):
        generate_map(config.model_copy(update={"water": 100}), 18)
    empty = generate_map(config, 18, empty=True)
    assert not (
        empty.obstacles
        or empty.water
        or empty.food
        or empty.poison
        or empty.shields
        or empty.food_targets
    )
    assert empty.snakes == state.snakes


def test_bots_handle_detour_and_mandatory_water_direction():
    own = Snake(id=1, name="A", direction="RIGHT", body=[(2, 2), (1, 2)])
    state = ArenaState(
        width=8,
        height=8,
        snakes=[own],
        food={(4, 2): "normal"},
        obstacles={(3, 2), (2, 3)},
    )
    for bot in ("hunter", "pathfinding", "survival"):
        assert decide_bot(bot, build_observation(state, 1), 1) == "UP"
    water = state.model_copy(
        update={"snakes": (own.model_copy(update={"target": (3, 2)}),)}
    )
    for bot in ("random", "hunter", "pathfinding", "survival"):
        assert decide_bot(bot, build_observation(water, 1), 1) == "RIGHT"


def test_large_map_supports_one_hundred_starts_and_dense_manual_layout():
    config = ArenaConfig(width=100, height=100, snake_count=100)
    state = generate_map(config, 12, empty=True)
    starts = reserved_start_cells(state)
    assert len(state.snakes) == 100
    assert len(starts) == 300
    objects = [
        {"cell": (x, y), "kind": "water"}
        for y in range(state.height)
        for x in range(state.width)
        if (x, y) not in starts
    ]
    draft = MapDraft.model_validate(
        {"config": config, "seed": 12, "objects": objects, "random_starts": True}
    )
    saved = materialize_map(draft)
    assert saved.snakes == state.snakes
    assert len(saved.water) == 9700


def test_spawn_limit_and_legacy_positions():
    with pytest.raises(ValueError):
        generate_map(ArenaConfig(width=8, height=8, snake_count=3), 42)
    config = ArenaConfig(width=32, height=24, snake_count=16)
    state = generate_map(config, 42)
    assert len(state.snakes) == 16
    assert (
        len(
            {
                cell
                for snake in state.snakes
                for cell in (*snake.body, move(snake.body[0], snake.direction))
            }
        )
        == 48
    )
    assert any(
        5 < x < 26 and 5 < y < 18 for snake in state.snakes for x, y in snake.body
    )
    legacy = materialize_map(MapDraft(seed=18))
    assert [snake.body[0] for snake in legacy.snakes] == [(2, 2), (13, 9)]
