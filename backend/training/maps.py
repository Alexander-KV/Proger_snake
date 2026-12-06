from collections.abc import Iterable
from itertools import chain
from random import Random
from secrets import randbits
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StrictInt

from backend.training.geometry import OPPOSITE, Cell, Direction, move
from backend.training.state import (
    DEFAULT_TICK_LIMIT,
    ArenaState,
    FoodRefillTicks,
    Snake,
    TickLimit,
)

Dimension = Annotated[int, Field(ge=8, le=32)]
Count = Annotated[int, Field(ge=0, le=1024)]
ObjectKind = Literal["obstacle", "water", "normal", "gold", "poison", "shield"]
OBJECT_KINDS: tuple[ObjectKind, ...] = (
    "obstacle",
    "water",
    "normal",
    "gold",
    "poison",
    "shield",
)


class BoardConfig(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    width: Dimension = 24
    height: Dimension = 24
    obstacles: Count = 6
    water: Count = 12
    normal: Count = 4
    gold: Count = 1
    poison: Count = 2
    shields: Count = 1
    normal_refill_ticks: FoodRefillTicks = 1
    gold_refill_ticks: FoodRefillTicks = 1


class ArenaConfig(BoardConfig):
    model_config = ConfigDict(extra="ignore", strict=False)
    width: Dimension = 16
    height: Dimension = 12
    snake_count: int = Field(default=2, ge=2, le=4)
    tick_limit: TickLimit = DEFAULT_TICK_LIMIT


class PlacedObject(BaseModel):
    cell: tuple[StrictInt, StrictInt]
    kind: ObjectKind


class MapDraft(BaseModel):
    config: ArenaConfig = Field(default_factory=ArenaConfig)
    seed: int = Field(default_factory=lambda: randbits(53), ge=0, lt=2**53)
    cleared: bool = False
    objects: list[PlacedObject] | None = Field(default=None, max_length=1024)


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
            raise ValueError("Стартовые позиции пересекаются или выходят за поле.")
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
            raise ValueError("Объект находится за пределами поля.")
        if cell in reserved:
            raise ValueError("Освободите стартовые клетки и первый ход змеек.")
        if cell in occupied:
            raise ValueError("В одной клетке может находиться только один объект.")
        occupied.add(cell)
        groups[kind].add(cell)
    return groups


def place_objects(
    state: ArenaState,
    config: BoardConfig,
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
            "food_refill_ticks": {
                "normal": config.normal_refill_ticks,
                "gold": config.gold_refill_ticks,
            },
        }
    )


def board_from_map(state: ArenaState) -> BoardConfig:
    if state.tick != 0 or not 2 <= len(state.snakes) <= 4:
        raise ValueError("На карте должно быть от двух до четырёх стартовых позиций.")
    groups = object_cells(
        state,
        chain(
            state.food.items(),
            ((cell, "obstacle") for cell in state.obstacles),
            ((cell, "water") for cell in state.water),
            ((cell, "poison") for cell in state.poison),
            ((cell, "shield") for cell in state.shields),
        ),
    )
    return BoardConfig(
        width=state.width,
        height=state.height,
        obstacles=len(groups["obstacle"]),
        water=len(groups["water"]),
        normal=len(groups["normal"]),
        gold=len(groups["gold"]),
        poison=len(groups["poison"]),
        shields=len(groups["shield"]),
        normal_refill_ticks=state.food_refill_ticks.get("normal", 1),
        gold_refill_ticks=state.food_refill_ticks.get("gold", 1),
    )


def map_object_counts(config: BoardConfig, free_cells: int) -> tuple[int, ...]:
    counts = (
        config.obstacles,
        config.water,
        config.normal,
        config.gold,
        config.poison,
        config.shields,
    )
    if sum(counts) > free_cells:
        raise ValueError(f"На поле доступно {free_cells} клеток для объектов.")
    return counts


def generate_map(
    config: ArenaConfig,
    seed: int,
    players: list[tuple[int, str]] | None = None,
    *,
    empty: bool = False,
) -> ArenaState:
    w, h = config.width, config.height
    spots = [(2, 2), (w - 3, h - 3), (w - 3, 2), (2, h - 3)]
    directions: tuple[Direction, ...] = ("RIGHT", "LEFT", "DOWN", "UP")
    if players is None:
        players = [
            (i, "Ваш алгоритм" if i == 1 else f"Соперник {i - 1}")
            for i in range(1, config.snake_count + 1)
        ]
    snakes = tuple(
        Snake(
            id=id,
            name=name,
            body=(head, move(head, OPPOSITE[direction])),
            direction=direction,
        )
        for (id, name), head, direction in zip(players, spots, directions)
    )
    state = ArenaState(
        width=w, height=h, snakes=snakes, seed=seed, tick_limit=config.tick_limit
    )
    if empty:
        return state
    reserved = reserved_start_cells(state)
    free = [(x, y) for y in range(h) for x in range(w) if (x, y) not in reserved]
    counts = map_object_counts(config, len(free))
    Random(seed).shuffle(free)
    return place_objects(
        state,
        config,
        (
            (free.pop(), kind)
            for kind, count in zip(OBJECT_KINDS, counts)
            for _ in range(count)
        ),
    )


def materialize_map(draft: MapDraft) -> ArenaState:
    state = generate_map(
        draft.config, draft.seed, empty=draft.cleared or draft.objects is not None
    )
    if draft.objects is not None:
        return place_objects(
            state, draft.config, ((item.cell, item.kind) for item in draft.objects)
        )
    return state
