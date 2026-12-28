import asyncio
import hmac
import json
import os
import signal
import sys
from time import monotonic

from backend.training.bots import NAMES
from backend.training.cnn import MAX_ONNX_BYTES
from backend.training.geometry import MAX_SNAKES
from backend.training.neural_policy import WIRE_SIZE
from backend.training.protocol import (
    REQUEST_LIMIT,
    RESPONSE_LIMIT,
    SOURCE_LIMIT,
    encode,
    error,
    validate_result,
)

TIMEOUT = 0.100
UNAVAILABLE = error("unavailable", "Исполнитель Python занят или недоступен.")
MAX_MATCH_SESSIONS = 16
ONLINE_BUSY = error("busy", "Очередь исполнителя Python заполнена.")
WORKER = "import sys; sys.path.insert(0, '/app'); from backend.training.worker import main; main()"


WORKER_ERRORS = frozenset(
    {
        "syntax",
        "missing_decide",
        "runtime",
        "restricted",
        "resource",
        "result",
        "direction",
        "memory",
        "model",
    }
)


def parse_worker_response(raw: bytes, allowed):
    result = json.loads(raw)
    if type(result) is dict and "error" in result:
        detail = result["error"]
        if type(detail) is dict:
            code, message, line = (
                detail.get("code"),
                detail.get("message"),
                detail.get("line"),
            )
            if type(code) is str and code in WORKER_ERRORS and type(message) is str:
                return error(
                    code,
                    message[:400],
                    line if type(line) is int and 0 < line <= SOURCE_LIMIT else None,
                )
        return error("result", "Алгоритм вернул некорректный результат.")
    return validate_result(result, allowed)


class WorkerProcess:
    def __init__(self):
        self.process = None

    async def close(self):
        process, self.process = self.process, None
        if process is not None:
            if process.returncode is None:
                try:
                    process.kill()
                except ProcessLookupError:
                    pass
            # Освобождаем буфер после остановки, не накапливая весь вывод.
            while await process.stdout.read(RESPONSE_LIMIT):
                pass
            await process.wait()

    async def decide(self, job: dict, *, persistent: bool):
        starting = self.process is None
        keep = False
        try:
            if starting:
                self.process = await asyncio.create_subprocess_exec(
                    sys.executable,
                    "-I",
                    "-S",
                    "-B",
                    "-c",
                    WORKER,
                    stdin=asyncio.subprocess.PIPE,
                    stdout=asyncio.subprocess.PIPE,
                    stderr=asyncio.subprocess.DEVNULL,
                    limit=RESPONSE_LIMIT,
                    env={"PYTHONUTF8": "1"},
                )
            process = self.process
            async with asyncio.timeout(1):
                process.stdin.write(encode(job) + b"\n")
                await process.stdin.drain()
                if not persistent:
                    process.stdin.close()
                if starting and await process.stdout.readline() != b"ready\n":
                    return UNAVAILABLE
            started_at = monotonic()
            try:
                timeout = (
                    None if job.get("online") is True and "bot" not in job else TIMEOUT
                )
                async with asyncio.timeout(timeout):
                    response = await process.stdout.readline()
                    elapsed_ms = round((monotonic() - started_at) * 1000, 3)
                    if not persistent:
                        await process.wait()
                    elif not response:
                        async with asyncio.timeout(TIMEOUT):
                            await process.wait()
            except TimeoutError:
                if persistent:
                    return error("runtime", "Выполнение алгоритма прервано.")
                return error("timeout", "Алгоритм не уложился в 100 мс.")
            status = process.returncode
            if status == -getattr(signal, "SIGSYS", 0):
                return error(
                    "restricted", "Алгоритм запросил недоступную системную операцию."
                )
            if status or not response:
                return error("runtime", "Выполнение алгоритма прервано.")
            result = parse_worker_response(
                response, job["state"]["self"]["allowed_directions"]
            )
            if job.get("measure") is True:
                result = {**result, "elapsed_ms": elapsed_ms}
            keep = persistent
            return result
        except (ValueError, RecursionError, BrokenPipeError):
            return error(
                "resource",
                "Алгоритм вернул слишком большой или некорректный результат.",
            )
        except (TimeoutError, OSError):
            return UNAVAILABLE
        finally:
            if not keep:
                await self.close()


async def execute(job: dict):
    return await WorkerProcess().decide(job, persistent=False)


class Runner:
    def __init__(self, token):
        self.token = token
        self.training = asyncio.Semaphore(2)
        self.total = asyncio.Semaphore(4)
        self.sessions = 0
        self.pending = 0
        self.pending_training = 0

    async def decide(self, job: dict, online: bool, worker=None):
        priority = online and job.get("training") is not True
        training_limit = MAX_SNAKES if online else 8
        if self.pending >= 2 * MAX_SNAKES + 8 or (
            not priority and self.pending_training >= training_limit
        ):
            return ONLINE_BUSY if online else UNAVAILABLE
        self.pending += 1
        self.pending_training += not priority
        try:
            if priority:
                async with self.total:
                    if worker is not None:
                        return await worker.decide(job, persistent=True)
                    return await execute(job)
            if online:
                async with self.training, self.total:
                    return await execute(job)
            async with asyncio.timeout(2), self.training, self.total:
                return await execute(job)
        except (TimeoutError, OSError):
            return UNAVAILABLE
        finally:
            self.pending -= 1
            self.pending_training -= not priority

    async def online_decision(self, job, reader, writer, worker=None, *, session=False):
        accepted = {"accepted": True}
        if session:
            accepted["match_session"] = True
        writer.write(encode(accepted) + b"\n")
        await writer.drain()
        decision = asyncio.create_task(self.decide(job, online=True, worker=worker))
        disconnect = asyncio.create_task(reader.read(1))
        try:
            done, _ = await asyncio.wait(
                (decision, disconnect), return_when=asyncio.FIRST_COMPLETED
            )
            return decision.result() if decision in done else None
        finally:
            decision.cancel()
            disconnect.cancel()
            await asyncio.gather(decision, disconnect, return_exceptions=True)

    async def match_session(self, job, reader, writer):
        worker = None
        if self.sessions < MAX_MATCH_SESSIONS:
            worker = WorkerProcess()
            self.sessions += 1
        try:
            while True:
                reply = await self.online_decision(
                    {**job, "persistent": worker is not None},
                    reader,
                    writer,
                    worker,
                    session=True,
                )
                if reply is None:
                    return
                writer.write(encode(reply) + b"\n")
                await writer.drain()
                raw = await reader.readline()
                if not raw:
                    return
                update = json.loads(raw)
                job = {**job, "state": update["state"], "memory": update["memory"]}
        finally:
            if worker is not None:
                try:
                    await worker.close()
                finally:
                    self.sessions -= 1

    async def handle(self, reader, writer):
        try:
            async with asyncio.timeout(1):
                data = json.loads(await reader.readline())
            token = data.pop("token", None)
            if type(token) is not str or not hmac.compare_digest(
                token.encode(), self.token
            ):
                return
            data.pop("persistent", None)
            source = data.get("source")
            neural_weights = data.get("neural_weights")
            if data.get("ping") is True:
                reply = {"ready": True}
            elif "cnn_model" in data:
                model = data["cnn_model"]
                if (
                    type(model) is not str
                    or len(model) > 4 * ((MAX_ONNX_BYTES + 2) // 3)
                    or any(
                        key in data
                        for key in ("source", "bot", "neural_weights", "match_session")
                    )
                ):
                    reply = error("model", "Некорректная модель CNN.")
                elif data.get("online") is True:
                    reply = await self.online_decision(data, reader, writer)
                    if reply is None:
                        return
                else:
                    reply = await self.decide(data, online=False)
            elif "neural_weights" in data and (
                "source" in data
                or "bot" in data
                or type(neural_weights) is not str
                or len(neural_weights) != WIRE_SIZE
            ):
                reply = error("model", "Параметры модели не соответствуют контракту.")
            elif (
                neural_weights is not None
                or data.get("bot") in NAMES
                or type(source) is str
                and len(source.encode()) <= SOURCE_LIMIT
            ):
                if (
                    data.pop("match_session", False) is True
                    and type(source) is str
                    and neural_weights is None
                    and "bot" not in data
                    and data.get("online") is True
                    and data.get("training") is not True
                ):
                    await self.match_session(data, reader, writer)
                    return
                if data.get("online") is True:
                    reply = await self.online_decision(data, reader, writer)
                    if reply is None:
                        return
                else:
                    reply = await self.decide(data, online=False)
            else:
                reply = error("source", "Исходный код должен занимать до 8000 байт.")
            writer.write(encode(reply) + b"\n")
            await writer.drain()
        except (
            TimeoutError,
            ValueError,
            TypeError,
            AttributeError,
            KeyError,
            RecursionError,
            OSError,
        ):
            pass
        finally:
            writer.close()


async def main():
    token = os.environ.get("SNAKE_RUNNER_TOKEN", "").encode()
    if len(token) < 32:
        raise RuntimeError("Задайте SNAKE_RUNNER_TOKEN длиной от 32 байт.")
    check = await execute(
        {
            "source": (
                "def decide(state, get_pos):\n"
                "    return 'вправо' if get_pos(0, 0) == 'своя голова' else 'влево'"
            ),
            "state": {
                "self": {"allowed_directions": ["RIGHT"]},
                "state": {"поле_зрения": 2},
                "bounds": [0, 0, 2, 2],
                "cells": [[0, 0, "своя голова"]],
            },
            "memory": None,
        }
    )
    if check != {"direction": "RIGHT", "memory": None}:
        raise RuntimeError(f"Проверка изоляции Python не пройдена: {check}")
    server = await asyncio.start_server(
        Runner(token).handle, "0.0.0.0", 8765, limit=REQUEST_LIMIT
    )
    async with server:
        await server.serve_forever()


if __name__ == "__main__":
    asyncio.run(main())
