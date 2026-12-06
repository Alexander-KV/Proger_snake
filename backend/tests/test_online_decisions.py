import asyncio

import pytest

from backend.training.executor import AlgorithmError
from backend.training.maps import ArenaConfig, generate_map
from backend.training.runs import make_turn, update_decision_stats


def test_counts_skips_distinguishes_errors_and_aggregates_measured_times():
    stats = update_decision_stats({}, ["1", "2"], {}, {"1": 12}, 0)
    old_stats = stats
    stats = update_decision_stats(stats, ["1"], {}, {"1": 84}, 1)
    stats = update_decision_stats(
        stats, ["1"], {"1": {"code": "timeout"}}, {"1": 102}, 2
    )
    stats = update_decision_stats(stats, ["1"], {"1": {"code": "runtime"}}, {}, 3)

    assert old_stats["1"]["decisions"] == 1
    assert stats["2"] == old_stats["2"]
    assert stats["1"] == {
        "decisions": 4,
        "missed": 2,
        "timeouts": 1,
        "errors": 1,
        "slow": 2,
        "sampled": 3,
        "last_ms": None,
        "avg_ms": pytest.approx((12 + 84 + 102) / 3),
        "max_ms": 102,
        "last_slow_tick": 2,
        "budget_ms": 100,
    }


def test_simultaneous_decisions_with_timing_and_fallback():
    async def scenario():
        state = generate_map(
            ArenaConfig(width=12, height=12, snake_count=4), 5, empty=True
        )
        arrived = set()
        all_arrived = asyncio.Event()

        class ExecutorFixture:
            async def decide_timed(self, source, observation, memory, *, online):
                assert online and observation["tick"] == 0
                id = observation["self"]["id"]
                arrived.add(id)
                if len(arrived) == 4:
                    all_arrived.set()
                await all_arrived.wait()
                if source == "timeout":
                    raise AlgorithmError("timeout", "Таймаут", duration_ms=101)
                if source == "invalid":
                    raise AlgorithmError(
                        "direction", "Неверное направление", duration_ms=3
                    )
                duration = 1 if source == "fast" else 90
                return observation["self"]["direction"], {"tick": 0}, duration

        durations = {}
        old_memories = {str(id): {"saved": id} for id in (3, 4)}
        sources = {1: "fast", 2: "slow", 3: "timeout", 4: "invalid"}
        async with asyncio.timeout(2):
            next_state, memories, errors = await make_turn(
                ExecutorFixture(),
                state,
                sources,
                old_memories,
                online=True,
                durations=durations,
            )

        assert next_state.tick == 1 and all(snake.alive for snake in next_state.snakes)
        assert [snake.direction for snake in next_state.snakes] == [
            snake.direction for snake in state.snakes
        ]
        assert {team: memories[team] for team in old_memories} == old_memories
        assert set(errors) == {"3", "4"}
        assert durations == {"1": 1, "2": 90, "3": 101, "4": 3}
        stats = update_decision_stats({}, memories, errors, durations, tick=state.tick)
        assert stats["2"]["slow"] == 1 and stats["2"]["missed"] == 0
        assert stats["3"]["last_slow_tick"] == 0 and stats["3"]["missed"] == 1
        assert stats["4"]["errors"] == 1 and stats["4"]["slow"] == 0

    asyncio.run(scenario())
