import asyncio
from time import monotonic, time
from typing import Annotated, Literal
from uuid import uuid4

from anyio import CancelScope
from fastapi import APIRouter, Depends, HTTPException, Query, Request, WebSocket
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, StringConstraints, field_validator
from sqlalchemy import text
from sqlmodel import Session, select
from starlette.concurrency import run_in_threadpool
from starlette.websockets import WebSocketDisconnect

from backend.auth import find_session, session_key
from backend.models import TrainingMap
from backend.neural.controller import ControllerInput
from backend.neural.format import controller_payload
from backend.neural.storage import owned_model
from backend.training.bots import NAMES, BotKind
from backend.training.executor import AlgorithmError, ExecutorUnavailable
from backend.training.maps import (
    MAX_SNAKES,
    ArenaConfig,
    MapDraft,
    generate_map,
    materialize_map,
    reserved_start_cells,
)
from backend.training.protocol import SOURCE_LIMIT
from backend.training.runs import Run
from backend.training.state import (
    arena_view,
    build_observation,
    decode_state,
    encode_state,
)

RUN_TTL = 1800


class Source(BaseModel):
    source: str = Field(max_length=SOURCE_LIMIT)

    @field_validator("source")
    @classmethod
    def size(cls, value):
        if len(value.encode()) > SOURCE_LIMIT:
            raise ValueError("Исходный код должен занимать до 8000 байт.")
        return value


Bots = Annotated[list[BotKind], Field(min_length=1, max_length=MAX_SNAKES - 1)]


class MapInput(BaseModel):
    name: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)
    ]
    draft: MapDraft
    bots: Bots | None = None


class RunInput(ControllerInput):
    draft: MapDraft | None = None
    map_id: int | None = None
    bots: Bots | None = None
    replace_run: str | None = Field(default=None, max_length=32)


class Step(BaseModel):
    expected_tick: int = Field(ge=0, le=1000)


TickDuration = Annotated[int, Field(ge=80, le=640)]


class PlayCommand(BaseModel):
    type: Literal["pause", "speed"]
    duration_ms: TickDuration | None = None


def materialize(draft: MapDraft):
    try:
        return materialize_map(draft)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


def map_view(data: dict, *, map_id=None, name=None):
    state = decode_state(data["state"])
    return {
        "reserved": sorted(reserved_start_cells(state)),
        "id": map_id,
        "name": name,
        "draft": data["draft"],
        "bots": data.get("bots"),
        "arena": arena_view(state),
    }


def make_router(engine, executor):
    router = APIRouter(prefix="/api/training")
    runs: dict[str, Run] = {}
    playing: set[str] = set()

    def identify(token: str):
        with Session(engine) as db:
            identity = find_session(db, session_key(token))
            if identity is not None:
                team, session = identity
                return team.id, session.expires, team.role
        return None

    def owner(request: Request) -> int:
        identity = identify(request.cookies.get("session", ""))
        if identity is None:
            raise HTTPException(401, "Требуется вход.")
        return identity[0]

    def player(request: Request) -> int:
        identity = identify(request.cookies.get("session", ""))
        if identity is None:
            raise HTTPException(401, "Требуется вход.")
        if identity[2] != "participant":
            raise HTTPException(403, "Тренировка доступна только командам.")
        return identity[0]

    OwnerId = Annotated[int, Depends(owner)]
    TeamId = Annotated[int, Depends(player)]

    def load_map(db, team_id, map_id):
        row = db.get(TrainingMap, map_id)
        if row is None or row.team_id != team_id:
            raise HTTPException(404, "Карта не найдена.")
        return row

    def load_run(team_id, run_id):
        run = runs.get(run_id)
        if (
            run is None
            or run.owner != team_id
            or (not run.lock.locked() and monotonic() - run.touched_at >= RUN_TTL)
        ):
            raise HTTPException(404, "Прогон не найден или истёк.")
        run.touched_at = monotonic()
        return run

    @router.post("/maps/generate")
    def generate(draft: MapDraft, _team: OwnerId):
        draft = draft.model_copy(
            update={"cleared": False, "objects": None, "random_starts": True}
        )
        state = materialize(draft)
        return {
            "draft": draft,
            "arena": arena_view(state),
            "reserved": sorted(reserved_start_cells(state)),
        }

    @router.post("/maps/clear")
    def clear(draft: MapDraft, _team: OwnerId):
        draft = draft.model_copy(
            update={
                "cleared": True,
                "objects": None,
                "random_starts": draft.random_starts
                or "seed" not in draft.model_fields_set,
            }
        )
        state = materialize(draft)
        return {
            "draft": draft,
            "arena": arena_view(state),
            "reserved": sorted(reserved_start_cells(state)),
        }

    @router.get("/maps")
    def maps(team_id: OwnerId, preview: bool = False):
        with Session(engine) as db:
            return [
                map_view(row.data, map_id=row.id, name=row.name)
                if preview
                else {"id": row.id, "name": row.name}
                for row in db.exec(
                    select(TrainingMap)
                    .where(TrainingMap.team_id == team_id)
                    .order_by(TrainingMap.id.desc())
                )
            ]

    @router.get("/maps/{map_id}")
    def get_map(map_id: int, team_id: OwnerId):
        with Session(engine) as db:
            row = load_map(db, team_id, map_id)
            return map_view(row.data, map_id=row.id, name=row.name)

    @router.post("/maps", status_code=201)
    @router.put("/maps/{map_id}")
    def save_map(data: MapInput, team_id: OwnerId, map_id: int | None = None):
        state = materialize(data.draft)
        bots = data.bots or ["random"] * (len(state.snakes) - 1)
        if len(bots) != len(state.snakes) - 1:
            raise HTTPException(422, "Выберите бота для каждого соперника.")
        payload = {
            "format": 1,
            "draft": data.draft.model_dump(mode="json"),
            "bots": bots,
            "state": encode_state(state),
        }
        with Session(engine) as db:
            db.execute(text("BEGIN IMMEDIATE"))
            row = load_map(db, team_id, map_id) if map_id is not None else None
            names = select(TrainingMap.name).where(TrainingMap.team_id == team_id)
            if map_id is not None:
                names = names.where(TrainingMap.id != map_id)
            normalized = data.name.casefold()
            if any(name.strip().casefold() == normalized for name in db.exec(names)):
                raise HTTPException(409, "Карта с таким названием уже существует.")
            if row is None:
                row = TrainingMap(team_id=team_id, name=data.name, data=payload)
                db.add(row)
            else:
                row.name, row.data = data.name, payload
            db.flush()
            result = map_view(payload, map_id=row.id, name=row.name)
            db.commit()
            return result

    @router.delete("/maps/{map_id}", status_code=204)
    def delete_map(map_id: int, team_id: OwnerId):
        with Session(engine) as db:
            row = load_map(db, team_id, map_id)
            db.delete(row)
            db.commit()

    @router.post("/validate")
    async def validate(data: Source, _team: TeamId):
        state = generate_map(ArenaConfig(), 0)
        try:
            await executor.decide(data.source, build_observation(state, 1), None)
        except AlgorithmError as exc:
            return {"ok": False, "error": exc.detail()}
        except ExecutorUnavailable as exc:
            raise HTTPException(503, str(exc)) from exc
        return {"ok": True, "error": None}

    def run_map(data, team_id):
        if data.map_id is not None:
            with Session(engine) as db:
                saved = load_map(db, team_id, data.map_id).data
                return decode_state(saved["state"]), data.bots or saved["bots"]
        if data.draft is None:
            raise HTTPException(422, "Сначала подготовьте карту.")
        return materialize(data.draft), data.bots

    def run_controller(data: RunInput, team_id: int):
        if data.model_id is None:
            return data.python_source()
        with Session(engine) as db:
            model = owned_model(db, team_id, data.model_id)
            if model is None:
                raise HTTPException(404, "Модель не найдена.")
            return controller_payload(model.parameters)

    @router.post("/runs", status_code=201)
    async def start(data: RunInput, team_id: TeamId):
        controller = await run_in_threadpool(run_controller, data, team_id)
        state, choices = await run_in_threadpool(run_map, data, team_id)
        if choices is None or len(choices) != len(state.snakes) - 1:
            raise HTTPException(422, "Выберите бота для каждого соперника.")
        try:
            await executor.ready()
        except ExecutorUnavailable as exc:
            raise HTTPException(503, str(exc)) from exc
        old = runs.get(data.replace_run) if data.replace_run else None
        if old is not None and old.owner == team_id:
            runs.pop(old.id, None)
            await old.close()
        expired = [
            runs.pop(run.id)
            for run in tuple(runs.values())
            if not run.lock.locked() and monotonic() - run.touched_at >= RUN_TTL
        ]
        for expired_run in expired:
            await expired_run.close()
        if len(runs) >= 128 or sum(run.owner == team_id for run in runs.values()) >= 4:
            raise HTTPException(
                429, "Слишком много активных прогонов. Завершите предыдущий."
            )
        bots = dict(zip(range(2, len(state.snakes) + 1), choices))
        state = state.model_copy(
            update={
                "snakes": tuple(
                    snake.model_copy(update={"name": NAMES[bots[snake.id]]})
                    if snake.id in bots
                    else snake
                    for snake in state.snakes
                )
            }
        )
        run = Run(uuid4().hex, team_id, state, controller, bots)
        runs[run.id] = run
        return run.view()

    @router.get("/runs/{run_id}")
    async def read_run(run_id: str, team_id: TeamId):
        return load_run(team_id, run_id).view()

    @router.websocket("/runs/{run_id}/play")
    async def play(
        socket: WebSocket,
        run_id: str,
        duration_ms: Annotated[int, Query(ge=80, le=640)],
    ):
        scheme = "https" if socket.url.scheme == "wss" else "http"
        if socket.headers.get("origin") != f"{scheme}://{socket.headers.get('host')}":
            await socket.close(code=1008)
            return
        identity = await run_in_threadpool(identify, socket.cookies.get("session", ""))
        try:
            if identity is None:
                raise HTTPException(401)
            team_id, expires, role = identity
            if role != "participant":
                raise HTTPException(403)
            run = load_run(team_id, run_id)
            if run_id in playing or run.lock.locked():
                raise HTTPException(409)
        except HTTPException:
            await socket.close(code=1008)
            return

        playing.add(run_id)
        halted = asyncio.Event()
        paused = False

        async def receive_commands():
            nonlocal duration_ms, paused
            try:
                while True:
                    event = await socket.receive()
                    raw = event.get("text")
                    if raw is None or len(raw) > 1024:
                        return
                    command = PlayCommand.model_validate_json(raw)
                    if command.type == "pause":
                        paused = True
                        return
                    if command.duration_ms is None:
                        return
                    duration_ms = command.duration_ms
            except ValueError:
                return
            finally:
                halted.set()

        receiver = None
        failure = None
        try:
            await socket.accept()
            receiver = asyncio.create_task(receive_commands())
            await socket.send_json(run.view())
            if not run.state.finished and not run.closed:
                run.begin(executor)
            while not (halted.is_set() or run.state.finished or run.closed):
                if time() >= expires:
                    await socket.close(code=1008)
                    return
                async with run.lock:
                    result = await run.step(executor, duration_ms, halted)
                    run.touched_at = monotonic()
                if result is None:
                    break
                await socket.send_json(result)
        except ExecutorUnavailable as exc:
            failure = str(exc)
        except WebSocketDisconnect:
            return
        finally:
            try:
                with CancelScope(shield=True):
                    if receiver is not None:
                        receiver.cancel()
                        await asyncio.gather(receiver, return_exceptions=True)
                    await run.suspend()
            finally:
                playing.discard(run_id)

        try:
            if failure is not None:
                await socket.send_json({"type": "error", "message": failure})
            elif paused:
                await socket.send_json({"type": "paused"})
            await socket.close()
        except WebSocketDisconnect:
            pass

    @router.post("/runs/{run_id}/step")
    async def step(run_id: str, data: Step, team_id: TeamId):
        run = load_run(team_id, run_id)
        async with run.lock:
            load_run(team_id, run_id)
            if (
                run_id in playing
                or run.state.finished
                or run.state.tick != data.expected_tick
            ):
                return JSONResponse(status_code=409, content=run.view())
            try:
                result = await run.step(executor, None)
                if result is None:
                    raise HTTPException(404, "Прогон завершён.")
                return result
            except ExecutorUnavailable as exc:
                raise HTTPException(503, str(exc)) from exc

    @router.delete("/runs/{run_id}", status_code=204)
    async def stop(run_id: str, team_id: TeamId):
        run = runs.get(run_id)
        if run is not None and run.owner == team_id:
            runs.pop(run_id, None)
            await run.close()

    return router
