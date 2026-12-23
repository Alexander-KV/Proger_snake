import re
import secrets
import time
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from ipaddress import ip_address
from pathlib import Path
from typing import Annotated
from urllib.parse import urlparse
from uuid import uuid4

from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import (
    BackgroundTasks,
    FastAPI,
    HTTPException,
    Query,
    Request,
    Response,
)
from fastapi import (
    Path as PathParam,
)
from pydantic import BaseModel, field_validator
from sqlalchemy import func, inspect, or_, text
from sqlalchemy.dialects.sqlite import insert
from sqlalchemy.engine import URL
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, SQLModel, create_engine, select

from backend.assistant import make_assistant_router
from backend.auth import find_session, session_key
from backend.match_socket import MatchSocket
from backend.matches import (
    finished_players,
    played_rounds_expression,
    replay_frames,
    round_progress,
    round_statistics,
)
from backend.models import (
    AccountPhoto,
    AccountRole,
    AuthSession,
    Match,
    MatchMembership,
    MatchPreparation,
    MatchRound,
    Team,
)
from backend.neural.api import make_neural_router
from backend.training.api import make_router
from backend.training.executor import Executor


class Login(BaseModel):
    username: str
    password: str


class AccountProfile(BaseModel):
    username: str
    name: str

    @field_validator("username")
    @classmethod
    def valid_username(cls, value):
        if not re.fullmatch(r"[A-Za-z0-9_]{1,30}", value):
            raise ValueError("Некорректный username")
        return value

    @field_validator("name")
    @classmethod
    def valid_name(cls, value):
        value = value.strip()
        if not re.fullmatch(r"[A-Za-zА-Яа-яЁё0-9_ ]{1,50}", value):
            raise ValueError(
                "Название должно содержать до 50 русских или английских букв, цифр, пробелов и знаков подчёркивания"
            )
        return value


class Registration(AccountProfile):
    password: str
    role: AccountRole

    @field_validator("password")
    @classmethod
    def valid_password(cls, value):
        if len(value) < 4:
            raise ValueError("Пароль должен содержать минимум 4 символа")
        return value


def account_identity_locked(db: Session, team: Team) -> bool:
    participation = select(MatchMembership.match_id).where(
        MatchMembership.team_id == team.id,
        MatchMembership.role == "participant",
    )
    active_match = db.exec(
        select(Match.id)
        .where(
            Match.status.in_(
                ("preparing", "preparation_paused", "countdown", "running", "break")
            ),
            or_(Match.organizer_team_id == team.id, Match.id.in_(participation)),
        )
        .limit(1)
    ).first()
    return active_match is not None


def account_view(db: Session, team: Team):
    account = {
        "id": team.id,
        "username": team.username,
        "name": team.name,
        "role": team.role,
    }

    revision = db.exec(
        select(AccountPhoto.revision).where(AccountPhoto.team_id == team.id)
    ).first()
    if revision:
        account["photo_url"] = f"/api/auth/me/photo?v={revision}"
    return account


def account_photo_response(photo: AccountPhoto | None) -> Response:
    if photo is None:
        raise HTTPException(404, "Фото не найдено")
    return Response(
        content=photo.content,
        media_type="image/jpeg",
        headers={
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


def create_app(db_path=Path("data/snake-arena.db"), *, executor=None):
    db_path = Path(db_path)
    hasher = PasswordHasher()
    attempts = defaultdict(deque)

    engine = create_engine(
        URL.create("sqlite", database=str(db_path)),
        connect_args={"timeout": 10, "check_same_thread": False},
    )

    @asynccontextmanager
    async def lifespan(_app):
        db_path.parent.mkdir(parents=True, exist_ok=True)
        SQLModel.metadata.create_all(engine)
        with engine.begin() as connection:
            connection.execute(text("BEGIN IMMEDIATE"))
            if not any(
                column["name"] == "role"
                for column in inspect(connection).get_columns("teams")
            ):
                connection.execute(
                    text(
                        "ALTER TABLE teams ADD COLUMN role VARCHAR NOT NULL DEFAULT 'participant'"
                    )
                )
            if not any(
                column["name"] == "preparation_minutes"
                for column in inspect(connection).get_columns("matches")
            ):
                connection.execute(
                    text(
                        "ALTER TABLE matches ADD COLUMN preparation_minutes INTEGER NOT NULL DEFAULT 10"
                    )
                )
            if not any(
                column["name"] == "map_draft"
                for column in inspect(connection).get_columns("matches")
            ):
                connection.execute(
                    text("ALTER TABLE matches ADD COLUMN map_draft JSON")
                )
            if not any(
                column["name"] == "tick_limit"
                for column in inspect(connection).get_columns("matches")
            ):
                connection.execute(
                    text("ALTER TABLE matches ADD COLUMN tick_limit INTEGER")
                )
            match_columns = {
                column["name"] for column in inspect(connection).get_columns("matches")
            }
            if "name" not in match_columns:
                connection.execute(text("ALTER TABLE matches ADD COLUMN name VARCHAR"))
            if "rules" not in match_columns:
                connection.execute(text("ALTER TABLE matches ADD COLUMN rules JSON"))
            if "round_schedule" not in match_columns:
                connection.execute(
                    text("ALTER TABLE matches ADD COLUMN round_schedule JSON")
                )
            if "allowed_controller_types" not in match_columns:
                connection.execute(
                    text("ALTER TABLE matches ADD COLUMN allowed_controller_types JSON")
                )
            if "round_number" not in match_columns:
                connection.execute(
                    text(
                        "ALTER TABLE matches ADD COLUMN round_number INTEGER NOT NULL DEFAULT 1"
                    )
                )
            if not any(
                column["name"] == "invited"
                for column in inspect(connection).get_columns("match_memberships")
            ):
                connection.execute(
                    text(
                        "ALTER TABLE match_memberships ADD COLUMN invited BOOLEAN NOT NULL DEFAULT 0"
                    )
                )
        await matches.resume_rounds()
        try:
            yield
        finally:
            await matches.stop_rounds()
            engine.dispose()

    app = FastAPI(lifespan=lifespan)
    executor = executor if executor is not None else Executor()
    matches = MatchSocket(engine, executor)
    app.include_router(make_router(engine, executor))
    app.include_router(make_neural_router(engine, executor))
    app.include_router(make_assistant_router(engine))
    app.include_router(matches.router)

    @app.middleware("http")
    async def guard(request: Request, call_next):
        if request.method in ("POST", "PUT", "PATCH", "DELETE"):
            origin = request.headers.get("origin")
            if origin and urlparse(origin).netloc != request.headers.get("host"):
                return Response(status_code=403)
            if request.url.path in ("/api/auth/login", "/api/auth/register"):
                key = request.client.host if request.client else "unknown"
                if key in ("127.0.0.1", "::1"):
                    forwarded = request.headers.get("x-snake-client-ip")
                    if forwarded:
                        try:
                            address = ip_address(forwarded)
                            key = str(getattr(address, "ipv4_mapped", None) or address)
                        except ValueError:
                            pass
                now = time.monotonic()
                queue = attempts[key]
                while queue and queue[0] < now - 60:
                    queue.popleft()
                if len(queue) >= 20:
                    return Response(status_code=429)
                queue.append(now)
        return await call_next(request)

    def set_session(db: Session, team_id: int, request: Request, response: Response):
        token = secrets.token_urlsafe(32)
        db.add(
            AuthSession(
                token_hash=session_key(token),
                team_id=team_id,
                expires=time.time() + 604800,
            )
        )
        response.set_cookie(
            "session",
            token,
            max_age=604800,
            httponly=True,
            samesite="lax",
            secure=request.url.scheme == "https",
            path="/",
        )

    @app.post("/api/auth/register", status_code=201)
    def register(data: Registration, request: Request, response: Response):
        with Session(engine) as db:
            team = Team(
                username=data.username,
                name=data.name,
                password_hash=hasher.hash(data.password),
                role=data.role,
            )
            db.add(team)
            try:
                db.flush()
            except IntegrityError:
                db.rollback()
                raise HTTPException(409, "Username уже занят")
            assert team.id is not None
            set_session(db, team.id, request, response)
            account = account_view(db, team)
            db.commit()
            return account

    @app.post("/api/auth/login")
    def login(data: Login, request: Request, response: Response):
        with Session(engine) as db:
            team = db.exec(select(Team).where(Team.username == data.username)).first()
            try:
                valid = team and hasher.verify(team.password_hash, data.password)
            except VerifyMismatchError:
                valid = False
            if not valid or team is None:
                raise HTTPException(401, "Неверный username или пароль")
            assert team.id is not None
            set_session(db, team.id, request, response)
            account = account_view(db, team)
            db.commit()
            return account

    def current_account(db: Session, request: Request):
        identity = find_session(db, session_key(request.cookies.get("session", "")))
        if identity is None:
            raise HTTPException(401, "Требуется вход")
        return identity[0]

    @app.get("/api/auth/me")
    def me(request: Request):
        with Session(engine) as db:
            team = current_account(db, request)
            account = account_view(db, team)
            if account_identity_locked(db, team):
                account["identity_locked"] = True
            return account

    @app.put("/api/auth/me")
    def update_account(data: AccountProfile, request: Request):
        with Session(engine) as db:
            db.execute(text("BEGIN IMMEDIATE"))
            team = current_account(db, request)
            if (data.name != team.name or data.username != team.username) and (
                account_identity_locked(db, team)
            ):
                raise HTTPException(423, "Имя и логин нельзя менять во время матча")
            team.name = data.name
            team.username = data.username
            try:
                db.commit()
            except IntegrityError:
                db.rollback()
                raise HTTPException(409, "Username уже занят")
            return account_view(db, team)

    @app.get("/api/auth/me/matches")
    def account_matches(
        request: Request,
        before: int | None = Query(default=None, gt=0, le=2**63 - 1),
    ):
        with Session(engine) as db:
            team = current_account(db, request)
            participated = select(MatchMembership.match_id).where(
                MatchMembership.team_id == team.id,
                MatchMembership.role == "participant",
            )
            prepared_player = func.json_each(
                MatchPreparation.participants
            ).table_valued("value", joins_implicitly=True)
            prepared = select(MatchPreparation.match_id).where(
                func.json_extract(prepared_player.c.value, "$.id") == team.id
            )
            legacy_player = func.json_each(MatchRound.game, "$.snakes").table_valued(
                "value", joins_implicitly=True
            )
            played = select(MatchRound.match_id).where(
                func.json_extract(legacy_player.c.value, "$.id") == team.id
            )
            in_history = or_(
                Match.organizer_team_id == team.id,
                Match.id.in_(participated),
                Match.id.in_(prepared),
                Match.id.in_(played),
            )
            history = select(Match.id, Match.status).where(in_history).subquery()
            total, finished = db.exec(
                select(
                    func.count(), func.count().filter(history.c.status == "finished")
                ).select_from(history)
            ).one()
            page_size = 5
            page = select(Match, played_rounds_expression()).where(in_history)
            if before is not None:
                page = page.where(Match.id < before)
            rows = db.exec(
                page.outerjoin(
                    MatchRound,
                    (MatchRound.match_id == Match.id)
                    & Match.status.in_(("break", "finished")),
                )
                .order_by(Match.id.desc())
                .limit(page_size + 1)
            ).all()
            return {
                "next_before": rows[page_size - 1][0].id
                if len(rows) > page_size
                else None,
                "total": total,
                "finished": finished,
                "matches": [
                    {
                        "id": match.id,
                        "name": match.name,
                        "status": match.status,
                        "created_at": match.created_at,
                        **round_progress(match, played),
                    }
                    for match, played in rows[:page_size]
                ],
            }

    @app.get("/api/auth/me/photo")
    def account_photo(request: Request):
        with Session(engine) as db:
            team = current_account(db, request)
            photo = db.get(AccountPhoto, team.id)
            return account_photo_response(photo)

    @app.get("/api/matches/{match_id}/teams/{team_id}/photo")
    def lobby_team_photo(
        match_id: Annotated[int, PathParam(gt=0, le=2**63 - 1)],
        team_id: Annotated[int, PathParam(gt=0, le=2**63 - 1)],
        request: Request,
    ):
        with Session(engine) as db:
            current_account(db, request)
            match = db.get(Match, match_id)
            if match is None or match.status == "closed":
                return account_photo_response(None)
            if match.status == "finished":
                round_data = db.get(MatchRound, match_id)
                preparation = db.get(MatchPreparation, match_id)
                allowed = round_data is not None and any(
                    player["id"] == team_id
                    for player in finished_players(round_data, preparation)
                )
            else:
                member = db.get(MatchMembership, team_id)
                allowed = (
                    member is not None
                    and member.match_id == match_id
                    and member.role == "participant"
                )
            return account_photo_response(
                db.get(AccountPhoto, team_id) if allowed else None
            )

    @app.put("/api/auth/me/photo")
    async def upload_account_photo(request: Request):
        with Session(engine) as db:
            current_account(db, request)
        if request.headers.get("content-type") != "image/jpeg":
            raise HTTPException(415, "Ожидается изображение JPEG")
        content = bytearray()
        async for chunk in request.stream():
            if len(content) + len(chunk) > 256 * 1024:
                raise HTTPException(413, "Фото слишком большое")
            content.extend(chunk)
        if not content.startswith(b"\xff\xd8\xff") or not content.endswith(b"\xff\xd9"):
            raise HTTPException(422, "Не удалось прочитать изображение")
        with Session(engine) as db:
            team = current_account(db, request)
            photo = insert(AccountPhoto).values(
                team_id=team.id, revision=uuid4().hex, content=bytes(content)
            )
            db.execute(
                photo.on_conflict_do_update(
                    index_elements=[AccountPhoto.team_id],
                    set_={
                        "revision": photo.excluded.revision,
                        "content": photo.excluded.content,
                    },
                )
            )
            db.commit()
            return account_view(db, team)

    @app.post("/api/auth/logout", status_code=204)
    def logout(request: Request, response: Response, background: BackgroundTasks):
        key = session_key(request.cookies.get("session", ""))
        with Session(engine) as db:
            session = db.get(AuthSession, key)
            if session:
                db.delete(session)
                db.commit()
        background.add_task(matches.revoke, key)
        response.delete_cookie("session", path="/")

    @app.get("/api/matches/{match_id}/replay")
    def replay(
        request: Request,
        response: Response,
        match_id: int = PathParam(gt=0, le=2**63 - 1),
        start: int = Query(default=0, ge=0, le=2**63 - 1),
        limit: int = Query(default=48, ge=1, le=48),
        round_number: int = Query(default=1, ge=1, le=20),
    ):
        response.headers["Cache-Control"] = "no-store"
        token = request.cookies.get("session", "")
        with Session(engine) as db:
            if find_session(db, session_key(token)) is None:
                raise HTTPException(401, "Требуется вход")
            match = db.get(Match, match_id)
            if match is None or match.status == "closed":
                raise HTTPException(404, "Матч не найден")
            return replay_frames(db, match_id, start, limit, round_number)

    @app.get("/api/matches/{match_id}/statistics")
    def statistics(
        request: Request,
        response: Response,
        match_id: int = PathParam(gt=0, le=2**63 - 1),
        round_number: int = Query(default=1, ge=1, le=20),
    ):
        response.headers["Cache-Control"] = "no-store"
        with Session(engine) as db:
            identity = find_session(db, session_key(request.cookies.get("session", "")))
            if identity is None:
                raise HTTPException(401, "Требуется вход")
            team, _ = identity
            if team.role != "participant":
                raise HTTPException(403, "Статистика доступна командам")
            match = db.get(Match, match_id)
            if match is None or match.status == "closed":
                raise HTTPException(404, "Матч не найден")
            return round_statistics(db, match_id, round_number, team.id)

    return app


app = create_app()
