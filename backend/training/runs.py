import asyncio
from collections.abc import Iterable
from dataclasses import dataclass, field
from time import monotonic

from backend.training.bots import BotKind
from backend.training.engine import advance
from backend.training.executor import AlgorithmError, Executor, ExecutorUnavailable
from backend.training.geometry import Direction
from backend.training.neural_policy import NeuralController
from backend.training.state import ArenaState, arena_view, build_observation


class OnlineDecisions:
    def __init__(self, executor: Executor, *, reuse_processes=False):
        self.executor = executor
        self.open_session = (
            getattr(executor, "match_session", None) if reuse_processes else None
        )
        self.sessions = {}
        self.pending: dict[int, asyncio.Task] = {}
        self.samples: dict[str, dict] = {}

    def start(
        self,
        state: ArenaState,
        sources: dict[int, str | NeuralController],
        memories: dict,
        bots=None,
    ):
        for snake in state.snakes:
            if snake.alive and snake.target is None and snake.id not in self.pending:
                self.pending[snake.id] = asyncio.create_task(
                    self.decide(state, snake.id, sources, memories, bots)
                )

    async def decide(self, state, id, sources, memories, bots):
        observation = build_observation(state, id)
        if bots is not None and id in bots:
            return await self.executor.bot(bots[id], observation, state.seed), None
        options = {"online": True}
        if bots is not None:
            options["training"] = True
        if self.open_session is not None and isinstance(sources[id], str):
            if id not in self.sessions:
                self.sessions[id] = self.open_session()
            return await self.sessions[id].decide_measured(
                sources[id], observation, memories.get(str(id))
            )
        decide = getattr(self.executor, "decide_measured", self.executor.decide)
        return await decide(sources[id], observation, memories.get(str(id)), **options)

    def resolve(self, state: ArenaState, memories: dict):
        directions: dict[int, Direction] = {}
        next_memories = memories.copy()
        errors: dict = {}
        consumed = set()
        samples = {}
        for id, task in self.pending.items():
            if not task.done():
                samples[str(id)] = {"tick": state.tick + 1, "pending": True}
                continue
            try:
                direction, memory, *timing = task.result()
                if timing and timing[0] is not None:
                    samples[str(id)] = {"tick": state.tick + 1, "elapsed_ms": timing[0]}
                directions[id] = direction
                next_memories[str(id)] = memory
            except ExecutorUnavailable:
                del self.pending[id]
                raise
            except AlgorithmError as exc:
                errors[str(id)] = {**exc.detail(), "tick": state.tick}
                samples[str(id)] = {
                    "tick": state.tick + 1,
                    "error": exc.code,
                    "elapsed_ms": exc.elapsed_ms,
                }
            consumed.add(id)
        self.samples = samples
        return (advance(state, directions), next_memories, errors), consumed

    async def commit(self, state: ArenaState, consumed: set[int]):
        for id in consumed:
            del self.pending[id]
        await self.cancel(
            snake.id
            for snake in state.snakes
            if not snake.alive
            or (snake.target is not None and snake.id in self.pending)
        )

    async def cancel(self, ids: Iterable[int]):
        tasks = []
        for id in ids:
            if id in self.sessions:
                self.sessions.pop(id).close()
            if id in self.pending:
                tasks.append(self.pending.pop(id))
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)

    async def close(self):
        await self.cancel(self.pending.keys() | self.sessions.keys())


@dataclass
class Run:
    id: str
    owner: int
    state: ArenaState
    source: str | NeuralController
    bots: dict[int, BotKind]
    memories: dict = field(default_factory=dict)
    touched_at: float = field(default_factory=monotonic)
    error: dict | None = None
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)

    def view(self):
        return {
            "id": self.id,
            "arena": arena_view(self.state),
            "error": self.error,
            "sample": self.sample,
        }

    sample: dict | None = None

    decisions: OnlineDecisions | None = None
    closed: bool = False
    started_at: float = 0

    def begin(self, executor):
        if self.decisions is None:
            self.decisions = OnlineDecisions(executor)
        self.started_at = monotonic()
        self.decisions.start(self.state, {1: self.source}, self.memories, self.bots)

    async def suspend(self):
        decisions, self.decisions = self.decisions, None
        if decisions is not None:
            await decisions.close()

    async def close(self):
        self.closed = True
        await self.suspend()

    async def step(
        self, executor, duration_ms: int | None, halted: asyncio.Event | None = None
    ):
        if self.decisions is None:
            self.begin(executor)
        decisions = self.decisions
        assert decisions is not None
        if duration_ms is None:
            if decisions.pending:
                await asyncio.wait(tuple(decisions.pending.values()))
        else:
            remaining = max(0, self.started_at + duration_ms / 1000 - monotonic())
            if halted is None:
                await asyncio.sleep(remaining)
            elif remaining:
                try:
                    await asyncio.wait_for(halted.wait(), remaining)
                except TimeoutError:
                    pass
        if self.closed or (halted is not None and halted.is_set()):
            return None
        try:
            turn, consumed = decisions.resolve(self.state, self.memories)
        except ExecutorUnavailable:
            self.begin(executor)
            raise
        self.state, self.memories, errors = turn
        self.sample = decisions.samples.get("1")
        await decisions.commit(self.state, consumed)
        if "1" in errors:
            self.error = errors["1"]
        if self.closed or self.state.finished:
            await decisions.close()
        else:
            self.begin(executor)
        return None if self.closed else self.view()
