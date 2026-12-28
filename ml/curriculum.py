"""Подбор карт и соперников по мере обучения."""

from dataclasses import dataclass

from backend.training.bots import BotKind
from backend.training.maps import ArenaConfig


@dataclass(frozen=True)
class Stage:
    limit: int
    title: str
    configs: tuple[ArenaConfig, ...]
    opponents: tuple[BotKind, ...]


STANDARD = ArenaConfig(tick_limit=180)
CLEAR = ArenaConfig(
    width=10,
    height=10,
    tick_limit=100,
    obstacles=0,
    water=0,
    poison=0,
    shields=0,
    normal=5,
    gold=1,
)
COMPACT = ArenaConfig(width=12, height=10, tick_limit=160, obstacles=4, water=7)
WIDE = ArenaConfig(
    width=20, height=14, tick_limit=200, obstacles=12, water=18, normal=6
)

STAGES = (
    Stage(100_000, "Открытое поле и поиск еды", (CLEAR, COMPACT), ("random", "hunter")),
    Stage(250_000, "Вода, яд и препятствия", (COMPACT, STANDARD, WIDE), ("hunter",)),
    Stage(
        500_000,
        "Разные карты и соперники",
        (COMPACT, STANDARD, WIDE),
        ("hunter", "hunter", "hunter", "pathfinding", "survival", "random"),
    ),
)

# Контрольные карты отличаются от наборов обучения.
EVALUATION_MAPS = (
    ArenaConfig(width=11, height=9, tick_limit=100, obstacles=4, water=7),
    ArenaConfig(width=16, height=12, tick_limit=120, obstacles=8, water=15),
    ArenaConfig(width=19, height=13, tick_limit=140, obstacles=12, water=16, normal=6),
)
