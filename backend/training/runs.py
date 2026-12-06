import asyncio
from collections.abc import Iterable
from dataclasses import dataclass, field
from time import monotonic

from backend.training.bots import BotKind
from backend.training.engine import advance
from backend.training.executor import AlgorithmError, Executor
from backend.training.protocol import DECISION_BUDGET_MS
from backend.training.state import ArenaState, arena_view, build_observation

SLOW_DECISION_MS = 80


def update_decision_stats(
    previous: dict,
    decisions: Iterable[str],
    errors: dict,
    durations: dict[str, float],
    tick: int,
) -> dict:
    stats = previous.copy()
    for team in decisions:
        prior = stats.get(team, {})
        error = errors.get(team)
        timeout = error is not None and error["code"] == "timeout"
        duration = durations.get(team)
        slow = timeout or (duration is not None and duration >= SLOW_DECISION_MS)
        sampled = prior.get("sampled", 0)
        avg_ms = prior.get("avg_ms")
        max_ms = prior.get("max_ms")
        if duration is not None:
            sampled += 1
            avg_ms = (
                duration if avg_ms is None else avg_ms + (duration - avg_ms) / sampled
            )
            max_ms = duration if max_ms is None else max(max_ms, duration)
        stats[team] = {
            "decisions": prior.get("decisions", 0) + 1,
            "missed": prior.get("missed", 0) + (error is not None),
            "timeouts": prior.get("timeouts", 0) + timeout,
            "errors": prior.get("errors", 0) + (error is not None and not timeout),
            "slow": prior.get("slow", 0) + slow,
            "sampled": sampled,
            "last_ms": duration,
            "avg_ms": avg_ms,
            "max_ms": max_ms,
            "last_slow_tick": tick if slow else prior.get("last_slow_tick"),
            "budget_ms": DECISION_BUDGET_MS,
        }
    return stats


async def make_turn(
    executor: Executor,
    state: ArenaState,
    sources: dict[int, str],
    memories: dict,
    bots: dict[int, BotKind] | None = None,
    *,
    online=False,
    durations: dict[str, float] | None = None,
):
    decide_timed = (
        getattr(executor, "decide_timed", None) if durations is not None else None
    )

    async def decide(snake):
        obs = build_observation(state, snake.id)
        memory = memories.get(str(snake.id))
        try:
            if bots and snake.id in bots:
                direction = await executor.bot(bots[snake.id], obs, state.seed)
                return snake.id, direction, None, None, None
            if decide_timed is not None:
                direction, memory, duration = await decide_timed(
                    sources[snake.id], obs, memory, online=online
                )
                return snake.id, direction, memory, None, duration
            direction, memory = await executor.decide(
                sources[snake.id], obs, memory, online=online
            )
            return snake.id, direction, memory, None, None
        except AlgorithmError as exc:
            return snake.id, snake.direction, memory, exc.detail(), exc.duration_ms

    decisions = await asyncio.gather(
        *(decide(snake) for snake in state.snakes if snake.alive),
        return_exceptions=True,
    )
    directions, next_memories, errors = {}, {}, {}
    samples = {}
    for decision in decisions:
        if isinstance(decision, BaseException):
            raise decision
        id, direction, memory, error, duration = decision
        team = str(id)
        directions[id] = direction
        next_memories[team] = memory
        if error is not None:
            errors[team] = {**error, "tick": state.tick}
        if duration is not None:
            samples[team] = duration
    next_state = advance(state, directions)
    if durations is not None:
        durations.update(samples)
    return next_state, next_memories, errors


@dataclass
class Run:
    id: str
    owner: int
    state: ArenaState
    source: str
    bots: dict[int, BotKind]
    memories: dict = field(default_factory=dict)
    touched_at: float = field(default_factory=monotonic)
    error: dict | None = None
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)

    def view(self):
        return {"id": self.id, "arena": arena_view(self.state), "error": self.error}

    async def step(self, executor):
        self.state, self.memories, errors = await make_turn(
            executor, self.state, {1: self.source}, self.memories, self.bots
        )
        if "1" in errors:
            self.error = errors["1"]
        return self.view()
