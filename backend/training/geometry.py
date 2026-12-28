from typing import Literal

MAX_SNAKES = 100

Cell = tuple[int, int]
Direction = Literal["UP", "DOWN", "LEFT", "RIGHT"]
VECTORS: dict[Direction, Cell] = {
    "UP": (0, -1),
    "DOWN": (0, 1),
    "LEFT": (-1, 0),
    "RIGHT": (1, 0),
}
OPPOSITE: dict[Direction, Direction] = {
    "UP": "DOWN",
    "DOWN": "UP",
    "LEFT": "RIGHT",
    "RIGHT": "LEFT",
}


def move(cell: Cell, direction: Direction) -> Cell:
    dx, dy = VECTORS[direction]
    return cell[0] + dx, cell[1] + dy


def vision_radius(length: int) -> int:
    return max(2, length)
