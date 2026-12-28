"""Контракт признаков и прямой проход политики без внешних зависимостей."""

from base64 import b64decode
from collections import deque
from dataclasses import dataclass
from itertools import pairwise
from math import isfinite, tanh
from struct import Struct

ACTIONS = ("UP", "RIGHT", "DOWN", "LEFT")
VECTORS = ((0, -1), (1, 0), (0, 1), (-1, 0))
SHAPE = (48, 64, 64, 4)
FORMAT_VERSION = 1
OBSERVATION_VERSION = 1
PARAMETER_LIMIT = 64
FILLED_LAYERS = tuple(pairwise(SHAPE))
WEIGHTS = Struct(
    "<" + "f" * sum((inputs + 1) * outputs for inputs, outputs in FILLED_LAYERS)
)
WIRE_SIZE = 4 * ((WEIGHTS.size + 2) // 3)


@dataclass(frozen=True)
class NeuralController:
    weights: str
    cnn: bool = False


def distances(targets, width, height, obstacles):
    queue = deque(targets)
    result = dict.fromkeys(targets, 0)
    while queue:
        x, y = queue.popleft()
        distance = result[x, y] + 1
        for dx, dy in VECTORS:
            cell = (x + dx, y + dy)
            if (
                0 <= cell[0] < width
                and 0 <= cell[1] < height
                and cell not in obstacles
                and cell not in result
            ):
                result[cell] = distance
                queue.append(cell)
    return result


def encode_observation(state: dict) -> list[float]:
    width, height = state["width"], state["height"]
    own = state["self"]
    movement = own["movement"]
    head_x, head_y = movement["origin"]
    forced_target = movement["target"]
    own_body = set(map(tuple, own["body"]))
    obstacles = set(map(tuple, state["obstacles"]))
    water = set(map(tuple, state["water"]))
    poison = set(map(tuple, state["poison"]))
    shields = {tuple(item["cell"]) for item in state["powerups"]}
    opponents = set()
    head_threats = set()
    for enemy in state["opponents"]:
        opponents.update(map(tuple, enemy["body"]))
        enemy_movement = enemy["movement"]
        if enemy_movement["target"] is not None:
            target = tuple(enemy_movement["target"])
            opponents.add(target)
            head_threats.add(target)
            continue
        x, y = enemy_movement["origin"]
        opposite = (ACTIONS.index(enemy["direction"]) + 2) % len(ACTIONS)
        head_threats.update(
            (x + dx, y + dy)
            for index, (dx, dy) in enumerate(VECTORS)
            if index != opposite
        )

    area = width * height
    food_distances = []
    for kind in ("normal", "gold"):
        targets = [
            tuple(item["cell"]) for item in state["food"] if item["kind"] == kind
        ]
        food_distances.append(distances(targets, width, height, obstacles))

    features = []
    for direction, (dx, dy) in zip(ACTIONS, VECTORS):
        x, y = (head_x + dx, head_y + dy)
        if forced_target is not None and direction == own["direction"]:
            x, y = forced_target
        cell = (x, y)
        wall = not (0 <= x < width and 0 <= y < height) or cell in obstacles
        features.extend(
            (
                float(direction == own["direction"]),
                float(direction in own["allowed_directions"]),
                float(wall),
                float(cell in own_body),
                float(cell in opponents),
                float(cell in head_threats),
                float(cell in poison),
                float(cell in water),
                float(cell in shields),
                *(field.get(cell, area) / area for field in food_distances),
            )
        )
    features.extend(
        (
            own["length"] / area,
            min(own["effects"]["shield_ticks"], 10) / 10,
            state["ticks_remaining"] / max(1, state["tick"] + state["ticks_remaining"]),
            float(forced_target is not None),
        )
    )
    return features


def action_scores(features, parameters):
    if len(features) != SHAPE[0] or len(parameters) != WEIGHTS.size // 4:
        raise ValueError("Размер политики не соответствует контракту.")
    offset = 0
    values = features
    for inputs, outputs in FILLED_LAYERS:
        biases = offset + inputs * outputs
        layer = [
            sum(
                values[i] * parameters[offset + row * inputs + i] for i in range(inputs)
            )
            + parameters[biases + row]
            for row in range(outputs)
        ]
        offset = biases + outputs
        values = [tanh(value) for value in layer] if outputs != len(ACTIONS) else layer
    if not all(map(isfinite, values)):
        raise ValueError("Модель вернула недопустимые оценки.")
    return values


def decide_neural(weights: str, state: dict) -> dict:
    raw = b64decode(weights, validate=True)
    if len(raw) != WEIGHTS.size:
        raise ValueError("Размер политики не соответствует контракту.")
    parameters = WEIGHTS.unpack(raw)
    allowed = state["self"]["allowed_directions"]
    if len(allowed) == 1:
        return {"direction": allowed[0], "memory": None}
    scores = action_scores(encode_observation(state), parameters)
    action = max(
        (i for i, action in enumerate(ACTIONS) if action in allowed),
        key=scores.__getitem__,
    )
    return {"direction": ACTIONS[action], "memory": None}
