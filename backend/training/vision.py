from backend.training.geometry import vision_radius

DIRECTIONS = {"UP": "вверх", "DOWN": "вниз", "LEFT": "влево", "RIGHT": "вправо"}
INTERNAL_DIRECTIONS = {label: direction for direction, label in DIRECTIONS.items()}


def visible_bounds(state: dict, x: int, y: int, radius: int):
    return (
        max(0, x - radius),
        max(0, y - radius),
        min(state["width"] - 1, x + radius),
        min(state["height"] - 1, y + radius),
    )


def blocks_observation(state: dict) -> dict:
    own = state["self"]
    x, y = own["body"][0]
    left, top, right, bottom = visible_bounds(state, x, y, vision_radius(own["length"]))

    def local_cell(cell):
        if cell is None:
            return None
        x, y = cell
        if left <= x <= right and top <= y <= bottom:
            return [x - left, y - top]
        return None

    def visible_cells(cells):
        return [local for cell in cells if (local := local_cell(cell)) is not None]

    opponents = []
    for snake in state["opponents"]:
        body = visible_cells(snake["body"])
        target = local_cell(snake["movement"]["target"])
        if body or target is not None:
            opponents.append({"body": body, "movement": {"target": target}})

    return {
        "width": right - left + 1,
        "height": bottom - top + 1,
        "self": {
            "direction": own["direction"],
            "allowed_directions": own["allowed_directions"],
            "body": visible_cells(own["body"]),
            "movement": {
                "origin": [x - left, y - top],
                "target": local_cell(own["movement"]["target"]),
            },
            "effects": own["effects"],
        },
        "opponents": opponents,
        **{key: visible_cells(state[key]) for key in ("obstacles", "water", "poison")},
        **{
            key: [
                {**item, "cell": local}
                for item in state[key]
                if (local := local_cell(item["cell"])) is not None
            ]
            for key in ("food", "powerups")
        },
    }


def python_observation(state: dict) -> dict:
    own = state["self"]
    origin_x, origin_y = own["body"][0]
    radius = vision_radius(own["length"])
    left, top, right, bottom = visible_bounds(state, origin_x, origin_y, radius)
    left, right = left - origin_x, right - origin_x
    top, bottom = top - origin_y, bottom - origin_y
    cells = {}

    def mark(cell, label):
        x, y = cell[0] - origin_x, cell[1] - origin_y
        if left <= x <= right and top <= y <= bottom:
            cells[x, y] = label

    for key, label in (
        ("water", "вода"),
        ("obstacles", "препятствие"),
        ("poison", "яд"),
    ):
        for cell in state[key]:
            mark(cell, label)
    for food in state["food"]:
        mark(food["cell"], "золотое яблоко" if food["kind"] == "gold" else "яблоко")
    for shield in state["powerups"]:
        mark(shield["cell"], "щит")
    for opponent in state["opponents"]:
        for cell in opponent["body"]:
            mark(cell, "соперник")
    for cell in own["body"][1:]:
        mark(cell, "своё тело")
    mark(own["body"][0], "своя голова")

    return {
        "self": {"allowed_directions": own["allowed_directions"]},
        "state": {
            "направление_змейки": DIRECTIONS[own["direction"]],
            "длина_змейки": own["length"],
            "такт": state["tick"],
            "осталось_тактов": state["ticks_remaining"],
            "поле_зрения": radius,
            "очки": own["score"],
        },
        "bounds": [left, top, right, bottom],
        "cells": [[x, y, label] for (x, y), label in cells.items()],
    }


def position_lookup(observation: dict):
    radius = observation["state"]["поле_зрения"]
    left, top, right, bottom = observation["bounds"]
    cells = {(x, y): label for x, y, label in observation["cells"]}

    def get_pos(x: int, y: int) -> str:
        if type(x) is not int or type(y) is not int:
            raise TypeError("Координаты клетки должны быть целыми числами.")
        if abs(x) > radius or abs(y) > radius:
            return "вне поля зрения"
        # На арене строки идут вниз, а в Python-контракте ось y направлена вверх.
        row_offset = -y
        if not (left <= x <= right and top <= row_offset <= bottom):
            return "за полем"
        return cells.get((x, row_offset), "пусто")

    return get_pos
