from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Request
from fastapi.responses import Response
from sqlalchemy import func, text
from sqlmodel import Session, select
from starlette.concurrency import run_in_threadpool

from backend.auth import find_session, session_key
from backend.neural.format import (
    MODELS_PER_TEAM,
    UPLOAD_LIMIT,
    controller_payload,
)
from backend.neural.notebook import make_notebook
from backend.neural.onnx_model import parse_onnx
from backend.neural.storage import NeuralModel, NeuralVersion, owned_model
from backend.training.cnn import CNN_SHAPE, CNN_TAG
from backend.training.executor import AlgorithmError, ExecutorUnavailable
from backend.training.maps import ArenaConfig, generate_map
from backend.training.neural_policy import OBSERVATION_VERSION, SHAPE
from backend.training.state import build_observation

ModelPath = Annotated[int, Path(gt=0, le=2**63 - 1)]


def model_view(model: NeuralModel):
    cnn = model.parameters.startswith(CNN_TAG)
    return {
        "id": model.id,
        "name": model.name,
        "architecture": CNN_SHAPE if cnn else SHAPE,
        "observation_version": 2 if cnn else OBSERVATION_VERSION,
        "size_bytes": model.size_bytes,
    }


def make_neural_router(engine, executor):
    router = APIRouter(prefix="/api/neural/models")

    @router.get("/training.ipynb")
    def notebook():
        return Response(
            make_notebook(),
            media_type="application/x-ipynb+json",
            headers={"Content-Disposition": 'attachment; filename="snake-arena.ipynb"'},
        )

    def player(request: Request) -> int:
        with Session(engine) as db:
            identity = find_session(db, session_key(request.cookies.get("session", "")))
            if identity is None:
                raise HTTPException(401, "Требуется вход.")
            team, _session = identity
            expected_team = request.headers.get("X-Snake-Team-ID")
            if expected_team is not None and expected_team != str(team.id):
                raise HTTPException(
                    409,
                    "В браузере сменился аккаунт. Обновите вкладку и войдите нужной командой.",
                )
            if team.role != "participant":
                raise HTTPException(403, "Загрузка моделей доступна только командам.")
            return team.id

    TeamId = Annotated[int, Depends(player)]

    def load(db, team_id, model_id):
        model = owned_model(db, team_id, model_id)
        if model is None:
            raise HTTPException(404, "Модель не найдена.")
        return model

    def store_model(team_id, raw):
        try:
            name, parameters = parse_onnx(raw)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        with Session(engine) as db:
            db.execute(text("BEGIN IMMEDIATE"))
            total = db.exec(
                select(func.count())
                .select_from(NeuralModel)
                .where(NeuralModel.team_id == team_id)
            ).one()
            if total >= MODELS_PER_TEAM:
                raise HTTPException(
                    409, f"Можно хранить до {MODELS_PER_TEAM} моделей на команду."
                )
            model = NeuralModel(
                team_id=team_id, name=name, parameters=parameters, size_bytes=len(raw)
            )
            db.add(model)
            db.flush()
            result = model_view(model)
            db.commit()
        return result

    @router.post("", status_code=201)
    async def upload(request: Request, team_id: TeamId):
        declared = request.headers.get("X-Snake-Format")
        if declared is not None and declared != "onnx":
            raise HTTPException(422, "Загрузите модель Snake Arena в формате .onnx.")
        raw = bytearray()
        async for chunk in request.stream():
            if len(raw) + len(chunk) > UPLOAD_LIMIT:
                raise HTTPException(413, "Максимальный размер файла — 512 кб.")
            raw.extend(chunk)
        return await run_in_threadpool(store_model, team_id, bytes(raw))

    @router.get("")
    def models(team_id: TeamId):
        with Session(engine) as db:
            return [
                model_view(model)
                for model in db.exec(
                    select(NeuralModel)
                    .where(NeuralModel.team_id == team_id)
                    .order_by(NeuralModel.id.desc())
                )
            ]

    @router.get("/{model_id}")
    def details(model_id: ModelPath, team_id: TeamId):
        with Session(engine) as db:
            return model_view(load(db, team_id, model_id))

    def validation_input(team_id, model_id):
        with Session(engine) as db:
            parameters = load(db, team_id, model_id).parameters
        return controller_payload(parameters), build_observation(
            generate_map(ArenaConfig(), 0), 1
        )

    @router.post("/{model_id}/validate")
    async def validate(model_id: ModelPath, team_id: TeamId):
        controller, observation = await run_in_threadpool(
            validation_input, team_id, model_id
        )
        try:
            direction, _, elapsed_ms = await executor.decide_measured(
                controller, observation, None
            )
            return {
                "ok": True,
                "direction": direction,
                "elapsed_ms": elapsed_ms,
                "error": None,
            }
        except AlgorithmError as exc:
            return {
                "ok": False,
                "direction": None,
                "elapsed_ms": exc.elapsed_ms,
                "error": exc.detail(),
            }
        except ExecutorUnavailable as exc:
            raise HTTPException(503, str(exc)) from exc

    @router.delete("/{model_id}", status_code=204)
    def delete(model_id: ModelPath, team_id: TeamId):
        with Session(engine) as db:
            db.execute(text("BEGIN IMMEDIATE"))
            model = load(db, team_id, model_id)
            used = db.exec(
                select(NeuralVersion.version_id)
                .where(NeuralVersion.model_id == model_id)
                .limit(1)
            ).first()
            if used is not None:
                raise HTTPException(409, "Модель связана с отправленной версией матча.")
            db.delete(model)
            db.commit()

    return router
