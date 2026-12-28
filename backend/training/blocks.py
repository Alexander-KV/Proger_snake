from typing import Annotated, Literal

from pydantic import BaseModel, Field, StrictInt

from backend.training.protocol import BlockSource

Turn = Literal["straight", "left", "right"]
Move = Literal["straight", "left", "right", "space", "food"]
Metric = Literal["free", "space", "food", "poison", "water", "gold", "shield"]
Comparison = Literal["lt", "eq", "gt"]
RuleColor = Annotated[StrictInt, Field(ge=0, lt=12)]


class Condition(BaseModel):
    turn: Turn
    metric: Metric
    comparison: Comparison
    target: Turn | Annotated[StrictInt, Field(ge=0, le=4096)]


Weight = Annotated[StrictInt, Field(ge=0, le=20)]


class MoveScore(BaseModel):
    space: Weight
    food: Weight
    poison: Weight
    water: Weight


Action = Move | MoveScore


def action_spec(action: Action):
    return action.model_dump() if isinstance(action, MoveScore) else action


class Rule(BaseModel):
    conditions: Annotated[list[Condition], Field(min_length=1, max_length=3)]
    action: Action
    match: Literal["all", "any"] = "all"
    color: RuleColor | None = None


class BlockProgram(BaseModel):
    rules: Annotated[list[Rule], Field(max_length=12)]
    fallback: Action


def compile_blocks(program: BlockProgram) -> BlockSource:
    # Только проверенные значения попадают в литерал программы.
    rules = [
        (
            [(c.turn, c.metric, c.comparison, c.target) for c in rule.conditions],
            rule.match,
            action_spec(rule.action),
        )
        for rule in program.rules
    ]
    return BlockSource(
        f"RULES = {rules!r}\nFALLBACK = {action_spec(program.fallback)!r}\n" + DECISION
    )


DECISION = """
from collections import deque
from functools import lru_cache

def decide(state, memory):
    directions = ("UP", "RIGHT", "DOWN", "LEFT")
    vectors = ((0, -1), (1, 0), (0, 1), (-1, 0))
    snake = state["self"]
    current = snake["direction"]
    if len(snake["allowed_directions"]) == 1:
        return {"direction": snake["allowed_directions"][0], "memory": None}
    index = directions.index(current)
    turns = {"straight": index, "left": (index - 1) % 4, "right": (index + 1) % 4}
    x, y = snake["movement"]["origin"]
    blocked = {tuple(cell) for cell in state["obstacles"]}
    for other in [snake] + state["opponents"]:
        blocked.update(map(tuple, other["body"]))
        target = other["movement"].get("target")
        if target is not None:
            blocked.add(tuple(target))
    width, height = state["width"], state["height"]

    def is_free(cx, cy):
        return 0 <= cx < width and 0 <= cy < height and (cx, cy) not in blocked

    def food_distance(cell):
        cx, cy = cell
        return min((abs(cx - item["cell"][0]) + abs(cy - item["cell"][1])
                    for item in state["food"]), default=width + height)

    @lru_cache(maxsize=21)
    def measure(turn, metric):
        direction = turns[turn]
        dx, dy = vectors[direction]
        start = (x + dx, y + dy)
        if metric == "free":
            return int(is_free(*start))
        if metric == "food":
            return food_distance(start)
        if metric in ("poison", "water"):
            return int(any(tuple(cell) == start for cell in state[metric]))
        if metric == "gold":
            return int(any(item["kind"] == "gold" and tuple(item["cell"]) == start
                           for item in state["food"]))
        if metric == "shield":
            return int(any(item["kind"] == "shield" and tuple(item["cell"]) == start
                           for item in state["powerups"]))
        if not is_free(*start):
            return 0
        visited = {start}
        queue = deque([start])
        while queue:
            cx, cy = queue.popleft()
            for vx, vy in vectors:
                cell = (cx + vx, cy + vy)
                if cell not in visited and is_free(*cell):
                    visited.add(cell)
                    queue.append(cell)
        return len(visited)

    def matches(condition):
        turn, metric, comparison, target = condition
        left = measure(turn, metric)
        right = measure(target, metric) if isinstance(target, str) else target
        if comparison == "lt":
            return left < right
        if comparison == "gt":
            return left > right
        return left == right

    def score(turn, weights):
        shielded = snake["effects"]["shield_ticks"] > 0
        points = 0
        if weights["space"]:
            points += measure(turn, "space") // 10 * weights["space"]
        if weights["food"]:
            points += (food_distance((x, y)) - measure(turn, "food")) * weights["food"]
        if not shielded:
            if weights["poison"]:
                points -= measure(turn, "poison") * weights["poison"]
            if weights["water"]:
                points -= measure(turn, "water") * weights["water"]
        return points

    def choose(action):
        if isinstance(action, str) and action in turns:
            return directions[turns[action]]
        safe = [turn for turn in turns if measure(turn, "free")]
        if not safe:
            return current
        if isinstance(action, dict):
            best = max(safe, key=lambda turn: score(turn, action))
        elif action == "space":
            best = max(safe, key=lambda turn: measure(turn, "space"))
        else:
            best = min(safe, key=lambda turn: measure(turn, "food"))
        return directions[turns[best]]

    for conditions, mode, action in RULES:
        check = any if mode == "any" else all
        if check(map(matches, conditions)):
            return {"direction": choose(action), "memory": None}
    return {"direction": choose(FALLBACK), "memory": None}
"""
