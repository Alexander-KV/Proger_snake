import builtins
import collections
import collections.abc
import ctypes
import errno
import functools
import heapq
import inspect
import itertools
import json
import math
import operator
import os
import random
import resource
import sys
from base64 import b64decode

from backend.training.bots import decide_bot
from backend.training.neural_policy import ACTIONS, decide_neural
from backend.training.protocol import REQUEST_LIMIT, encode, error, validate_result
from backend.training.vision import INTERNAL_DIRECTIONS, position_lookup

FILENAME = "<алгоритм>"
MODULES = {
    module.__name__: module
    for module in (
        collections,
        collections.abc,
        functools,
        heapq,
        itertools,
        math,
        operator,
        random,
    )
}


def limit_resources(*, online=False):
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    resource.setrlimit(resource.RLIMIT_AS, (96 * 1024**2, 96 * 1024**2))
    if not online:
        resource.setrlimit(resource.RLIMIT_CPU, (1, 1))


def restrict():
    lib = ctypes.CDLL("libseccomp.so.2")
    lib.seccomp_init.argtypes = (ctypes.c_uint32,)
    lib.seccomp_init.restype = ctypes.c_void_p
    lib.seccomp_syscall_resolve_name.argtypes = (ctypes.c_char_p,)
    lib.seccomp_rule_add.argtypes = (
        ctypes.c_void_p,
        ctypes.c_uint32,
        ctypes.c_int,
        ctypes.c_uint,
    )
    lib.seccomp_load.argtypes = (ctypes.c_void_p,)
    lib.seccomp_release.argtypes = (ctypes.c_void_p,)
    context = lib.seccomp_init(0x80000000)  # SCMP_ACT_KILL_PROCESS
    if not context:
        raise RuntimeError("seccomp_init")
    try:
        for name in (
            "read",
            "write",
            "close",
            "exit",
            "exit_group",
            "brk",
            "mmap",
            "munmap",
            "mremap",
            "mprotect",
            "madvise",
            "futex",
            "clock_gettime",
            "getrandom",
            "rt_sigreturn",
        ):
            number = lib.seccomp_syscall_resolve_name(name.encode())
            if number < 0 or lib.seccomp_rule_add(context, 0x7FFF0000, number, 0) != 0:
                raise RuntimeError("seccomp_rule_add")
        # CPython пытается перечитать имя исходника для текста SyntaxError.
        # Возвращаем отказ ядра без открытия файлов.
        openat = lib.seccomp_syscall_resolve_name(b"openat")
        if (
            openat < 0
            or lib.seccomp_rule_add(context, 0x00050000 | errno.EACCES, openat, 0) != 0
        ):
            raise RuntimeError("seccomp_rule_add")
        if lib.seccomp_load(context) != 0:
            raise RuntimeError("seccomp_load")
    finally:
        lib.seccomp_release(context)


def import_module(name, globals=None, locals=None, fromlist=(), level=0):
    if level or name not in MODULES:
        raise ImportError(f"Модуль {name[:80]} недоступен.")
    return MODULES[name]


def evaluate(job: dict) -> dict:
    namespace = {
        "__name__": "__algorithm__",
        "__builtins__": {
            **vars(builtins),
            "__import__": import_module,
            "print": lambda *args, **kwargs: None,
        },
    }
    try:
        code = compile(job["source"], FILENAME, "exec")
    except SyntaxError as exc:
        return error("syntax", f"Синтаксическая ошибка: {exc.msg}", exc.lineno)
    try:
        exec(code, namespace)  # noqa: S102 — процесс уже ограничен seccomp.
        decide = namespace.get("decide")
        if not callable(decide):
            return error("missing_decide", "Добавьте функцию decide(state, get_pos).")
        observation = job["state"]
        allowed = tuple(observation["self"]["allowed_directions"])
        if job.get("blocks") is True:
            result = decide(observation, job.get("memory"))
        else:
            state = observation["state"]
            get_pos = position_lookup(observation)
            try:
                inspect.signature(decide, follow_wrapped=False).bind(state, get_pos)
            except (TypeError, ValueError):
                return error(
                    "missing_decide", "Укажите два параметра: state и get_pos."
                )
            direction = decide(state, get_pos)
            if type(direction) is not str:
                return error("result", "Возвращайте строку с направлением змейки.")
            if direction not in INTERNAL_DIRECTIONS:
                return error(
                    "direction", "Укажите направление: вверх, вниз, влево или вправо."
                )
            result = {"direction": INTERNAL_DIRECTIONS[direction], "memory": None}
        return validate_result(result, allowed)
    except MemoryError:
        return error("resource", "Алгоритм превысил лимит оперативной памяти.")
    except (Exception, SystemExit, KeyboardInterrupt, GeneratorExit) as exc:  # noqa: BLE001 — ошибка пользовательского кода.
        line = None
        stack = exc.__traceback__
        while stack is not None:
            if stack.tb_frame.f_code.co_filename == FILENAME:
                line = stack.tb_lineno
            stack = stack.tb_next
        if isinstance(exc, PermissionError):
            return error("restricted", "Алгоритм запросил недоступную операцию.", line)
        message = str(exc)[:300]
        return error("runtime", f"{type(exc).__name__}: {message}", line)


def prepare_cnn(encoded):
    model = b64decode(encoded, validate=True)
    runtime = ctypes.CDLL("/app/cnn_runtime.so")
    runtime.prepare.argtypes = [ctypes.c_char_p, ctypes.c_size_t]
    runtime.predict.argtypes = [ctypes.POINTER(ctypes.c_float)] * 3
    if runtime.prepare(model, len(model)):
        raise ValueError("Ошибка инициализации CNN.")
    return runtime


def decide_job(job, runtime=None):
    state = job["state"]
    if runtime is not None:
        board = (ctypes.c_float * 1331)(*state["board"])
        info = (ctypes.c_float * 8)(*state["info"])
        scores = (ctypes.c_float * 4)()
        if runtime.predict(board, info, scores) or not all(map(math.isfinite, scores)):
            return error("model", "Не удалось рассчитать ход CNN.")
        allowed = state["self"]["allowed_directions"]
        direction = max(
            (a for a in ACTIONS if a in allowed), key=lambda a: scores[ACTIONS.index(a)]
        )
        return validate_result({"direction": direction, "memory": None}, allowed)
    if "neural_weights" in job:
        try:
            response = validate_result(
                decide_neural(job["neural_weights"], state),
                state["self"]["allowed_directions"],
            )
        except ValueError:
            response = error("model", "Не удалось рассчитать ход нейросети.")
    elif "bot" in job:
        response = validate_result(
            {"direction": decide_bot(job["bot"], state, job["seed"]), "memory": None},
            state["self"]["allowed_directions"],
        )
    else:
        response = evaluate(job)
    return response


def main():
    job = json.loads(sys.stdin.buffer.readline(REQUEST_LIMIT))
    persistent = job.get("persistent") is True
    # CPython загружает хеширование при первом строковом seed.
    random.Random("snake-arena")
    limit_resources(online=job.get("online") is True)
    runtime = prepare_cnn(job["cnn_model"]) if "cnn_model" in job else None
    restrict()
    output = sys.stdout.buffer
    output.write(b"ready\n")
    output.flush()
    while True:
        output.write(encode(decide_job(job, runtime)) + b"\n")
        output.flush()
        if not persistent:
            break
        raw = sys.stdin.buffer.readline(REQUEST_LIMIT)
        if not raw:
            break
        job = json.loads(raw)
    os._exit(0)
