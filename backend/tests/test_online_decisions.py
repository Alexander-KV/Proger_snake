import asyncio

from backend.training.state import ArenaState, Snake


def test_late_decision_survives_ticks_and_next_call_sees_applied_move():
    from backend.training.runs import OnlineDecisions

    async def play():
        release = asyncio.Event()
        observed = []

        class Executor:
            async def decide(self, source, state, memory, *, online):
                observed.append((state["tick"], state["self"]["head"], memory))
                await release.wait()
                return "DOWN", {"used": True}

        state = ArenaState(
            width=12,
            height=12,
            snakes=(
                Snake(id=1, name="А", body=((2, 2), (1, 2)), direction="RIGHT"),
                Snake(id=2, name="Б", body=((2, 8), (1, 8)), direction="RIGHT"),
            ),
        )
        decisions = OnlineDecisions(Executor())
        memories = {}
        try:
            for _ in range(2):
                decisions.start(state, {1: "A", 2: "B"}, memories)
                await asyncio.sleep(0)
                turn, consumed = decisions.resolve(state, memories)
                state, memories, _ = turn
                await decisions.commit(state, consumed)
            assert state.snakes[0].body[0] == (4, 2)
            assert len(observed) == 2

            release.set()
            await asyncio.sleep(0)
            turn, consumed = decisions.resolve(state, memories)
            state, memories, _ = turn
            await decisions.commit(state, consumed)
            assert state.snakes[0].body[0] == (4, 3)

            decisions.start(state, {1: "A", 2: "B"}, memories)
            await asyncio.sleep(0)
            assert observed[2] == (3, [4, 3], {"used": True})
        finally:
            await decisions.close()

    asyncio.run(play())


def test_wall_collision_cancels_pending_call_for_dead_snake():
    from backend.training.runs import OnlineDecisions

    async def play():
        stopped = asyncio.Event()

        class Executor:
            async def decide(self, source, state, memory, *, online):
                if source == "B":
                    return "UP", None
                try:
                    await asyncio.Event().wait()
                finally:
                    stopped.set()

        state = ArenaState(
            width=12,
            height=12,
            snakes=(
                Snake(id=1, name="А", body=((11, 2),), direction="RIGHT"),
                Snake(id=2, name="Б", body=((3, 0),), direction="RIGHT"),
            ),
        )
        decisions = OnlineDecisions(Executor())
        try:
            decisions.start(state, {1: "A", 2: "B"}, {})
            await asyncio.sleep(0)
            turn, consumed = decisions.resolve(state, {})
            state, _, _ = turn
            await decisions.commit(state, consumed)
            assert all(not snake.alive for snake in state.snakes)
            assert stopped.is_set()
        finally:
            await decisions.close()

    asyncio.run(play())


def test_training_moves_on_deadline_and_manual_step_can_be_stopped():
    from backend.training.runs import Run

    async def play():
        running = asyncio.Event()
        stopped = asyncio.Event()

        class Executor:
            async def decide(self, source, state, memory, **options):
                running.set()
                try:
                    await asyncio.Event().wait()
                finally:
                    stopped.set()

            async def bot(self, bot, state, seed):
                return state["self"]["direction"]

        state = ArenaState(
            width=12,
            height=12,
            snakes=(
                Snake(id=1, name="А", body=((2, 2),), direction="RIGHT"),
                Snake(id=2, name="Б", body=((2, 8),), direction="RIGHT"),
            ),
        )
        run = Run("test", 1, state, "A", {2: "hunter"})
        executor = Executor()
        try:
            result = await run.step(executor, 80)
            assert result["arena"]["snakes"][0]["head"] == [3, 2]
            assert running.is_set()
            manual = asyncio.create_task(run.step(executor, None))
            await asyncio.sleep(0)
            assert not manual.done()
            await run.close()
            assert await manual is None
            assert stopped.is_set()
        finally:
            await run.close()

    asyncio.run(play())


def test_python_is_not_called_when_finishing_water_step():
    from backend.training.runs import Run

    async def play():
        calls = []

        class Executor:
            async def decide(self, source, state, memory, **options):
                calls.append(state["tick"])
                return "RIGHT", None

        state = ArenaState(
            width=12,
            height=12,
            snakes=(
                Snake(id=1, name="А", body=((2, 2), (1, 2)), direction="RIGHT"),
                Snake(id=2, name="Б", body=((2, 8), (1, 8)), direction="RIGHT"),
            ),
            water={(3, 2)},
        )
        executor = Executor()
        run = Run("test", 1, state, "А", {2: "hunter"})

        async def bot(*_args):
            return "RIGHT"

        executor.bot = bot
        try:
            await run.step(executor, None)
            assert run.state.snakes[0].target == (3, 2)
            await run.step(executor, None)
            assert run.state.snakes[0].target is None
            assert run.state.snakes[0].body[0] == (3, 2)
            await run.step(executor, None)
            assert calls[:2] == [0, 2]
        finally:
            await run.close()

    asyncio.run(play())
