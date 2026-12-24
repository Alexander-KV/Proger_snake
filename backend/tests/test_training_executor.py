import asyncio
import json
import os

import pytest

from backend.training.executor import AlgorithmError, Executor, ExecutorUnavailable
from backend.training.maps import ArenaConfig, generate_map
from backend.training.state import build_observation


def test_executor_preserves_errors_and_revalidates_decisions(monkeypatch):
    replies = iter(
        [
            {
                "error": {
                    "code": "syntax",
                    "message": "Синтаксическая ошибка",
                    "line": 2,
                }
            },
            {"direction": "LEFT", "memory": None},
            {"direction": "UP", "memory": {"path": [[3, 2]]}},
        ]
    )
    inputs = []

    class Writer:
        def write(self, data):
            inputs.append(json.loads(data))

        async def drain(self):
            return None

        def close(self):
            return None

    async def connect(_host, _port, *, limit):
        reply = next(replies, None)
        if reply is None:
            raise ConnectionRefusedError
        reader = asyncio.StreamReader(limit)
        reader.feed_data(json.dumps(reply).encode() + b"\n")
        reader.feed_eof()
        return reader, Writer()

    monkeypatch.setattr("backend.training.executor.asyncio.open_connection", connect)

    async def scenario():
        executor = Executor(8765, "test-token")
        state = {"self": {"allowed_directions": ["UP"]}}
        for code in ("syntax", "direction"):
            with pytest.raises(AlgorithmError) as error:
                await executor.decide("code", state, None)
            assert error.value.code == code
            if code == "syntax":
                assert error.value.line == 2
        assert await executor.decide("code", state, [1], online=True) == (
            "UP",
            {"path": [[3, 2]]},
        )
        assert inputs[-1]["memory"] == [1] and inputs[-1]["online"] is True
        with pytest.raises(ExecutorUnavailable):
            await executor.decide("code", state, None)

    asyncio.run(scenario())


@pytest.mark.skipif(
    not os.environ.get("SNAKE_RUNNER_TOKEN"),
    reason="Нужен работающий контейнер исполнителя",
)
def test_container_enforces_contract_deadline_and_isolation():
    async def scenario():
        executor = Executor()
        await executor.ready()
        board = generate_map(ArenaConfig(width=32, height=32, snake_count=4), 11)
        observations = [build_observation(board, id) for id in range(1, 5)]
        bots = ("random", "hunter", "pathfinding", "survival")
        directions = await asyncio.gather(
            *(
                executor.bot(bot, observation, 11)
                for bot, observation in zip(bots, observations)
            )
        )
        for direction, observation in zip(directions, observations):
            assert direction in observation["self"]["allowed_directions"]
        observation = {"self": {"allowed_directions": ["UP"]}}
        correct = """from collections import deque
def decide(state, memory):
    path = deque(memory or ())
    path.append([4, 5])
    return {"direction": "UP", "memory": list(path)}
"""
        for source, category, line in (
            ("def decide(", "syntax", 1),
            ("pass", "missing_decide", None),
            ("def decide(state, memory):\n    return unknown", "runtime", 2),
            ("def decide(state, memory): return None", "result", None),
            (
                "def decide(state, memory): return {'direction': 'DOWN', 'memory': None}",
                "direction",
                None,
            ),
            (
                "def decide(state, memory): return {'direction': 'UP', 'memory': {1, 2}}",
                "memory",
                None,
            ),
            (
                "def decide(state, memory): return {'direction': 'UP', 'memory': 'x' * 17000}",
                "memory",
                None,
            ),
            ("def decide(state, memory): return open('/nonexistent')", "restricted", 1),
            (
                "def decide(state, memory): return bytearray(120_000_000)",
                "resource",
                None,
            ),
        ):
            with pytest.raises(AlgorithmError) as exc:
                await executor.decide(source, observation, None)
            assert (exc.value.code, exc.value.line) == (category, line)
        results = await asyncio.gather(
            executor.decide(
                "def decide(state, memory):\n    while True: pass", observation, None
            ),
            executor.decide(correct, observation, None, online=True),
            return_exceptions=True,
        )
        assert isinstance(results[0], AlgorithmError)
        assert results[0].code == "timeout"
        assert results[1] == ("UP", [[4, 5]])
        assert await executor.decide(correct, observation, results[1][1]) == (
            "UP",
            [[4, 5], [4, 5]],
        )
        assert await executor.decide(correct, observation, None) == ("UP", [[4, 5]])

    asyncio.run(scenario())


def test_only_parent_can_signal_service_unavailability():
    from backend.training.runner import parse_worker_response

    for code in ("unavailable", "unknown"):
        response = parse_worker_response(
            json.dumps(
                {"error": {"code": code, "message": "fixture", "line": None}}
            ).encode(),
            ["UP"],
        )
        assert response["error"]["code"] == "result"
    assert parse_worker_response(b'{"direction":"UP","memory":["a"]}', ["UP"]) == {
        "direction": "UP",
        "memory": ["a"],
    }


def test_executor_reads_local_settings_and_prefers_environment(tmp_path, monkeypatch):
    local = tmp_path / ".env.local"
    local.write_text("SNAKE_RUNNER_TOKEN=fixture-local\nSNAKE_RUNNER_PORT=8766\n")
    monkeypatch.setattr(
        "backend.training.executor.LOCAL_SETTINGS", local, raising=False
    )
    monkeypatch.delenv("SNAKE_RUNNER_TOKEN", raising=False)
    monkeypatch.delenv("SNAKE_RUNNER_PORT", raising=False)

    executor = Executor()
    assert executor.token == "fixture-local"
    assert executor.port == 8766

    monkeypatch.setenv("SNAKE_RUNNER_TOKEN", "fixture-env")
    monkeypatch.setenv("SNAKE_RUNNER_PORT", "8767")
    executor = Executor()
    assert executor.token == "fixture-env"
    assert executor.port == 8767

    executor = Executor(8768, "fixture-explicit")
    assert executor.token == "fixture-explicit"
    assert executor.port == 8768


def test_online_executor_cancels_worker_when_match_releases_call(monkeypatch):
    from backend.training.runner import Runner

    async def scenario():
        started = asyncio.Event()
        stopped = asyncio.Event()
        requests = asyncio.StreamReader()
        responses = asyncio.StreamReader()

        async def execute(_job):
            started.set()
            try:
                await asyncio.Future()
            finally:
                stopped.set()

        class Writer:
            def __init__(self, sink):
                self.sink = sink

            def write(self, data):
                self.sink.feed_data(data)

            async def drain(self):
                pass

            def close(self):
                self.sink.feed_eof()

        runner = Runner(b"test-token")
        receipt = None

        async def connect(*_args, **_kwargs):
            nonlocal receipt
            receipt = asyncio.create_task(runner.handle(requests, Writer(responses)))
            return responses, Writer(requests)

        monkeypatch.setattr("backend.training.runner.execute", execute)
        monkeypatch.setattr(
            "backend.training.executor.asyncio.open_connection", connect
        )
        executor = Executor(8765, "test-token")
        observation = {"self": {"allowed_directions": ["UP"]}}
        decision = asyncio.create_task(
            executor.decide("code", observation, None, online=True)
        )
        try:
            await asyncio.wait_for(started.wait(), 1)
            decision.cancel()
            with pytest.raises(asyncio.CancelledError):
                await decision
            await asyncio.wait_for(stopped.wait(), 0.25)
            assert receipt is not None
            await asyncio.wait_for(receipt, 0.25)
            assert runner.pending == 0
        finally:
            if receipt is not None:
                receipt.cancel()
                await asyncio.gather(receipt, return_exceptions=True)

    asyncio.run(scenario())


@pytest.mark.parametrize("online", [False, True])
def test_online_worker_can_return_after_training_deadline(online, monkeypatch):
    from backend.training.runner import execute

    worker = """import sys, time
sys.stdin.buffer.readline()
sys.stdout.buffer.write(b'ready\\n')
sys.stdout.buffer.flush()
time.sleep(0.2)
sys.stdout.buffer.write(b'{"direction":"UP","memory":null}\\n')
sys.stdout.buffer.flush()
"""
    monkeypatch.setattr("backend.training.runner.WORKER", worker)
    reply = asyncio.run(
        execute(
            {
                "state": {"self": {"allowed_directions": ["UP"]}},
                "online": online,
                "measure": True,
            }
        )
    )
    if online:
        assert reply.pop("elapsed_ms") >= 190
        assert reply == {"direction": "UP", "memory": None}
    else:
        assert reply["error"]["code"] == "timeout"


def test_match_session_reuses_worker_and_closes_it(monkeypatch):
    from backend.training.runner import Runner

    worker = """
import json
import os
import sys
import time
job = json.loads(sys.stdin.buffer.readline())
print("ready", flush=True)
while job:
    if job["memory"] == "crash":
        sys.exit(1)
    if job["memory"] == "wait":
        time.sleep(60)
    print(json.dumps({"direction": "UP", "memory": os.getpid()}), flush=True)
    if not job["persistent"]:
        break
    line = sys.stdin.buffer.readline()
    job = json.loads(line) if line else None
"""
    monkeypatch.setattr("backend.training.runner.WORKER", worker)
    monkeypatch.setattr("backend.training.runner.MAX_MATCH_SESSIONS", 2)

    async def scenario():
        runner = Runner(b"test-token")
        server = await asyncio.start_server(runner.handle, "127.0.0.1", 0)
        async with server:
            executor = Executor(server.sockets[0].getsockname()[1], "test-token")
            executor.host = "127.0.0.1"
            first = executor.match_session()
            second = executor.match_session()
            extra = executor.match_session()
            source = "def decide(state, memory): pass"
            state = {"self": {"allowed_directions": ["UP"]}}
            try:
                _, pid, _ = await first.decide_measured(source, state, None)
                _, repeated, _ = await first.decide_measured(source, state, None)
                _, other, _ = await second.decide_measured(source, state, None)
                assert pid == repeated and pid != other
                _, overflow, _ = await extra.decide_measured(source, state, None)
                _, next_overflow, _ = await extra.decide_measured(source, state, None)
                assert overflow != next_overflow
                assert runner.sessions == 2
                with pytest.raises(AlgorithmError) as exc:
                    await first.decide_measured(source, state, "crash")
                assert exc.value.code == "runtime"
                _, restarted, _ = await first.decide_measured(source, state, None)
                assert restarted not in (pid, other)
                active = asyncio.create_task(
                    first.decide_measured(source, state, "wait")
                )
                try:
                    async with asyncio.timeout(1):
                        while runner.pending == 0:
                            await asyncio.sleep(0.01)
                finally:
                    active.cancel()
                    with pytest.raises(asyncio.CancelledError):
                        await active
                for _ in range(100):
                    if runner.sessions == 1:
                        break
                    await asyncio.sleep(0.01)
                assert runner.sessions == 1
            finally:
                first.close()
                second.close()
                extra.close()
                for _ in range(100):
                    if runner.sessions == 0:
                        break
                    await asyncio.sleep(0.01)
                assert runner.sessions == 0

    asyncio.run(scenario())


@pytest.mark.skipif(
    not os.environ.get("SNAKE_RUNNER_TOKEN"),
    reason="Нужен работающий контейнер исполнителя",
)
def test_container_match_session_preserves_module_state():
    async def scenario():
        executor = Executor()
        session = executor.match_session()
        state = {"self": {"allowed_directions": ["UP"]}}
        source = """import random

def decide(state, memory):
    if memory is None:
        random.seed(42)
    return {"direction": "UP", "memory": random.random()}
"""
        try:
            _, first, _ = await session.decide_measured(source, state, None)
            _, second, _ = await session.decide_measured(source, state, first)
            assert first == 0.6394267984578837
            assert second == 0.025010755222666936
        finally:
            session.close()

    asyncio.run(scenario())
