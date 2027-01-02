from collections.abc import Iterable
from random import Random
from secrets import randbits
from typing import Annotated, Literal

from pydantic import BaseModel, Field, StrictInt

from backend.training.geometry import MAX_SNAKES, OPPOSITE, Cell, Direction, move
from backend.training.state import ArenaState, Snake

ObjectKind = Literal["obstacle", "water", "normal", "gold", "poison", "shield"]
OBJECT_KINDS: tuple[ObjectKind, ...] = (
    "obstacle",
    "water",
    "normal",
    "gold",
    "poison",
    "shield",
)


MAX_BOARD_SIZE = 100
MAX_MAP_OBJECTS = MAX_BOARD_SIZE**2


def snake_limit(width: int, height: int) -> int:
    return min(MAX_SNAKES, width * height // 32)


Count = Annotated[int, Field(ge=0, le=MAX_MAP_OBJECTS)]


class ArenaConfig(BaseModel):
    width: int = Field(default=16, ge=8, le=MAX_BOARD_SIZE)
    height: int = Field(default=12, ge=8, le=MAX_BOARD_SIZE)
    snake_count: int = Field(default=2, ge=2, le=MAX_SNAKES)
    tick_limit: int = Field(default=300, ge=1, le=1000)
    obstacles: Count = 6
    water: Count = 12
    normal: Count = 4
    gold: Count = 1
    poison: Count = 2
    shields: Count = 1


class PlacedObject(BaseModel):
    cell: tuple[StrictInt, StrictInt]
    kind: ObjectKind


class MapDraft(BaseModel):
    config: ArenaConfig = Field(default_factory=ArenaConfig)
    seed: int = Field(default_factory=lambda: randbits(53), ge=0, lt=2**53)
    random_starts: bool = False
    cleared: bool = False
    objects: list[PlacedObject] | None = Field(default=None, max_length=MAX_MAP_OBJECTS)


class FoodSettings(BaseModel):
    normal: Annotated[int, Field(strict=True, ge=0, le=MAX_MAP_OBJECTS)] | None = None
    gold: Annotated[int, Field(strict=True, ge=0, le=MAX_MAP_OBJECTS)] | None = None
    randomize: bool = True
    replenish: bool = True


def round_food(state: ArenaState, settings: FoodSettings, seed: int) -> ArenaState:
    targets = {
        kind: count if count is not None else state.food_targets.get(kind, 0)
        for kind, count in (("normal", settings.normal), ("gold", settings.gold))
    }
    blocked = (
        reserved_start_cells(state)
        | state.obstacles
        | state.water
        | state.poison
        | state.shields
    )
    free = [
        (x, y)
        for y in range(state.height)
        for x in range(state.width)
        if (x, y) not in blocked
    ]
    if sum(targets.values()) > len(free):
        raise ValueError(f"Для яблок доступно {len(free)} клеток.")
    food = {}
    remaining = targets.copy()
    if not settings.randomize:
        for cell, kind in sorted(state.food.items()):
            if remaining[kind]:
                food[cell] = kind
                remaining[kind] -= 1
        free = [cell for cell in free if cell not in food]
    Random(seed if settings.randomize else state.seed).shuffle(free)
    for kind, count in remaining.items():
        for _ in range(count):
            food[free.pop()] = kind
    return state.model_copy(
        update={
            "food": food,
            "food_seed": seed,
            "food_targets": targets if settings.replenish else {},
        }
    )


def reserved_start_cells(state: ArenaState) -> set[Cell]:
    reserved: set[Cell] = set()
    for snake in state.snakes:
        if (
            len(snake.body) != 2
            or snake.target is not None
            or move(snake.body[1], snake.direction) != snake.body[0]
        ):
            raise ValueError("Некорректная стартовая позиция змейки.")
        cells = {*snake.body, move(snake.body[0], snake.direction)}
        if cells & reserved or not all(map(state.inside, cells)):
            raise ValueError("Стартовые позиции пересекаются или выходят за карту.")
        reserved.update(cells)
    return reserved


def object_cells(
    state: ArenaState, placements: Iterable[tuple[Cell, ObjectKind]]
) -> dict[ObjectKind, set[Cell]]:
    reserved = reserved_start_cells(state)
    occupied: set[Cell] = set()
    groups: dict[ObjectKind, set[Cell]] = {kind: set() for kind in OBJECT_KINDS}
    for cell, kind in placements:
        if not state.inside(cell):
            raise ValueError("Объект находится за пределами карты.")
        if cell in reserved:
            raise ValueError("Освободите стартовые клетки и первый ход змеек.")
        if cell in occupied:
            raise ValueError("В одной клетке может находиться только один объект.")
        occupied.add(cell)
        groups[kind].add(cell)
    return groups


def place_objects(
    state: ArenaState,
    placements: Iterable[tuple[Cell, ObjectKind]],
) -> ArenaState:
    groups = object_cells(state, placements)
    normal, gold = groups["normal"], groups["gold"]
    return state.model_copy(
        update={
            "obstacles": frozenset(groups["obstacle"]),
            "water": frozenset(groups["water"]),
            "food": {**dict.fromkeys(normal, "normal"), **dict.fromkeys(gold, "gold")},
            "poison": frozenset(groups["poison"]),
            "shields": frozenset(groups["shield"]),
            "food_targets": {"normal": len(normal), "gold": len(gold)},
        }
    )


def random_start_positions(width: int, height: int, count: int, seed: int):
    directions: tuple[Direction, ...] = ("RIGHT", "LEFT", "DOWN", "UP")
    candidates = []
    for y in range(height):
        for x in range(width):
            head = (x, y)
            for direction in directions:
                tail = move(head, OPPOSITE[direction])
                front = move(head, direction)
                if all(
                    0 <= cx < width and 0 <= cy < height for cx, cy in (tail, front)
                ):
                    candidates.append((head, direction, {head, tail, front}))
    Random(seed).shuffle(candidates)
    reserved: set[Cell] = set()
    positions: list[tuple[Cell, Direction]] = []
    for head, direction, cells in candidates:
        if reserved.isdisjoint(cells):
            positions.append((head, direction))
            reserved.update(cells)
            if len(positions) == count:
                return positions
    raise ValueError("На карте недостаточно места для стартовых позиций.")


def generate_map(
    config: ArenaConfig,
    seed: int,
    players: list[tuple[int, str]] | None = None,
    *,
    empty: bool = False,
    random_starts: bool = True,
) -> ArenaState:
    w, h = config.width, config.height
    if players is None:
        players = [
            (i, "Ваш алгоритм" if i == 1 else f"Соперник {i - 1}")
            for i in range(1, config.snake_count + 1)
        ]
    if random_starts or len(players) > 4:
        limit = snake_limit(w, h)
        if len(players) > limit:
            raise ValueError(
                f"Для карты {w} × {h} доступно до {limit} стартовых позиций."
            )
        positions = random_start_positions(w, h, len(players), seed)
    else:
        positions = [
            ((2, 2), "RIGHT"),
            ((w - 3, h - 3), "LEFT"),
            ((w - 3, 2), "DOWN"),
            ((2, h - 3), "UP"),
        ]
    snakes = tuple(
        Snake(
            id=id,
            name=name,
            body=(head, move(head, OPPOSITE[direction])),
            direction=direction,
        )
        for (id, name), (head, direction) in zip(players, positions)
    )
    state = ArenaState(
        width=w, height=h, snakes=snakes, seed=seed, tick_limit=config.tick_limit
    )
    if empty:
        return state
    reserved = {
        cell for s in snakes for cell in (*s.body, move(s.body[0], s.direction))
    }
    free = [(x, y) for y in range(h) for x in range(w) if (x, y) not in reserved]
    counts = (
        config.obstacles,
        config.water,
        config.normal,
        config.gold,
        config.poison,
        config.shields,
    )
    if sum(counts) > len(free):
        raise ValueError(f"На карте доступно {len(free)} клеток для объектов.")
    Random(seed).shuffle(free)
    obstacles, water, normal, gold, poison, shields = (
        frozenset(free.pop() for _ in range(count)) for count in counts
    )
    food = {**dict.fromkeys(normal, "normal"), **dict.fromkeys(gold, "gold")}
    return state.model_copy(
        update={
            "obstacles": obstacles,
            "water": water,
            "food": food,
            "poison": poison,
            "shields": shields,
            "food_targets": {"normal": config.normal, "gold": config.gold},
        }
    )


def materialize_map(draft: MapDraft) -> ArenaState:
    state = generate_map(
        draft.config,
        draft.seed,
        empty=draft.cleared or draft.objects is not None,
        random_starts=draft.random_starts,
    )
    if draft.objects is not None:
        return place_objects(state, ((item.cell, item.kind) for item in draft.objects))
    return state
