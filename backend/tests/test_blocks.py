import pytest

from backend.training.blocks import BlockProgram, compile_blocks
from backend.training.engine import advance
from backend.training.protocol import SOURCE_LIMIT
from backend.training.state import ArenaState, Snake, build_observation
from backend.training.worker import evaluate


@pytest.mark.parametrize(
    ("allowed", "obstacles", "expected"),
    [
        (["UP", "RIGHT", "LEFT"], [[2, 1]], "LEFT"),
        (["UP", "RIGHT", "LEFT"], [[0, 1]], "RIGHT"),
        (["UP", "RIGHT", "LEFT"], [], "UP"),
        (["UP"], [[2, 1]], "UP"),
    ],
)
def test_block_rules_compare_available_space_and_respect_water_step(
    allowed, obstacles, expected
):
    program = BlockProgram.model_validate(
        {
            "rules": [
                {
                    "conditions": [
                        {
                            "turn": "straight",
                            "metric": "free",
                            "comparison": "eq",
                            "target": 0,
                        },
                        {
                            "turn": "left",
                            "metric": "space",
                            "comparison": "gt",
                            "target": "right",
                        },
                    ],
                    "action": "left",
                },
                {
                    "conditions": [
                        {
                            "turn": "straight",
                            "metric": "free",
                            "comparison": "eq",
                            "target": 0,
                        }
                    ],
                    "action": "right",
                },
            ],
            "fallback": "straight",
        }
    )
    source = compile_blocks(program)
    state = {
        "width": 3,
        "height": 3,
        "self": {
            "direction": "UP",
            "allowed_directions": allowed,
            "body": [[1, 1], [1, 2]],
            "movement": {"origin": [1, 1]},
        },
        "opponents": [],
        "obstacles": [[1, 0], *obstacles] if obstacles else [],
        "food": [],
    }
    assert (
        evaluate({"source": source, "memory": None, "state": state, "blocks": True})[
            "direction"
        ]
        == expected
    )


def test_largest_block_program_fits_runner_source_limit():
    condition = {
        "turn": "straight",
        "metric": "space",
        "comparison": "gt",
        "target": "straight",
    }
    weights = {"space": 20, "food": 20, "poison": 20, "water": 20}
    program = BlockProgram.model_validate(
        {
            "rules": [{"conditions": [condition] * 3, "action": weights}] * 12,
            "fallback": weights,
        }
    )
    assert len(compile_blocks(program).encode()) <= SOURCE_LIMIT


@pytest.mark.parametrize(("poison_penalty", "expected"), [(0, "UP"), (8, "LEFT")])
def test_weighted_move_trades_food_for_safety(poison_penalty, expected):
    program = BlockProgram.model_validate(
        {
            "rules": [],
            "fallback": {
                "space": 0,
                "food": 3,
                "poison": poison_penalty,
                "water": 0,
            },
        }
    )
    state = {
        "width": 5,
        "height": 5,
        "self": {
            "direction": "UP",
            "allowed_directions": ["UP", "RIGHT", "LEFT"],
            "body": [[2, 2], [2, 3]],
            "movement": {"origin": [2, 2]},
            "effects": {"shield_ticks": 0},
        },
        "opponents": [],
        "obstacles": [[3, 2]],
        "food": [{"cell": [2, 0], "kind": "normal"}],
        "poison": [[2, 1]],
        "water": [],
    }
    assert (
        evaluate(
            {
                "source": compile_blocks(program),
                "memory": None,
                "state": state,
                "blocks": True,
            }
        )["direction"]
        == expected
    )


def test_any_condition_can_trigger_a_turn_to_avoid_water():
    program = BlockProgram.model_validate(
        {
            "rules": [
                {
                    "match": "any",
                    "conditions": [
                        {
                            "turn": "straight",
                            "metric": "free",
                            "comparison": "eq",
                            "target": 0,
                        },
                        {
                            "turn": "straight",
                            "metric": "water",
                            "comparison": "eq",
                            "target": 1,
                        },
                    ],
                    "action": "left",
                }
            ],
            "fallback": "straight",
        }
    )
    state = {
        "width": 5,
        "height": 5,
        "self": {
            "direction": "UP",
            "allowed_directions": ["UP", "RIGHT", "LEFT"],
            "body": [[2, 2], [2, 3]],
            "movement": {"origin": [2, 2]},
            "effects": {"shield_ticks": 0},
        },
        "opponents": [],
        "obstacles": [],
        "food": [],
        "poison": [],
        "water": [[2, 1]],
    }
    assert (
        evaluate(
            {
                "source": compile_blocks(program),
                "memory": None,
                "state": state,
                "blocks": True,
            }
        )["direction"]
        == "LEFT"
    )


def test_blocks_avoid_an_opponents_water_target():
    state = ArenaState(
        width=5,
        height=5,
        snakes=(
            Snake(id=1, name="Первая", body=((1, 2), (0, 2)), direction="RIGHT"),
            Snake(
                id=2,
                name="Вторая",
                body=((2, 3), (2, 4)),
                direction="UP",
                target=(2, 2),
            ),
        ),
        water={(2, 2)},
        food={(3, 2): "normal"},
        obstacles={(1, 3)},
    )
    result = evaluate(
        {
            "source": compile_blocks(BlockProgram(rules=[], fallback="food")),
            "state": build_observation(state, 1),
            "blocks": True,
            "memory": None,
        }
    )
    assert result["direction"] == "UP"
    assert all(snake.alive for snake in advance(state, {1: result["direction"]}).snakes)
